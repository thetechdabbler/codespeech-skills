# codespeech-skills

Agent skills I build while learning AI engineering in public at [codespeech.com](https://codespeech.com). Each one comes out of a real problem I hit at work or while writing a post, and I add new ones as I find them.

## What these skills believe

**AI made typing cheap, so judgement got more valuable.** "Software engineering is solved" has been said before, about compilers, high-level languages and frameworks. Each time the work moved up a level. Deciding what to build, how it fits and what will hurt in two years is still the job. These skills try to free up attention for that.

**Skills propose, people decide.** None of these skills approves, merges, publishes or deletes anything on its own. They gather evidence, draft a change and point at what a human should look at. A person makes the call.

**Evidence over anecdote.** Plenty of loud claims about AI are one team's good week. Every rule or suggestion a skill makes comes with the evidence behind it: the commit, the incident, the file, the reviewer's correction. If there's no evidence, there's no proposal.

**Teams own their rules.** What counts as sacred code differs from team to team. A skill can draft the rules, but the team that owns the code decides them and changes them through pull requests, like any other code.

**Rules evolve, and they go stale.** Knowledge should grow as you work, not in a yearly cleanup, and it needs pruning too. Rules carry who added them, why, when they last mattered and when they expire, so a stale rule can be spotted and removed.

## Skills

### review-triage

When agents write most of the code, reviewers drown in diffs and start rubber-stamping. An overloaded review gate gives you the delay without the protection. The fix is to shrink what a human has to look at, not to remove the human.

`review-triage` reads a pull request and:

1. Summarises how the **flow** changed: which paths run differently, which calls or writes are new, where data now reaches. A rename across fifty files is one line; one new branch in billing is the story.
2. Scores the risk from plain signals (auth, permissions, payments, migrations, contracts, new dependencies, untested behaviour changes) plus your team's own rules.
3. Picks a tier: **auto**, **quick look** or **full review**.
4. Checks the **business rules** of each module it touches. Each rule lives in the code as an `@invariant` comment right above the check that enforces it, so a coding agent editing that file reads the rule while it works, not only at review. Triage checks each rule (for example "if a refund is already in progress, don't start another") and marks each one Holds, Broken or Unsure. It loads only those modules' rules, not the whole repo's.
5. Builds an **attention map** of up to seven hunks, each with why it needs a human and one sharp question to ask.

A change to a rule is riskier than a change to code, because it changes what "correct" means. When a PR rewords a business rule, lowers a level or edits the code that enforces a rule, triage always asks for a full review and opens with the old and new rule side by side, the reason for the change, every other place in the repo that enforces the same rule, the tests that cover it, and the owner whose sign-off is needed.

Its scope and expected behaviour are written down in the skill as given/then rules: when it stops, when it never gives `auto`, and what must be true after every run. The same cases are in [`tests/review-triage.cases.yml`](tests/review-triage.cases.yml), so the team can check them like tests.

It starts with rules a person can read and argue with, not a black-box model. Once there's a history of corrections, the weights can be tuned from real outcomes.

### review-triage-config

Looks after `.review-triage.yml`, the team's list of sacred, normal and ignored code. Larger repos can split rules **by module**, one file per module under `.review-triage/modules/`, each owned by its team through CODEOWNERS. The strictest matching rule wins, and the report shows numbers per module.

| Mode | When | What it does |
| --- | --- | --- |
| `init` | Once per repo | Mines hotfixes, reverts and CODEOWNERS for hot spots, then runs a short team session asking one question per area: "If this broke quietly, how bad is it?" |
| `refresh` | After an incident, a new module, an ownership change or triage corrections | Updates when rules last fired and proposes additions or level changes |
| `prune` | About once a quarter | Flags rules whose paths are gone, that haven't fired in six months, that reviewers keep overriding, that have expired or that no longer have an owner |

Nobody has to report outcomes. Every triage decision is logged, and the config skill works out from the repo's own history whether each call was right: a revert or hotfix on the same files within 30 days means triage under-called it, and review comments outside the attention map mean it missed a hunk. Rules grow from those outcomes, and decay is handled by the quarterly prune. A sacred rule is never removed without its owner's approval.

### verify-ai-code

An agent saying "done" is a claim, not evidence. `verify-ai-code` checks a change against its spec, one requirement at a time, and works with any coding agent or model.

| Mode | When | What it does |
| --- | --- | --- |
| `prepare` | Before any code | Turns requirements into runnable scenarios, pins existing behaviour with characterization tests and slices the work |
| `check` | After each slice | Runs it end to end, mutation-tests the changed files and hands off to an independent verifier |
| `verify` | In a fresh session | Takes only the spec, the diff and the repo, and marks each requirement covered, partial, missing or unverified, with proof |

The session that wrote the code can't give a pass. Run `verify` with memory off, ideally on a model from a different vendor. The expected behaviour is in [`tests/verify-ai-code.cases.yml`](tests/verify-ai-code.cases.yml).

## Install

With Node.js, using the [skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add thetechdabbler/codespeech-skills                          # pick skills interactively
npx skills add thetechdabbler/codespeech-skills --skill review-triage     # one skill
npx skills add thetechdabbler/codespeech-skills -g                       # for all your projects
```

It works with Claude Code, Cursor, Codex and other agents, and records the install in `skills-lock.json` so your team can restore the same versions.

Or copy the folders under `skills/` into your agent's skills directory by hand, for example `.claude/skills/`.

## Use

```
/review-triage-config init      # once per repo
/review-triage 123              # on a pull request
/review-triage-config refresh   # after an incident, a new module, or corrections
/review-triage-config prune     # about once a quarter
/review-triage-config report    # is triage working?
/verify-ai-code prepare         # before building a feature
/verify-ai-code check           # after each slice
/verify-ai-code verify          # in a fresh session, with the spec and the diff
```

See [`examples/`](examples/) for a root config, two module files and a matching CODEOWNERS.

## Adding a skill

Each skill lives in `skills/<name>/SKILL.md` and should follow the beliefs above: it proposes rather than acts, shows its evidence, and leaves the final call to a person.

## License

MIT
