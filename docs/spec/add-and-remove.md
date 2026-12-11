# Add and Remove

## Add

`add <name> [--store <path>]`, in order:

1. Refuses an invalid name, and a store path [store.md](store.md) refuses.
2. Creates `~/.claude-<name>` and records the store in its `claude-accounts.json`.
3. Syncs the account as [sync.md](sync.md) states.
4. Creates `.claude.json` as stated below.
5. Writes the launcher as [launcher.md](launcher.md) states.
6. Prints every step, the group the account joins, and the hint to run
   `claude-<name> /login`.

Running `add` again for an existing account changes nothing it already holds, and brings
the rest up to date.

`.claude.json` is created only when absent, from `~/.claude/.claude.json` or, failing that,
`~/.claude.json`, carrying only the keys named `copied-key` in the layout. The login, the
account identity and the Remote Control machine id are never copied.

## Remove

`remove <name>` deletes the links of the account folder, then the folder and the launcher,
and prints one line. Nothing of the shared store is touched.

## Acceptance Criteria

- **ADD-1.** Given a shared store, when `add work` runs, then `~/.claude-work` links every
  store folder except the per-account ones, links the shared files present, holds a
  `.claude.json` without `oauthAccount`, and the launcher exists.
- **ADD-2.** Given an account with a `.claude.json`, when `add` runs again, then the file is
  unchanged.
- **ADD-3.** Given `remove work`, then `~/.claude-work` and the launcher are gone and every
  file of the shared store is unchanged.
