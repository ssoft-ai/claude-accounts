# Sync

`sync <name>` runs on every start of the account through its launcher. It adds and removes
links and adds JSON keys; it never moves or overwrites a real item, which is
[doctor.md](doctor.md)'s to repair.

Syncing, in order:

1. Reads the shared store from `claude-accounts.json`, and refuses with exit 3 while the
   store holds the marker of an unfinished `move-store` ([store.md](store.md)); otherwise
   creates there each `shared-dir` and `shared-file` of the layout that is absent.
2. Removes every link of the account folder whose target no longer exists.
3. For each folder of the shared store: a per-account folder present as a link becomes a
   real empty folder; any other folder is linked unless an item of that name exists. A real
   folder of the account folder that the store lacks and no `per-account-dir` names, and a
   real `shared-file` or `*.md` file the store lacks, is a conflict: Claude Code created it
   there, and doctor moves it into the store.
4. Links each shared file of the shared store that is absent from the account folder.
5. Introduces the logged-in accounts of the group to each other, as described below.
6. Shares the decisions about this computer and its projects between the accounts of the
   group, as described below.
7. Rewrites in each JSON file directly under the store's `plugins` every absolute path
   through `<account folder>/plugins` of an account of the group into the same path under
   `<store>/plugins`: Claude Code records the path of an installed plugin as spelled
   through the config folder it runs in, and that spelling breaks once the account is
   removed.

Claude Code records the account that owns each session in its transcript, and stops before
another account continues it with a dialog: exit, change the login, continue in a copy, or
continue and not ask again for that pair of accounts. The last choice is offered only for an
owner the running account knows. Both facts live in `.claude.json`:

| Key | Holds |
|---|---|
| `knownAccounts` | `{ <accountUuid>: { "emailAddress": …, "organizations": { <organizationUuid>: <name> } } }` |
| `approvedAccountMoves` | `{ "login:<fromAccount>:<fromOrg>>login:<toAccount>:<toOrg>": true }` |

A logged-in account is an account folder whose `.claude.json` holds `oauthAccount`. Sync of
a logged-in account adds to its own `.claude.json`, for every other logged-in account of
the group, the other's `knownAccounts` entry and the approval of moves from the other to
it. Sync only adds these keys: it changes no other key and removes nothing.

Claude Code records in the `.claude.json` of the account that made them some decisions that
belong to the computer rather than to the account. Sync adds to the `.claude.json` of the
account it syncs the decisions of every other account of the group; `<path>` is a key of
`projects`, added when absent:

| Key | Merge |
|---|---|
| `projects[<path>].hasTrustDialogAccepted` | `true` in one account sets `true` in all |
| `projects[<path>].hasClaudeMdExternalIncludesApproved` | `true` in one account sets `true` in all |
| `projects[<path>].enabledMcpjsonServers`, `disabledMcpjsonServers` | a server named in either list of one account is added to the same list of an account that names it in neither |
| `projects[<path>].mcpServers`, top-level `mcpServers` | a server is added under its name to an account that has no server of that name |
| `githubRepoPaths` | the paths of each repository are united, without duplicates |

Sync never sets `false`, never removes an entry and never replaces a server or a value an
account already holds. Every other key, the account identity, the Remote Control state and
the caches among them, stays as the account wrote it. A decision made under one account
thus holds under every account of its group from that account's next start on, and under
no account of another group.

Sync writes the `.claude.json` of no account other than the one it syncs: another account's
Claude Code may be running and rewriting its own file. Each account takes up the
introductions and decisions of the others at its own next start.

Two launchers may sync one account at the same moment. A link the other sync created
between the check and the creation is not a conflict and is not reported. A link that
cannot be created is a conflict. A conflict that sync reports names `doctor <name> --fix`.

## Acceptance Criteria

- **SYNC-1.** Given an account, when a folder appears in the shared store and `sync` runs,
  then the folder is linked and `sync` prints one line for it; a second `sync` prints
  nothing.
- **SYNC-2.** Given an account, when a linked store folder is deleted and `sync` runs, then
  the link is removed.
- **SYNC-3.** Given an account folder holding a real folder where a link belongs, when
  `sync` runs, then it exits 1 and the folder and its content are unchanged.
- **SYNC-4.** Given two logged-in accounts of one group, when `sync` runs for each, then
  each `.claude.json` holds the other in `knownAccounts` and approves moves from the other,
  and every other key is unchanged.
- **SYNC-5.** Given a folder trusted under one account, when `sync` runs for another, then
  that account opens the folder without the trust dialog.
- **SYNC-6.** Given an MCP server added under one account, and a server of another name
  under a second account, when `sync` runs for each, then both accounts hold both servers,
  each unchanged, and a server of a name an account already holds is not replaced.
- **SYNC-7.** Given two logged-in accounts recording different stores, when `sync` runs for
  both, then neither `.claude.json` holds the other in `knownAccounts`, and a folder trusted
  under one stays untrusted under the other.
- **SYNC-8.** Given a session left under one account, when the other account's launcher runs
  `--resume <id>`, then the session continues in place without the "This session belongs to
  another account" dialog.
- **SYNC-9.** Given a real folder and a real `*.md` file of the account folder that the store
  lacks, when `sync` runs, then it exits 1 naming `doctor <name> --fix` for each and both are
  unchanged.
- **SYNC-10.** Given a plugin path in the store's `plugins/installed_plugins.json` spelled
  through the account folder, when `sync` runs, then the path names the same plugin under
  the store and every other value is unchanged.
- **SYNC-11.** Given two accounts of one group, when `sync` runs for one, then the
  `.claude.json` of the other is unchanged.
