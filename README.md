# codespeech-skills

Agent skills from [codespeech.com](https://codespeech.com).

## review-triage

Two skills that keep human code review focused where it matters.

- **`review-triage`** runs on a pull request. It summarises how the flow changed, scores the risk, picks a tier (auto, quick look, full review) and points the reviewer at the few hunks that need human judgement, each with one question to ask. It never approves or merges.
- **`review-triage-config`** looks after `.review-triage.yml`, the team-owned list of sacred, normal and ignored code that triage reads. It has three modes: `init` (mine history and run a short team session), `refresh` (after incidents, new modules or triage corrections) and `prune` (quarterly removal of dead, silent, overridden or expired rules).

### Why

AI makes code cheap to produce, so reviewers drown in diffs and start rubber-stamping. An overloaded gate gives you the delay without the protection. These skills shrink what a human has to look at so the gate stays sharp.

### Install

With Node.js, using the [skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add thetechdabbler/codespeech-skills                              # pick skills interactively
npx skills add thetechdabbler/codespeech-skills --skill review-triage         # one skill
npx skills add thetechdabbler/codespeech-skills -g                           # for all your projects
```

It works with Claude Code, Cursor, Codex and other agents, and records the install in `skills-lock.json` so your team can restore the same versions.

Or copy the folders under `skills/` into your agent's skills directory by hand, for example `.claude/skills/`.

### Use

```
/review-triage-config init      # once per repo
/review-triage 123              # on a PR
/review-triage-config refresh   # after an incident, a new module, or corrections
/review-triage-config prune     # about once a quarter
```

See [`examples/.review-triage.yml`](examples/.review-triage.yml) for the config format.

## License

MIT
