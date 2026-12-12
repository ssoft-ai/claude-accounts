# Doctor

Sync runs on every start and never moves or overwrites anything. Doctor runs on demand,
finds every problem sync cannot settle, and with `--fix` repairs it. Without `--fix` it
changes nothing.

| Check | Problem | Severity | `--fix` |
|---|---|---|---|
| store record | `claude-accounts.json` missing or not valid JSON | fail | every link of the account leads into one store: records that store; otherwise none |
| shared store | the recorded store is missing | fail | none; restore it, or `move-store` was interrupted: run it again |
| shared store | the recorded store equals, lies inside or holds an account folder, or lies inside or holds another store | fail | none |
| shared store | it holds the marker of an unfinished `move-store` | fail | none; run `move-store` again |
| shared store | `.credentials.json` in the store: a login left there | warn | none; remove it once no session started without `CLAUDE_CONFIG_DIR` runs |
| account folder | missing | fail | none; run `add` |
| platform | on Windows, file symlinks not permitted | fail | none |
| link | a link whose target no longer exists | warn | removes it |
| link | a store item without its link | warn | creates the link |
| link | a link pointing elsewhere than the store item of its name, another store included | fail | replaces it with the right link |
| link | a per-account folder present as a link | warn | replaces it with an empty folder |
| link | a real folder where a link belongs | fail | walks the folder: moves each item absent from the store into the store, and each file present in both into the backup; then removes the emptied folders and links the folder |
| link | a real folder the store lacks and no `per-account-dir` names, or a real `shared-file` or `*.md` file the store lacks | fail | moves it into the store, then links it |
| link | a real file where a link belongs | fail | identical to the store file: replaces it with the link; the store file an empty stand-in sync created (empty, or `{}`): moves the account's file over it, then links it; different: moves it into the backup, then links it |
| login | `.credentials.json` is a link | fail | removes the link; the account then runs `/login` |
| login | `.claude.json` has no `oauthAccount` | warn | none; run `claude-<name> /login` |
| `.claude.json` | missing | fail | creates it as `add` does |
| `.claude.json` | not valid JSON | fail | moves it into the backup, then creates it as `add` does |
| `.claude.json` | `userID`, `machineID` or `remoteControlMachineId` equal to that of another account, or of `<store>/.claude.json`, `~/.claude/.claude.json` or `~/.claude.json` | fail | removes the three keys from this account; Claude Code creates new ones |
| `.claude.json` | `oauthAccount` of the same account as another account folder or one of those files | warn | none: two folders of one login share its limits |
| `.claude.json` | an introduction or a shared decision of [sync](sync.md) steps 5 and 6 missing | warn | applies steps 5 and 6 to this account |
| launcher | missing or with content other than [launcher.md](launcher.md) states | warn | writes it |
| launcher | a file of its name that is no launcher of the account | warn | none; rename or remove that file |
| launcher | its folder is not on `PATH` | warn | none |

An item moved into the store on another volume is copied, compared by size, then deleted.

The backup folder is `~/.claude-<name>/.doctor-backup/<UTC time as yyyyMMddTHHmmssZ>/`; it
holds every item doctor moves away, under its own name, and is created only when one is.
Doctor deletes nothing but links, folders it emptied, a real file identical to the store's,
and the keys named above.

A Claude Code of the account runs when `sessions/<pid>.json` of the account folder names a
live process. While one runs, `--fix` leaves a real folder or file where a link belongs as
it is and reports it as not fixed, since the process may be writing into it.

Doctor prints each group as `store <path>: <name> <name> …`, then one line per problem,
`<name>: <fail|warn> <check>: <problem>`, followed with `--fix` by `fixed` or
`not fixed: <reason>`, and `<name>: ok` for an account with none.

## Acceptance Criteria

- **DOC-1.** Given an account with any problem, when `doctor <name>` runs without `--fix`,
  then it exits 1 and the account folder, the store and the launcher are unchanged.
- **DOC-2.** Given a healthy account, when `doctor <name>` runs, then it prints `<name>: ok`
  and exits 0.
- **DOC-3.** Given a real folder where a link belongs, holding a file absent from the store
  and a file present in it, when `doctor <name> --fix` runs, then the first file is in the
  store, the second is in the backup folder, the store's own file is unchanged, and the item
  is a link.
- **DOC-4.** Given a real file identical to the store's where a link belongs, when `doctor
  <name> --fix` runs, then the item is a link and no backup folder exists.
- **DOC-5.** Given a real file differing from the store's where a link belongs, when `doctor
  <name> --fix` runs, then the account's copy is in the backup folder and the item is a
  link.
- **DOC-6.** Given a `remoteControlMachineId` equal to another account's, when `doctor
  <name> --fix` runs, then it exits 0, the account's `.claude.json` holds none of `userID`,
  `machineID` and `remoteControlMachineId`, and every other key it held is unchanged.
- **DOC-7.** Given a live process named in the account's `sessions`, and a real folder where
  a link belongs, when `doctor <name> --fix` runs, then the folder is unchanged and reported
  as not fixed.
- **DOC-8.** Given an account whose links lead into a store other than the recorded one,
  when `doctor <name> --fix` runs, then every link leads into the recorded store.
- **DOC-9.** Given a real folder and a real `*.md` file of the account that the store lacks,
  when `doctor <name> --fix` runs, then their content is in the store and each item is a
  link.
- **DOC-10.** Given ids equal to those of `~/.claude/.claude.json`, when `doctor <name> --fix`
  runs, then the account's `.claude.json` holds none of them and `~/.claude/.claude.json` is
  unchanged.
- **DOC-11.** Given a missing store record, a link to a missing item, `.credentials.json` as a
  link, a per-account folder as a link, an unlinked store folder, a launcher made by hand,
  an invalid `.claude.json` and a missing introduction, when `doctor <name> --fix` runs,
  then each is repaired and a following `doctor <name>` exits 0.
- **DOC-12.** Given accounts of two stores, when `doctor` runs without a name, then it prints
  each store with its accounts and each account's result.
- **DOC-13.** Given an account's own `CLAUDE.md` and a new store whose `CLAUDE.md` sync
  created empty, when `doctor <name> --fix` runs, then the store's `CLAUDE.md` holds the
  account's text, the item is a link, and no backup folder exists.
