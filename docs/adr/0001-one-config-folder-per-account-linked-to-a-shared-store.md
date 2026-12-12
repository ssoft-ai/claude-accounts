# ADR-0001: One config folder per account, linked to a shared store

## Context

Claude Code keeps everything in one config folder: `~/.claude`, or the folder
`CLAUDE_CONFIG_DIR` names. That folder holds two kinds of state:

| State | Where | Belongs to |
|---|---|---|
| the login | `.credentials.json` | one account |
| account identity, Remote Control machine id, onboarding | `.claude.json` | one account |
| registry of running processes | `sessions/` | one account: an entry names a process and its keys |
| conversations, memory, plans, file history | `projects/`, `file-history/`, `plans/` | everyone |
| settings, instructions, skills, agents, commands, hooks, plugins | `settings.json`, `CLAUDE.md`, `skills/`, `plugins/` and the rest | everyone |

Requirements:
- several accounts run at the same time on one computer;
- every account sees the same sessions and resumes them;
- Remote Control works on every account, which takes a full OAuth login per account;
- the shared state lives where the user chooses, such as another drive, and can move there
  later;
- one computer may hold several groups of accounts, each sharing within itself and with
  nothing outside it;
- sharing between computers is out of scope.

## Decision

Each account gets a config folder of its own, `~/.claude-<name>`, used as
`CLAUDE_CONFIG_DIR`. It holds the per-account state as real files and folders, and links
every shared item to one shared store.

The store is a folder the user chooses when adding the account, and each account folder
records the path of its own store; without a choice it is `~/.claude`. The accounts
recording one store form a group: they share that store, are introduced to each other and
share decisions with each other, and share nothing with another group. A store holds
shared state only and is no config folder of any account, and lies inside neither an
account folder nor another store.

A command moves the store of a group to another place, rewrites the path recorded in each
account of the group and relinks them. Once a store has left `~/.claude`, that folder is a
plain Claude Code config folder again, used by `claude` started without
`CLAUDE_CONFIG_DIR`, with its own login and outside every group.

What is shared is decided by two rules:
- **Folders** are shared unless a list of per-account folders names them.
- **Files** are shared only when a list of shared files names them, or when they are `*.md`
  files of the store.

A launcher brings the links up to date before every start of an account.

## Alternatives Considered

| Alternative | Rejected because |
|---|---|
| One folder, swapping `.credentials.json` between accounts | two accounts cannot run at once |
| `claude setup-token` per account in one folder | a long-lived token does not support Remote Control |
| A full copy of the folder per account, synchronised | two writers of one session file diverge, and a sync tool resolves conflicts after the fact |
| A list of shared folders instead of per-account ones | a folder a new Claude Code version adds stays unshared until the list is updated, and the version that adds it is the one a user runs |
| Sharing `sessions/` too | each account would read the other's running processes as its own |
| Sharing every file of the store | a file a new version adds may hold one login's state, and sharing it would leak that state across accounts |
| The store fixed at `~/.claude` | the shared state, sessions above all, grows to gigabytes on the system drive, and cannot be put elsewhere |
| The store path in an environment variable | every shell that runs the tool must carry it, and one that does not sees another store |
| One settings file per computer naming the store | a computer could hold one group only |
| A file in the store listing its accounts | the list and the account folders can disagree, and an account removed by hand stays listed |

## Consequences

- A session continues under another account through `/resume` once it is left under the
  first one. Two processes writing one session at once still corrupt it; nothing here
  prevents that.
- Claude Code records the owning account in each session and stops before another account
  continues it. It skips that stop for a pair of accounts the user approved once. Sync
  introduces every logged-in account to the others in their `.claude.json` and records that
  approval for every pair, so a shared session continues under any account in place; a
  copy is never made. Removing that approval is the user's to do by hand.
- Decisions about the computer that Claude Code keeps in one account's `.claude.json` are
  shared: folder trust, MCP servers, approvals of a project's `.mcp.json` servers and of
  external `CLAUDE.md` includes, GitHub repository paths. A folder trusted under one account
  loads its `.claude/settings.local.json` and hooks under all of them without a question,
  and an MCP server's environment, tokens included, reaches every account. Withdrawing a
  decision is the user's to do in every account.
- Remote Control stops when the computer signs in to another account (2.1.340), and memory
  may stay in local files once a project is used by two accounts. Both are Claude Code
  guards that this layout meets and does not remove.
- Claude Code creates a folder a new version adds as a real folder in the config folder it
  runs in, an account folder. Sync reports such a folder, absent from the store and named
  by no per-account entry, on every start, and the doctor command moves it into the store
  and links it, sharing it from then on: the right default for almost every folder. A
  future per-account folder is shared by mistake until the per-account list names it; the
  next sync then replaces the link with a real folder, and whatever the account wrote
  through the link stays in the store.
- A file added by a future version is not shared until the list names it.
- Plugins are installed once, in the store, for every account. Two accounts updating
  plugins at the same moment write the same folder. Claude Code records the absolute path
  of each installed plugin in the JSON files of `plugins/`, spelled through the account
  folder it ran in; sync rewrites such a path into the store, and moving the store rewrites
  every path into the new one, so a plugin outlives the account that installed it.
- On Windows, file links are symlinks, which need Developer Mode or an elevated shell.
  Folders use junctions, which need neither, and which cannot lead to a network share: a
  store on Windows lies on a local volume.
- Sync writes the `.claude.json` of the account it starts and no other, since another
  account's Claude Code may be running and rewriting its own file. An account learns of a
  decision made under another one, or of another account's login, at its own next start.
  A second terminal of the same account may still be running and rewrite its file, or the
  plugin files, in the instant between sync's read and write; Claude Code's own processes
  share that window with each other, and the risk is accepted.
- While the store is `~/.claude`, that folder is both the store and the config folder of
  `claude` started without `CLAUDE_CONFIG_DIR`, with a login of its own. Once the store has
  moved, `claude` without `CLAUDE_CONFIG_DIR` sees neither the shared sessions nor the
  shared settings; every shared use goes through a launcher.
- Moving a store moves gigabytes and relinks every account of its group, so it runs only
  while no Claude Code of that group runs, and resumes where it stopped when interrupted.
- An account that records a wrong path drops out of its group silently: it is introduced
  to no one and shares nothing. The doctor command reports each account with its group and
  each link that leads into a store other than the recorded one.
- An empty store has no folders to link, so the tool creates in it the folders and files a
  layout names as shared before linking them; otherwise Claude Code would create them as
  real items in the first account and share nothing.

Qualities traded: reliability against stale or diverging state is bought with portability,
since links are created differently on Windows and elsewhere (ADR-0002).

## Assumptions

The decision stops holding when one of these does:

- Claude Code reads every path from `CLAUDE_CONFIG_DIR`, `.claude.json` included.
- Conversations live in `projects/`, outside `sessions/`.
- Claude Code follows junctions and symlinks without replacing them. It writes some files
  by replacing them; a symlink to such a file would then be replaced by a real file, which
  the sync reports as a conflict.
- `knownAccounts` and `approvedAccountMoves` in `.claude.json` keep the format Claude Code
  2.1.346 writes, and an approved pair continues a session without the dialog.
- `userID`, `machineID` and `remoteControlMachineId` in `.claude.json` identify one config
  folder, and Claude Code creates new ones when they are absent.
