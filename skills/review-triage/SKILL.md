---
name: review-triage
description: Score a pull request or diff for risk, summarise how the flow changed, pick a review tier (auto, quick look, full review), and point the human reviewer at the exact hunks that need judgement. Use for /review-triage.
---

# review-triage

Decides how much human review a change needs, and where that review should go. It never approves or merges anything. Its job is to keep the human gate sharp: less time on changes a machine can check, more time on the few places only a person can judge.

Input: a PR number or URL, a branch, or "the current diff". Get the diff with `gh pr diff <n>` and `gh pr view <n> --json files,title,body`, or `git diff <base>...HEAD`.

## Scope: when it runs, and when it stops

Know this as a team before you rely on it.

| Situation | What the skill does |
| --- | --- |
| Draft PR | Doesn't run unless asked. |
| `.review-triage.yml` or a module file fails to parse, or two files share a rule `id` | Stops. Reports the error. Gives no tier. |
| No `.review-triage.yml` and no module files | Runs on defaults, but never gives `auto`: the lowest tier is `quick_look`. |
| A changed file sits in no module and matches no rule | Scored on the default signals only, and listed under Gaps as uncovered. |
| The PR changes `.review-triage.yml` or a module file | Always `full_review`: changing the rules is sacred. |
| The diff can't be read whole (binary changes, or over ~3,000 changed lines outside tests and generated files) | `full_review`, and Gaps says what couldn't be read. |
| A secret or credential appears in the diff | `full_review`, flagged at the top of the report. |
| Asked to approve, merge, label or edit the config | Refuses unless the user asks for that exact action in this conversation. |

## Expected behaviour

Each line is observable from the outside, so it can be checked like a test. Cases live in `tests/review-triage.cases.yml`.

| Given | Then |
| --- | --- |
| A changed file matches a `sacred` rule | Tier is `full_review`, and the attention map has at least one hunk from that file. |
| A schema or data migration is in the diff | Tier is `full_review`. |
| Only `ignore`-level files, docs, tests or formatting changed | Tier is `auto` (if a config exists) and the attention map is empty. |
| No config exists | Tier is never `auto`. |
| The PR changes `.review-triage.yml` or any module file | Tier is `full_review`. |
| A file matches a `normal` rule in one module and a `sacred` rule in another | The `sacred` rule wins. |
| The PR touches a module with invariants | Each of that module's invariants gets Holds, Broken or Unsure, with evidence. Other modules' invariants are not loaded. |
| Any invariant is Broken or Unsure | Tier is `full_review`, and that invariant is the first item in the attention map. |
| An `@invariant` comment is added, removed, reworded or moved, a level is lowered, or the check under an `@invariant` comment changes | Tier is `full_review`, the report opens with the rule-change section, and the owner is named for sign-off. |
| A module lists an invariant id with no `@invariant` comment left in the code | The invariant is flagged as orphaned and the tier is `full_review`. |
| A rule changes in one place but the repo enforces it elsewhere too | The other enforcement points are listed and the PR is flagged as a split rule. |
| Any run finishes | Exactly one line is appended to `.review-triage/log.jsonl`. |
| Any run | Nothing is approved, merged, labelled or committed. |
| The attention map | Has at most 7 hunks, each with What changed, Why a human and Ask. |

And after merge, checked by `review-triage-config`:

| Given | Then, within 30 days |
| --- | --- |
| A PR got `auto` or `quick_look` | No revert or hotfix touches the same files. If one does, the call is `under_called`. |
| A PR got an attention map | Review comments fall inside its hunks. If not, the call is `missed_hunk`. |

## 1. Load the team's rules

Read `.review-triage.yml` at the repo root. It is owned by the team and maintained by the `review-triage-config` skill. It lists rules like:

```yaml
rules:
  - id: billing-core
    paths: ["src/billing/**"]
    level: sacred          # sacred | normal | ignore
    reason: "Money moves here; silent bugs cost customers."
    owner: "@billing-team"
    added: 2026-12-21
    last_fired: 2026-12-18
    expires: null          # set a date for temporary watches
thresholds: { quick_look: 3, full_review: 6 }
weights: {}                # optional overrides for the signals below
```

Rules can also be split **by module**: one file per module under `.review-triage/modules/`, for example `.review-triage/modules/billing.yml`. Each module file names its root, its owner and its own rules:

```yaml
module: billing
root: "src/billing/**"
owner: "@billing-team"
rules:
  - id: billing-refunds
    paths: ["src/billing/refund/**"]
    level: sacred
    reason: "Refunds move money back; a silent bug pays out twice."
    added: 2026-12-21
    last_fired: null
    expires: null
invariants:                 # business rules this module must never break
  - id: refund-once
    owner: "@billing-team"
    added: 2026-12-21
```

The rule itself lives **in the code**, as a comment directly above the check that enforces it, so any agent or person editing that file sees it:

```ts
// @invariant refund-once: If a refund is already in progress for an order, do not start another refund for it.
if (await refunds.inProgress(order.id)) {
  throw new RefundAlreadyInProgress(order.id);
}
```

Use the file's normal comment syntax (`//`, `#`, `--`). The module file only records the `id`, `owner` and date; the rule text and where it is enforced come from the `@invariant` comments. One rule can be tagged in several places with the same `id`.

Load the root file first, then every module file. A rule's `id` must be unique across all files; if two files use the same `id`, stop and report it. When a changed file matches rules from more than one file, the strictest level wins (`sacred` over `normal` over `ignore`). Name the module in the report next to each rule that fired.

If the file is missing, use the defaults below, say so in the report, and suggest running `/review-triage-config init`. Skip any rule whose `expires` date has passed.

## 2. Describe how the flow changed

Before scoring, read the diff for behaviour, not lines. Write a short **flow summary**:

- **Paths changed:** which user or system flows now run differently (e.g. "refund request → approval → payout").
- **New calls or side effects:** calls, writes, events or external requests that happen now and didn't before, or stopped happening.
- **Data reach:** inputs that now land somewhere new, or data now visible to someone new.
- **Unchanged behaviour:** what is pure refactor, rename, move or formatting.

A rename across fifty files is one line here. One new branch in billing is the story. Use this summary to drive the scoring and the attention map.

## 2a. Check the module's business rules

Path rules say where risk is. Invariants say what must stay true. For every module the PR touches, load **only that module's** invariants (not the whole repo's). Find each one's `@invariant <id>:` comments (`git grep -n "@invariant <id>:"`) to get the rule text and every place it is enforced. Then check each rule against the changed code and the code paths it calls:

| Verdict | Meaning |
| --- | --- |
| **Holds** | The change doesn't touch the rule, or the check is still in place on every changed path. Say which line enforces it. |
| **Broken** | A changed path can now reach the forbidden state, or the check was removed, bypassed or weakened. Quote the hunk. |
| **Unsure** | You can't tell from the diff (the check lives in code you can't see, or a new path skips the usual entry point). Say what a human must confirm. |

Any **Broken** or **Unsure** forces `full_review` and goes at the top of the attention map, with the rule's text quoted. The user can also ask for this directly: "check PR 123 against the refunds rules" runs this step for that module only.

## 2b. Scrutinise rule changes

A change to a rule is riskier than a change to code, because it changes what "correct" means. Treat these as **rule changes**:

- An invariant is added, removed or reworded in a module file.
- A path rule's `level` is lowered (for example `sacred` to `normal`), or a rule is removed.
- An `@invariant` comment is added, removed, reworded or moved away from its check.
- The code directly under an `@invariant` comment changes (the check it describes).
- An invariant's `id` is in a module file but no `@invariant` comment for it is left in the code. The rule has lost its enforcement point: flag it as **orphaned**.

For every rule change, always `full_review`, at the top of the report, and:

1. **Before and after.** Quote the old and new rule text, or the old and new check, side by side.
2. **Why now.** Find the reason in the PR description or linked ticket. If there is none, say so and ask for it.
3. **Every enforcement point.** List every `@invariant <id>:` comment in the repo, then search for other places that enforce or assume the same rule without a tag (same field names, status values, error messages). Say whether this PR updates each one. A rule changed in one place and not the others is a split rule: flag it. An untagged check that enforces the rule is a finding: suggest adding the tag.
4. **Callers affected.** List the flows that hit the changed check, from the flow summary.
5. **Tests.** Check that tests cover the new rule, including the case the old rule blocked. No test for the new behaviour is a finding.
6. **Owner sign-off.** Name the invariant's or module's `owner` and say their approval is needed. Never treat a rule change as approved by anyone else.

## 3. Score the change

| Signal | Points |
| --- | --- |
| Hits a `sacred` rule, or touches auth, permissions, tenancy or data visibility, payments, secrets or crypto | +4 |
| Schema or data migration, data deletion, backfill | +4 |
| Public API, event or message contract change | +3 |
| New or changed external dependency | +2 (+2 more if new to the repo) |
| Infra, CI, deploy, feature-flag defaults or runtime config | +2 |
| New behaviour in the flow summary (not a pure refactor) | +2 |
| Behaviour changed with no tests added or changed | +2 |
| Concurrency, retries, caching, idempotency or error-handling paths | +2 |
| Over ~400 changed lines outside tests and generated files | +1 |
| Agent-authored with no linked ticket or spec | +1 |
| Only touches `ignore` rules, docs, comments, tests, formatting or generated files | -3 |
| Pure refactor with tests unchanged and passing | -2 |

Any +4 hit forces at least a full review. Apply `weights` overrides from the config.

## 4. Pick the tier

| Tier | Score (default) | Meaning |
| --- | --- | --- |
| Auto | below 3 | Machine checks are enough. A human may skim. |
| Quick look | 3 to 5 | A human reads only the attention map. |
| Full review | 6 or more, or any forced hit | A proper human review, starting with the attention map. |

When unsure between two tiers, pick the higher one and say why.

## 5. Build the attention map

List the hunks a human must judge, most important first, at most 7:

```
### <file>:<start>-<end>  (<signal or rule id>)
What changed: <one plain sentence about behaviour>
Why a human: <the judgement a machine can't make: intent, trust, product behaviour, long-term cost>
Ask: <one concrete question for the author or reviewer>
```

Good questions are specific: "Who can now read tenant records through this endpoint?", "What happens to rows written before this migration runs?", "What did you try instead of adding this library?". Say how many hunks you left out as machine-checkable.

## 6. Report

Post in chat, in this order:

1. **Tier and score**, one line: `Full review · score 9 (forced: billing-core)`.
2. **Rule changes**, if any, from step 2b.
3. **Business rules**: each checked invariant with Holds, Broken or Unsure.
4. **Flow summary** from step 2.
5. **Attention map** from step 5.
6. **Score working**: the signals and rules that applied, with the file that triggered each.
7. **Gaps**: anything you couldn't judge (binary files, a diff too large to read whole, no ticket).

If the user asks, post it as a PR comment with `gh pr comment <n> --body-file <file>`. Never approve, request changes, merge or label a PR unless the user asks for that exact action.

## 7. Record every decision

Nobody should have to report outcomes by hand. After every run, append one line to `.review-triage/log.jsonl`, whether or not anyone disagrees:

```json
{"pr": 123, "sha": "abc123", "date": "2026-12-21", "tier": "quick_look", "score": 4, "rules_fired": ["billing-core"], "files": ["src/billing/refund.ts"], "map_hunks": ["src/billing/refund.ts:40-60"]}
```

The `review-triage-config` skill reads this log later and works out from the repo's own history whether each call was right. Outcomes come from what actually happened, not from people remembering to say so.

If a reviewer does say a call was wrong ("this is actually sacred", "this didn't need review"), add `"correction": "<what they said>"` to that PR's line and propose the matching one-line config edit as a small PR. Never edit `.review-triage.yml` without approval.

## Rules

- The skill points; humans judge. Never phrase output as an approval.
- Read the code, not just paths. A file in `utils/` that changes a permission check is high risk.
- Keep the attention map short. If everything is highlighted, nothing is.
- Don't lower a tier because the author is senior or the change came from an agent that is usually right.
