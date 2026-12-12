# claude-accounts

Several Claude Code accounts on one computer, running at the same time over one set of
sessions, memory, settings, skills and plugins.

## Problem

Claude Code keeps a login and everything it works with in one config folder, `~/.claude`
by default or the folder `CLAUDE_CONFIG_DIR` names. A second account therefore needs a
second folder, and a second folder starts with no sessions, no memory, no settings and no
plugins. Continuing a session under another account when one account reaches its usage
limit, or running Remote Control on each account, takes the same state in every folder.

claude-accounts gives each account a folder of its own, `~/.claude-<name>`, holding only
what belongs to one login. Everything else is a link into a shared store, a folder chosen
when the account is added, `~/.claude` by default. The accounts sharing one store form a
group; a computer may hold several groups, which share nothing with each other. A launcher
`claude-<name>` brings the links up to date and starts Claude Code under that account.

## Platforms

One script, `claude-account.mjs`, runs on Windows and Linux under Node.js 20 or later and
needs no `npm install`. macOS is not supported: there is no Mac to test it on.

| Platform | Needs besides Node.js |
|---|---|
| Windows 10 1703 and later | Developer Mode or an elevated shell, for file symlinks |
| Linux, WSL | nothing |

## Usage

```sh
node claude-account.mjs add work                  # ~/.claude-work over the store ~/.claude
node claude-account.mjs add lab --store ~/lab     # another group, over its own store
claude-work /login                                # once per account, then /remote-control
claude-work --resume <id>                         # continue a session left under another account
node claude-account.mjs doctor --fix              # find and repair what sync cannot settle
```

The launcher `claude-<name>` is written to `~/bin` on Windows and `~/.local/bin`
elsewhere, or to `CLAUDE_ACCOUNTS_BIN`; that folder belongs on `PATH`. Every command is
stated in `docs/spec/`. Tests: `npm test`.

## Moving From a Hand-Made Setup

Account folders `~/.claude-<name>` whose items already link into `~/.claude` become
accounts of the script without being recreated:

1. Close every Claude Code of those accounts.
2. Name in `~/.claude/claude-accounts.txt` what the hand-made setup kept apart from
   `layout.txt`: a folder each account keeps for itself as `per-account-dir <name>`, a file
   to share as `shared-file <name>`.
3. Run `node claude-account.mjs doctor` to see what it would change, then
   `node claude-account.mjs doctor --fix`. It records `~/.claude` as the store of each
   account, replaces each launcher that sets `CLAUDE_CONFIG_DIR` to the account folder, and
   reports what it cannot repair.
4. Delete the script of the hand-made setup once `doctor` reports every account `ok`: the
   launchers no longer call it.

## Documentation

| Document | Holds |
|---|---|
| `docs/adr/` | the architecture decisions |
| `docs/spec/` | the behaviour of the script, one document per area, starting at `docs/spec/README.md` |
| `CONTRIBUTING.md` | how a change reaches `main` |
| `AGENTS.md` | the repository layout and conventions for a coding agent |
| `CHANGELOG.md` | the changes of each release |

## License

MIT, see `LICENSE.md`.
