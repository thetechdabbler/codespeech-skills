---
name: review-triage-config
description: Create, refresh, prune and measure a repo's .review-triage.yml, the team-owned list of sacred, normal and ignored code that the review-triage skill reads. Use for /review-triage-config init, refresh, prune or report.
argument-hint: init | refresh | prune | report
---

# review-triage-config

Looks after `.review-triage.yml`, the file that tells `review-triage` which logic the team treats as sacred and which it doesn't care much about. The team owns the file. This skill drafts and proposes; it never changes the config without a human approving the PR.

Four modes:

| Mode | When |
| --- | --- |
| `init` | Once per repo, to create the first config |
| `refresh` | After an event: an incident postmortem, a new module or service, an ownership change, a big rewrite, or a batch of triage corrections |
| `prune` | On a schedule, about once a quarter, to remove what went stale |
| `report` | Any time, and before each refresh or prune, to measure whether triage is working |

## Where rules live

Small repos keep every rule in `.review-triage.yml`. Repos with several teams or modules keep one file per module under `.review-triage/modules/<module>.yml`, with `module`, `root`, `owner` and `rules`. Module files let each team own its own rules: put each file in CODEOWNERS for that team, so changes to a module's rules need that team's approval. The root `.review-triage.yml` keeps `thresholds`, `weights` and any repo-wide rules.

Rule `id`s are unique across all files.

Module files can also list **invariants**: business rules such as "If a refund is already in progress for an order, do not start another refund for it." The rule text lives **in the code**, as an `@invariant <id>: <rule>` comment directly above the check that enforces it, so any coding agent or person editing that file reads the rule before changing it. The module file records only each invariant's `id`, `owner` and date `added`. Triage loads only the invariants of the modules a PR touches.

## Rule format

Every rule carries its own metadata, so staleness can be checked mechanically:

```yaml
rules:
  - id: billing-core                 # short, unique, never reused
    paths: ["src/billing/**"]
    level: sacred                    # sacred | normal | ignore
    reason: "Money moves here; silent bugs cost customers."
    owner: "@billing-team"
    added: 2026-12-21
    last_fired: null                 # updated by refresh from triage logs
    expires: null                    # a date for temporary watches, e.g. during a migration
thresholds: { quick_look: 3, full_review: 6 }
weights: {}
```

## init

1. **Mine the history** (read-only). Look back about 12 months, or the whole history if shorter:
   - Files and folders most often touched by commits whose messages mention `hotfix`, `revert`, `rollback`, `incident`, `sev`, `postmortem` (`git log --since=12.months --format=%H%x09%s --name-only`).
   - Reverted commits (`git log --grep=Revert`) and the paths they touched.
   - Paths guarded by `CODEOWNERS`.
   - Paths matching known high-risk areas: auth, permissions, tenancy, payments, billing, migrations, secrets, public API schemas.
   - Paths that are safe to ignore: generated code, vendored code, fixtures, docs.
2. **Draft the candidates.** Group hits into at most 20 path groups. For each, show the evidence: number of hotfixes or reverts, CODEOWNERS entry, matched keyword.
3. **Run the team session.** Present the candidates one at a time, ordered by evidence, and ask a single question each time: "If this broke quietly, how bad is it?" Record the answer as `sacred`, `normal` or `ignore`, plus a one-line reason and an owner. Don't guess levels the team hasn't confirmed; leave unconfirmed groups out.
4. **Write the config** to a new branch and open a PR titled `Add review-triage config`. The PR body lists each rule with its evidence.
   - If the repo has clear modules (top-level service or package folders, or several teams in CODEOWNERS), ask whether to split by module. If yes, group the confirmed rules into one file per module under `.review-triage/modules/`, and add a CODEOWNERS line for each file pointing at that module's team.
   - Run the team session per module when module teams differ, so each team marks only its own code.
   - For each module, ask the team: "What must never happen here?" Write each answer as one plain sentence in the form "If <state>, do not <action>." Find where the code enforces it today, and in the same PR add an `@invariant <id>: <rule>` comment directly above each check. If you can't find an enforcement point, say so: that is a gap, not a rule to guess at.
   - Propose one line for the repo's agent instructions file (`AGENTS.md` or `CLAUDE.md`), so coding agents respect the tags while they write code, not only at review: `Code under an @invariant comment enforces a business rule. Read the rule before changing that code, keep the check, and never remove or reword the comment without saying so in the PR.`

## Working out outcomes

Every triage run is logged automatically. This skill then infers whether each call was right from the repo's own history, so nobody has to report it. For each logged PR that merged at least 30 days ago:

| Signal (from git and the PR) | What it means |
| --- | --- |
| A revert, or a commit mentioning `hotfix`, `rollback` or `incident`, touches the same files within 30 days | **Escaped defect.** If the tier was `auto` or `quick_look`, triage under-called it. |
| Review comments or requested changes land on hunks outside `map_hunks` | **Missed hunk.** The attention map left out something a human found. |
| A `full_review` PR merged with no comments and no requested changes, and nothing followed within 30 days | **Possible over-call.** Only counts as a signal after 3 or more in the same rule. |
| A reviewer added `correction` to the log line | **Explicit correction.** Weighs more than any inferred signal. |

Read PR data with `gh pr view <n> --json reviews,comments,mergedAt` and `gh api repos/{owner}/{repo}/pulls/<n>/comments`, and history with `git log --since=<merge date> -- <files>`. Store the inferred outcome back on the log line as `"outcome": "ok" | "under_called" | "missed_hunk" | "over_called"`, with the evidence (commit SHA or comment link).

## report

Print, for the last 90 days:

- PRs per tier, and median time from open to merge per tier.
- Escaped defects per tier, with links. Any in `auto` or `quick_look` come first.
- Missed hunks: how often reviewers found something outside the attention map.
- Override rate per rule: how often each rule's call was corrected or inferred wrong. A rule above 30% is a refresh candidate.
- The same numbers per module, so each team sees how its own rules are doing.
- Changed files that sat in no module and matched no rule: candidates for a new module or rule.
- Rules that fired most and least.

End with at most three suggested config changes, each with its evidence. Change nothing.

## refresh

1. Read `.review-triage.yml` and `.review-triage/log.jsonl`, and work out outcomes for any logged PRs that don't have one yet.
   - Scan the code for `@invariant` comments (`git grep -n "@invariant "`). Flag ids in module files with no comment left (orphaned), comments whose id is in no module file (unowned), and the same id with different rule text in different places (drifted).
2. Update `last_fired` for each rule from the log and recent triage reports.
3. From the outcomes, collect what went wrong: under-calls, missed hunks, repeated over-calls, explicit corrections, and incidents in files no rule covers.
4. If the trigger was an event, look at the area it names: the postmortem's files, the new module's paths, the new owners.
5. Propose changes, one line each with its evidence: add a rule, raise or lower a level, change an owner, or set an `expires` date for a temporary watch.
6. Ask the user to accept, reject or edit each, then open one PR with the accepted changes.

## prune

Flag a rule for removal when any of these is true, and show which:

- **Dead path:** none of its `paths` match files in the repo any more.
- **Silent:** `last_fired` is more than 6 months ago (or never, and `added` is more than 6 months ago).
- **Overridden:** 3 or more outcomes or corrections went against it, in the same direction.
- **Expired:** its `expires` date has passed.
- **Orphaned:** its `owner` no longer appears in CODEOWNERS or the team list, or (for an invariant) no `@invariant` comment for it is left in the code.

For each flagged rule, propose remove, re-scope or keep. A `sacred` rule is never removed without its owner's approval: tag the owner in the PR and say so. Open one PR per module with the approved changes, so each module's owners review only their own rules.

## Rules

- Propose, never apply. Every config change goes through a PR a human approves.
- Show evidence for every proposed rule or removal. No evidence, no proposal.
- Keep the config small. If it grows past about 40 rules, suggest merging related ones.
- Never read or copy secrets or incident details into the config; a short reason and a link are enough.
- Any change to an invariant, or a lowered level, goes in its own PR, never bundled with other rule edits, so it gets the full rule-change scrutiny in `review-triage`.
