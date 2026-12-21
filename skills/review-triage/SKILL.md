---
name: review-triage
description: Score a pull request or diff for risk, summarise how the flow changed, pick a review tier (auto, quick look, full review), and point the human reviewer at the exact hunks that need judgement. Use for /review-triage.
---

# review-triage

Decides how much human review a change needs, and where that review should go. It never approves or merges anything. Its job is to keep the human gate sharp: less time on changes a machine can check, more time on the few places only a person can judge.

Input: a PR number or URL, a branch, or "the current diff". Get the diff with `gh pr diff <n>` and `gh pr view <n> --json files,title,body`, or `git diff <base>...HEAD`.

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

If the file is missing, use the defaults below, say so in the report, and suggest running `/review-triage-config init`. Skip any rule whose `expires` date has passed.

## 2. Describe how the flow changed

Before scoring, read the diff for behaviour, not lines. Write a short **flow summary**:

- **Paths changed:** which user or system flows now run differently (e.g. "refund request → approval → payout").
- **New calls or side effects:** calls, writes, events or external requests that happen now and didn't before, or stopped happening.
- **Data reach:** inputs that now land somewhere new, or data now visible to someone new.
- **Unchanged behaviour:** what is pure refactor, rename, move or formatting.

A rename across fifty files is one line here. One new branch in billing is the story. Use this summary to drive the scoring and the attention map.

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
2. **Flow summary** from step 2.
3. **Attention map** from step 5.
4. **Score working**: the signals and rules that applied, with the file that triggered each.
5. **Gaps**: anything you couldn't judge (binary files, a diff too large to read whole, no ticket).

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
