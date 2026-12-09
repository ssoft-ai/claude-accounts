# Launcher

The launcher folder is `CLAUDE_ACCOUNTS_BIN`, by default `%USERPROFILE%\bin` on Windows and
`~/.local/bin` elsewhere. `add` rewrites a launcher whose content differs, and reports a
launcher folder missing from `PATH`. The launcher names the script and the account folder
by absolute path:

```bat
@echo off
setlocal
node "C:\path\to\claude-account.mjs" sync work
set "CLAUDE_CONFIG_DIR=C:\Users\me\.claude-work"
claude %*
exit /b %errorlevel%
```

```sh
#!/bin/sh
node '/path/to/claude-account.mjs' sync work
CLAUDE_CONFIG_DIR='/home/me/.claude-work' exec claude "$@"
```

The launcher runs `claude` whatever the sync status was: a conflict leaves the account
usable and is printed on every start until resolved.

## Acceptance Criteria

- **LAUNCH-1.** Given `add work`, then the launcher holds the content stated above, naming
  the script and `~/.claude-work` of this computer by absolute path.
- **LAUNCH-2.** Given a sync that exits 1, when the launcher runs, then `claude` starts with
  `CLAUDE_CONFIG_DIR` set to the account folder.
