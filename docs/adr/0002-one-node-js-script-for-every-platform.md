# ADR-0002: One Node.js script for every platform, reading one layout file

## Context

ADR-0001 needs a tool that creates the links of an account folder and keeps them current.
The tool runs on Windows, Linux and WSL, before every start of an account, so its
start-up time is paid on every launch.

Links differ by platform:

| Platform | Folder link | File link |
|---|---|---|
| Windows | junction, no privilege needed | symlink, needs Developer Mode or elevation |
| Linux | symlink | symlink |

Besides links, the tool edits `.claude.json`: it copies keys into a new one, introduces the
accounts to each other, merges folder trust, MCP servers and approvals, and `doctor` checks
and repairs it. That is nested JSON merged by rules, which a shell cannot do without an
external JSON tool.

Claude Code's native installer brings no Node.js. The plugins this tool's users run with
Claude Code do need Node.js, so it is already installed wherever the tool is wanted.

## Decision

One script, `claude-account.mjs`, implements the specification on every platform. It needs
Node.js 20 or later and uses only Node.js's own modules, so it installs by copying and
needs no `npm install`.

Which folders stay per account, which files are shared and which keys a new `.claude.json`
receives is data, kept once in `layout.txt` beside the script. A computer adds its own
entries in `claude-accounts.txt` in the shared store.

## Alternatives Considered

| Alternative | Rejected because |
|---|---|
| A native script per platform family: PowerShell 7 on Windows, POSIX `sh` elsewhere | every behaviour, the JSON merges and `doctor` among them, is written and tested twice, and `sh` still needs `jq` or `python3` for JSON |
| One PowerShell script everywhere | PowerShell is absent from a default Linux install |
| One `sh` script, run on Windows through Git Bash | Git Bash creates a copy where a link is asked for, unless configured otherwise, and JSON still needs an external tool |
| A compiled binary (Go, Rust) | needs a build and a release per platform, and a binary nobody can read before running it |
| The lists written into the script | a computer's own entries would mean editing code |

## Consequences

- Each behaviour is implemented once, and one test suite runs on Windows and Linux. macOS is
  not supported: there is no Mac to test on, and its logins live in Keychain, which this
  decision has not examined.
- JSON is read and written by Node.js itself, with no external tool.
- Node.js 20 or later becomes a requirement on every platform. A computer running Claude
  Code without plugins may need to install it.
- The launcher starts Node.js before Claude Code on every launch, about 50 ms.
- On Windows, file symlinks still need Developer Mode or elevation; Node.js creates folder
  links as junctions, which need neither.
- A link the script makes is absolute, and so is the store path each account records, so
  moving the home folder breaks every link and every record; once each `claude-accounts.json`
  names the store at its new place, the next sync removes the broken links and creates new
  ones.

Qualities traded: portability is bought with one more runtime dependency, against
reliability lost when two implementations of the same merge rules drift apart.

## Assumptions

- Node.js 20 or later is on `PATH` wherever Claude Code runs with plugins.
- `fs.symlink` with type `junction` creates a junction on Windows without privilege.
