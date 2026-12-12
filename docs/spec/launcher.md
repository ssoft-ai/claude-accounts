# Launcher

The launcher folder is `CLAUDE_ACCOUNTS_BIN`, by default `%USERPROFILE%\bin` on Windows and
`~/.local/bin` elsewhere. `add` rewrites a launcher of the account whose content differs, one
made by hand included, and reports a launcher folder missing from `PATH`. A file of the
launcher's name that does not set `CLAUDE_CONFIG_DIR` to the account folder is someone
else's: `add` keeps it and exits 1, and `remove` leaves it. The launcher names the script
and the account folder by absolute path:

```bat
@echo off
setlocal
call node "C:\path\to\claude-account.mjs" sync work
if errorlevel 3 exit /b 3
set "CLAUDE_CONFIG_DIR=C:\Users\me\.claude-work"
claude %*
exit /b %errorlevel%
```

```sh
#!/bin/sh
node '/path/to/claude-account.mjs' sync work
[ $? -eq 3 ] && exit 3
CLAUDE_CONFIG_DIR='/home/me/.claude-work' exec claude "$@"
```

The launcher runs `claude` whatever the sync status was, except 3: a conflict leaves the
account usable and is printed on every start until resolved, while a store half moved is
no place to run in. `call` returns to the launcher where `node` is a `node.cmd` shim of a
version manager.

## Acceptance Criteria

- **LAUNCH-1.** Given `add work`, then the launcher holds the content stated above, naming
  the script and `~/.claude-work` of this computer by absolute path.
- **LAUNCH-2.** Given a sync that exits 1, when the launcher runs, then `claude` starts with
  `CLAUDE_CONFIG_DIR` set to the account folder.
- **LAUNCH-3.** Given a launcher made by hand that sets `CLAUDE_CONFIG_DIR` to
  `~/.claude-work`, when `add work` runs, then the launcher holds the content stated above;
  given any other file of the launcher's name, then `add` exits 1 and the file is unchanged.
- **LAUNCH-4.** Given a store holding the marker of an unfinished `move-store`, when the
  launcher runs, then it exits 3 without starting `claude`.
