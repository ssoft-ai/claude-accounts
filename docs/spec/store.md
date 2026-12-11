# Shared Store and Groups

`add <name> --store <path>` records `<path>` as the account's store, creating the folder
when absent; without `--store` it records `~/.claude`. The accounts recording the same
store, compared as absolute paths after resolving links, form a group. A store lies inside
neither an account folder nor another store; `add` refuses such a path, exits 1 and creates
nothing.

`move-store <name> <path>` moves the store of the group of `<name>`:

1. It refuses, exits 1 and changes nothing while a Claude Code of any account of the group
   runs, or when `<path>` exists, is not empty and is no partial move of this store, or lies
   inside an account folder or another store.
2. It moves every shared item of the store into `<path>`: each folder other than a
   `per-account-dir`, each `shared-file`, each `*.md` file and `claude-accounts.txt`. Across
   volumes it copies an item, compares the copy's size, then deletes the original.
3. It writes `<path>` into the `claude-accounts.json` of every account of the group and
   syncs each of them, which replaces every link into the old store.

The old store keeps whatever is not shared: a login, a `.claude.json`, `per-account-dir`
folders and unlisted files. When the old store is `~/.claude`, that folder is afterwards a
plain Claude Code config folder for `claude` started without `CLAUDE_CONFIG_DIR`.

An interrupted `move-store` leaves some items at each place; running it again with the same
`<path>` moves the rest and finishes.

## Acceptance Criteria

- **STORE-1.** Given an absent folder `<dir>`, when `add work --store <dir>` runs, then
  `<dir>` holds every `shared-dir` of the layout, `claude-accounts.json` of `work` names
  `<dir>`, and every link of `work` leads into `<dir>`.
- **STORE-2.** Given `add` without `--store`, then `claude-accounts.json` of the account
  names `~/.claude`.
- **STORE-3.** Given a path inside an account folder, when `add work --store <path>` runs,
  then it exits 1 and creates nothing.
- **STORE-4.** Given a group of two accounts and no Claude Code of them running, when
  `move-store <name> <dir>` runs, then every shared item is in `<dir>`, every link of both
  accounts leads into `<dir>`, both `claude-accounts.json` name `<dir>`, and the old store
  keeps its `.credentials.json` and `.claude.json`.
- **STORE-5.** Given a live process named in the `sessions` of any account of the group,
  when `move-store` runs, then it exits 1 and the store and every account folder are
  unchanged.
- **STORE-6.** Given a non-empty `<dir>` holding no item of the store, when `move-store
  <name> <dir>` runs, then it exits 1 and nothing changes.
- **STORE-7.** Given a `move-store` stopped after moving part of the items, when it runs
  again with the same path, then the outcome equals STORE-4.
