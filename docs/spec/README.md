# Specification: claude-accounts

## Goal

As a person holding several Claude Code subscriptions, I want to run each of them on one
computer at the same time, every one of them seeing the same sessions, memory, settings,
skills and plugins, so that I can continue a session under another account when one
account reaches its usage limit, and keep Remote Control working on every account.

The design follows ADR-0001 (shared store) and ADR-0002 (one Node.js script).

## Documents

| Document | States |
|---|---|
| [account-folder.md](account-folder.md) | what an account folder holds, and the layout file |
| [store.md](store.md) | how an account records its shared store, groups of accounts, and `move-store` |
| [add-and-remove.md](add-and-remove.md) | `add` and `remove`, and the `.claude.json` a new account receives |
| [sync.md](sync.md) | `sync`: links, introductions between accounts, shared decisions |
| [launcher.md](launcher.md) | the launcher `claude-<name>` |
| [doctor.md](doctor.md) | `doctor`: every check and its repair |

Each document ends with its acceptance criteria, named by a prefix of its own, which the
tests of the script name in turn.

## Terms

| Term | Meaning |
|---|---|
| shared store | the folder holding the one copy of everything the accounts of a group share; chosen at `add`, `~/.claude` (`%USERPROFILE%\.claude` on Windows) when none is chosen |
| group | the accounts whose folders record the same shared store |
| account | a Claude Code login with its own folder `~/.claude-<name>`, used as `CLAUDE_CONFIG_DIR` |
| account folder | a folder `~/.claude-<name>` holding `claude-accounts.json` or at least one link; a copy of a config folder, holding neither, is no account folder |
| account name | lowercase letters, digits, `_` and `-`, starting with a letter or a digit |
| launcher | `claude-<name>` (`claude-<name>.cmd` on Windows): syncs the account, then runs `claude` with `CLAUDE_CONFIG_DIR` set to the account folder |
| layout | `layout.txt` beside the script, extended by `claude-accounts.txt` in the group's shared store when that file exists |

## Platforms

`claude-account.mjs` runs on Windows and Linux under Node.js 20 or later, using only
Node.js's own modules.

| Platform | Needs besides Node.js |
|---|---|
| Windows 10 1703+ | Developer Mode or an elevated shell for file symlinks; folders are linked as junctions, so a store lies on a local volume |
| Linux, WSL | nothing |

The script runs the same from any shell, Git Bash included: Node.js creates real links
whichever shell starts it.

## Commands

```
node claude-account.mjs add <name> [--store <path>]
node claude-account.mjs sync|remove <name>
node claude-account.mjs move-store <name> <path>
node claude-account.mjs doctor [<name>] [--fix]
```

| Command | Does | Prints |
|---|---|---|
| [`add`](add-and-remove.md) | creates the account folder, records its store, syncs it, creates `.claude.json`, writes the launcher | every step, the group it joins, and the `/login` hint |
| [`sync`](sync.md) | syncs an existing account folder | only the links it adds or removes, and conflicts |
| [`remove`](add-and-remove.md) | deletes the links of the account folder, then the folder and the launcher | one line |
| [`move-store`](store.md) | moves the shared store of the group of `<name>` to `<path>` and relinks every account of the group | every item moved, and every account relinked |
| [`doctor`](doctor.md) | checks one account, or every account folder `~/.claude-*` group by group when no name is given; with `--fix`, repairs what it can | each group with its store, then one line per problem, or `<name>: ok` |

## Exit Status

| Status | When |
|---|---|
| 0 | done; for `doctor`, no problem remains |
| 1 | for `doctor`, a problem remains; for `add` and `move-store`, a path [store.md](store.md) refuses; for `remove` and `move-store`, a folder that is no account folder, or a Claude Code running; otherwise the shared store or the account folder is missing, or a conflict: a real item stands where a link belongs, or a link cannot be created. A conflicting item is never moved or overwritten |
| 2 | usage: unknown command, invalid name, wrong number of arguments, Node.js older than 20, macOS |
| 3 | `sync` of an account whose store a `move-store` left unfinished ([store.md](store.md)) |

An error prints one line naming what failed, and for a damaged account the command that
repairs it; a stack trace is no message.

The launcher runs `claude` whatever the sync status was, except 3: a conflict leaves the
account usable and is printed on every start until resolved.

## Acceptance Criteria

- **CLI-1.** Given an invalid name or command, then the script exits 2 and changes nothing.
- **CLI-2.** Given an account whose `claude-accounts.json` is not valid JSON, when `add`,
  `sync` or `move-store` names it, then it exits 1 with a message naming `doctor <name>
  --fix` and no stack trace; given a `--store` naming a file, then `add` exits 1 and creates
  no account folder.
- **CLI-3.** Given macOS, when any command runs, then it exits 2 and changes nothing.

## Out of Scope

- macOS: there is no Mac to test the script on.
- Sharing between computers.
- Logging in: each account runs `/login` once through its launcher, then `/remote-control`.
- Two processes writing the same session at once: a session is resumed under another
  account only after it was left under the first one.
- Migrating a login already stored in the shared store into an account folder.
- Withdrawing the introductions of a removed account from the others: they name an account
  that no longer runs here and grant nothing to anyone else.
