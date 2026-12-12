# Add and Remove

## Add

`add <name> [--store <path>]`, in order:

1. Refuses an invalid name, a store path [store.md](store.md) refuses, and a computer on
   which file symlinks cannot be created.
2. Creates `~/.claude-<name>` and records the store in its `claude-accounts.json`.
3. Syncs the account as [sync.md](sync.md) states.
4. Creates `.claude.json` as stated below.
5. Writes the launcher as [launcher.md](launcher.md) states.
6. Prints every step, the group the account joins, and the hint to run
   `claude-<name> /login`.

Running `add` again for an existing account changes nothing it already holds, and brings
the rest up to date; a `--store` other than the recorded one is reported and ignored, since
`move-store` moves a store. A recorded store that is missing stops `add` with exit 1, as it
stops sync: an unmounted drive or a renamed folder is not to be replaced by an empty store.

`.claude.json` is created only when absent, from the first of `<store>/.claude.json`,
`~/.claude/.claude.json` and `~/.claude.json` that exists, carrying only the keys named
`copied-key` in the layout. The login, the
account identity and the Remote Control machine id are never copied.

## Remove

`remove <name>` deletes the links of the account folder, then the folder and the launcher,
and prints one line. Nothing of the shared store is touched. It refuses with exit 1, and
changes nothing, a folder that is no account folder, an account a Claude Code runs under,
an account folder holding data of its own: a real item where a link belongs, an item the
store lacks that sync reports, or a non-empty `.doctor-backup`; and an account whose
record is unreadable or whose store is missing, since its own data cannot then be told
apart. The refusal names `doctor <name> --fix`, which moves the first two into the store,
or asks for the store to be restored. An account whose store is gone for good is removed by
hand: delete its folder and its launcher.

## Acceptance Criteria

- **ADD-1.** Given a shared store, when `add work` runs, then `~/.claude-work` links every
  store folder except the per-account ones, links the shared files present, holds a
  `.claude.json` without `oauthAccount`, and the launcher exists.
- **ADD-2.** Given an account with a `.claude.json`, when `add` runs again, then the file is
  unchanged.
- **ADD-3.** Given `remove work`, then `~/.claude-work` and the launcher are gone and every
  file of the shared store is unchanged.
- **ADD-4.** Given a folder `~/.claude-copy` that is no account folder, when `remove copy`
  runs, then it exits 1 and the folder is unchanged.
- **ADD-5.** Given a live process named in the account's `sessions`, when `remove` runs, then
  it exits 1 and the account folder and the launcher are unchanged.
- **ADD-6.** Given a store holding a `.claude.json`, when `add work --store` names it, then
  `work` receives the copied keys of that file.
- **ADD-7.** Given an account folder holding a folder or a `*.md` file the store lacks, a
  real folder where a link belongs, or a non-empty `.doctor-backup`, or an account whose
  store is missing or whose record is unreadable, when `remove` runs, then it exits 1 and
  the folder is unchanged.
- **ADD-8.** Given an account whose recorded store is missing, when `add` runs, then it exits
  1 and the store is not created.
