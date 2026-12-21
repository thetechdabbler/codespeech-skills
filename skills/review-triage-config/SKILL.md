---
name: review-triage-config
description: Create, refresh and prune a repo's .review-triage.yml, the team-owned list of sacred, normal and ignored code that the review-triage skill reads. Use for /review-triage-config init, refresh or prune.
argument-hint: init | refresh | prune
---

# review-triage-config

Looks after `.review-triage.yml`, the file that tells `review-triage` which logic the team treats as sacred and which it doesn't care much about. The team owns the file. This skill drafts and proposes; it never changes the config without a human approving the PR.

Three modes:

| Mode | When |
| --- | --- |
| `init` | Once per repo, to create the first config |
| `refresh` | After an event: an incident postmortem, a new module or service, an ownership change, a big rewrite, or a batch of triage corrections |
| `prune` | On a schedule, about once a quarter, to remove what went stale |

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

## refresh

1. Read `.review-triage.yml` and `.review-triage/log.jsonl`.
2. Update `last_fired` for each rule from the log and recent triage reports.
3. From the log, collect corrections: rules that were overridden, PRs whose tier was wrong, incidents in files no rule covers.
4. If the trigger was an event, look at the area it names: the postmortem's files, the new module's paths, the new owners.
5. Propose changes, one line each with its evidence: add a rule, raise or lower a level, change an owner, or set an `expires` date for a temporary watch.
6. Ask the user to accept, reject or edit each, then open one PR with the accepted changes.

## prune

Flag a rule for removal when any of these is true, and show which:

- **Dead path:** none of its `paths` match files in the repo any more.
- **Silent:** `last_fired` is more than 6 months ago (or never, and `added` is more than 6 months ago).
- **Overridden:** reviewers corrected it 3 or more times in the log, in the same direction.
- **Expired:** its `expires` date has passed.
- **Orphaned:** its `owner` no longer appears in CODEOWNERS or the team list.

For each flagged rule, propose remove, re-scope or keep. A `sacred` rule is never removed without its owner's approval: tag the owner in the PR and say so. Open one PR with the approved changes.

## Rules

- Propose, never apply. Every config change goes through a PR a human approves.
- Show evidence for every proposed rule or removal. No evidence, no proposal.
- Keep the config small. If it grows past about 40 rules, suggest merging related ones.
- Never read or copy secrets or incident details into the config; a short reason and a link are enough.
