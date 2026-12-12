# Shared Store and Groups

`add <name> --store <path>` records `<path>` as the account's store, creating the folder
when absent; without `--store` it records `~/.claude`. The accounts recording the same
store, compared as absolute paths after resolving links, form a group. A store neither
equals, lies inside nor holds an account folder, the account being added included, and
neither lies inside nor holds another store; the home folder, holding every account
folder, is thereby no store. `add` refuses such a path, exits 1 and creates nothing.

`move-store <name> <path>` moves the store of the group of `<name>`:

1. It refuses, exits 1 and changes nothing while a Claude Code of any account of the group,
   or one started without `CLAUDE_CONFIG_DIR` in the store itself, runs; when `<path>` is the
   store, or exists, is not empty and is no partial move of this store; or when `<path>` is
   a place `add` refuses.
2. It moves every shared item of the store into `<path>`: each folder other than a
   `per-account-dir`, each `shared-file`, each `*.md` file and `claude-accounts.txt`. Across
   volumes it copies an item, compares the copy's size, then deletes the original. An item
   present at both places is one of three. The partial copy of an interrupted move across
   volumes is replaced. The whole copy of an item whose original was being deleted is kept,
   and each file of the original that the copy holds at the same size and not older is
   deleted; a file left over stops the move with exit 1, naming what to move by hand. An
   empty folder left in the store is deleted. Anything else stops the move with exit 1.
   While the store an account records holds the marker of a move, as its source or its
   target, `move-store` to any other place refuses with exit 1 and names the command
   finishing that move.
3. It rewrites each plugin path recorded under the old store, or through an account folder
   of the group, into the new store, as [sync.md](sync.md) step 7 does.
4. It writes `<path>` into the `claude-accounts.json` of every account of the group and
   syncs each of them, which replaces every link into the old store.

The old store keeps whatever is not shared: a login, a `.claude.json`, `per-account-dir`
folders and unlisted files. When the old store is `~/.claude`, that folder is afterwards a
plain Claude Code config folder for `claude` started without `CLAUDE_CONFIG_DIR`.

An interrupted `move-store` leaves some items at each place; running it again with the
same `<path>` moves the rest and finishes. `move-store` writes `.claude-accounts-move`, a
JSON object naming the old store `from`, the new one `to`, and the item being copied
across volumes `copying`, or whose whole copy is in place while its original is being
deleted `deleting`, into both places before it moves anything, and deletes it when done:
`<path>` holding that file for this store is a partial move. While the store an account
records holds it, the old store or the new, sync of that account refuses with exit 3 and
names the command finishing the move, so that no start recreates the moved folders in the
old store. The marker leaves the old store after every account of the group records
`<path>`, and `<path>` last; a `move-store` naming the store an account already records,
while `<path>` holds the marker, relinks the accounts not yet relinked, even when the old
store was deleted meanwhile.

## Acceptance Criteria

- **STORE-1.** Given an absent folder `<dir>`, when `add work --store <dir>` runs, then
  `<dir>` holds every `shared-dir` of the layout, `claude-accounts.json` of `work` names
  `<dir>`, and every link of `work` leads into `<dir>`.
- **STORE-2.** Given `add` without `--store`, then `claude-accounts.json` of the account
  names `~/.claude`.
- **STORE-3.** Given a path equal to, inside or around an account folder, `work`'s own
  included, or inside another store, when `add work --store <path>` runs, then it exits 1
  and creates nothing.
- **STORE-4.** Given a group of two accounts and no Claude Code of them running, when
  `move-store <name> <dir>` runs, then every shared item is in `<dir>`, every link of both
  accounts leads into `<dir>`, both `claude-accounts.json` name `<dir>`, and the old store
  keeps its `.credentials.json` and `.claude.json`.
- **STORE-5.** Given a live process named in the `sessions` of any account of the group, or
  of the store, when `move-store` runs, then it exits 1 and the store and every account
  folder are unchanged.
- **STORE-6.** Given a non-empty `<dir>` holding no item of the store, or a `<dir>` `add`
  refuses, when `move-store <name> <dir>` runs, then it exits 1 and nothing changes.
- **STORE-7.** Given a `move-store` stopped after moving part of the items, when it runs
  again with the same path, then the outcome equals STORE-4.
- **STORE-8.** Given a `move-store` stopped after moving `projects`, when a launcher of the
  group starts, then sync exits 3 naming `move-store`, the old store gets no `projects`,
  and the next `move-store` keeps every moved session.
- **STORE-9.** Given plugin paths recorded under the old store and through an account
  folder, when `move-store` runs, then each names the same plugin under the new store.
- **STORE-10.** Given a `move-store` stopped after relinking one account of two, when it
  runs again with the same path, then the other account records `<path>` and links into it,
  and neither store holds the marker.
- **STORE-11.** Given a `move-store` across volumes stopped while deleting the original of an
  item whose copy is whole, when it runs again with the same path, then the copy is kept
  whole and the original is gone.
- **STORE-12.** Given an unfinished `move-store` to one path, when `move-store` names another
  path for an account of either store, then it exits 1 naming the first path and nothing
  changes.
- **STORE-13.** Given a `move-store` stopped while deleting an original, and a file written
  into that original since, or rewritten at the same size, when it runs again, then it
  exits 1 and the file is kept.
- **STORE-14.** Given a `move-store` stopped while relinking, and the old store deleted
  since, when it runs again with the same path, then every account of the group records
  `<path>` and the marker is gone.
