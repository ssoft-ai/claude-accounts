# Account Folder and Layout

## What an Account Folder Holds

| Item | Kind | Rule |
|---|---|---|
| `.credentials.json` | per-account file | the login, written by `/login` |
| `.claude.json` | per-account file | account identity and the ids of this config folder (`userID`, `machineID`, `remoteControlMachineId`), onboarding state |
| `claude-accounts.json` | per-account file | `{ "store": "<absolute path>" }`: the shared store of the account, written by `add` and `move-store` |
| a folder named `per-account-dir` in the layout | per-account folder | created by Claude Code when it needs it; a link found there is replaced by an empty folder |
| any other folder of the shared store | link | junction on Windows, symlink elsewhere |
| a real folder absent from the store and named `per-account-dir` nowhere, or a real `shared-file` or `*.md` file absent from the store | conflict | Claude Code created it; sync reports it, and doctor moves it into the store and links it |
| a file named `shared-file` in the layout, or any `*.md` file of the shared store | link | symlink |
| any other file of the shared store | not linked | a new file may hold the state of one login, so files are shared only by name |

Folders are shared unless the layout names them, because Claude Code adds folders across
versions and almost every one of them holds shared content. `sessions` stays per account:
it is the registry of running processes, while the conversations themselves live in
`projects`.

## Layout File

One entry per line, `<kind> <value>`; lines with another kind are ignored.

```
per-account-dir sessions
shared-dir projects
shared-file settings.json
shared-file CLAUDE.md
copied-key autoUpdates
```

| Kind | Means |
|---|---|
| `per-account-dir` | a folder each account keeps for itself |
| `shared-dir` | a folder sync creates in the store when absent, so that an empty store still has it to link |
| `shared-file` | a file linked from the store; sync creates it there when absent, holding `{}` for a `.json` file and nothing otherwise |
| `copied-key` | a key a new `.claude.json` receives |

`claude-accounts.txt` in the shared store takes the same format and adds entries for this
computer, such as a file of one's own that `CLAUDE.md` imports.

## Acceptance Criteria

- **ACC-1.** Given a file written through an account's `settings.json` link, then the shared
  store's `settings.json` holds the change.
- **ACC-2.** Given a folder `~/.claude-<name>` holding neither `claude-accounts.json` nor a
  link, then `doctor` lists no account of that name, and `remove` and `move-store` naming it
  exit 1 and leave it unchanged.
