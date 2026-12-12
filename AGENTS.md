# AGENTS.md - claude-accounts

A Node.js script giving each Claude Code account a config folder of its own, `~/.claude-<name>`,
linked to a shared store, `~/.claude` by default, so the accounts of one store run at once
over the same sessions. The problem: `README.md`.

## Repository Layout

```
claude-account.mjs  The script: every command, using only Node.js's own modules
layout.txt          The layout of an account folder, read by the script
tests/              node:test suites, one per spec document, named by criterion: npm test
docs/adr/           Architecture decision records, NNNN-<title>.md
docs/spec/          The behaviour the script implements, one document per area; the contract
                    its tests check, criteria named by document prefix
CHANGELOG.md        Keep a Changelog
```

## Conventions

- `docs/spec/` is the contract. A change of behaviour changes the spec, the script and
  its tests in the same pull request.
- The script uses only Node.js's own modules and runs on Node.js 20 or later; adding an npm
  dependency is a decision for `docs/adr/`.
- A decision that is expensive to reverse gets a record in `docs/adr/` before the code
  implementing it is offered.
- Issues, branches, commits and pull requests: `CONTRIBUTING.md`. `main` takes changes only
  through a pull request merged with a merge commit; an agent merges only on an explicit
  instruction naming that pull request.
- Every user-visible change gets a line under `[Unreleased]` in `CHANGELOG.md`.
- Never write to the real `~/.claude`, `%USERPROFILE%\.claude`, an account folder or a store
  while developing: point `HOME` or `USERPROFILE` at a temporary folder, and pass a store
  inside it.
