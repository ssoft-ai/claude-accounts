import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withSandbox, writeJson, SCRIPT, IS_WIN } from './sandbox.mjs';

/** A stand-in for claude that prints the folder it was given. */
function fakeClaude(sb) {
  if (IS_WIN) {
    fs.writeFileSync(path.join(sb.bin, 'claude.cmd'), '@echo CONFIG=%CLAUDE_CONFIG_DIR% ARGS=%*\r\n');
  } else {
    fs.writeFileSync(path.join(sb.bin, 'claude'), '#!/bin/sh\necho "CONFIG=$CLAUDE_CONFIG_DIR ARGS=$*"\n', { mode: 0o755 });
  }
}

function runLauncher(sb, name) {
  return IS_WIN
    ? spawnSync(`"${sb.launcher(name)}" --resume x`, { env: sb.env, encoding: 'utf8', shell: true })
    : spawnSync(sb.launcher(name), ['--resume', 'x'], { env: sb.env, encoding: 'utf8' });
}

test('LAUNCH-1: the launcher names the script and the account folder by absolute path', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  const text = fs.readFileSync(sb.launcher('work'), 'utf8');
  const acc = sb.acc('work');
  const expected = IS_WIN
    ? ['@echo off', 'setlocal', `call node "${SCRIPT}" sync work`, 'if errorlevel 3 exit /b 3',
       `set "CLAUDE_CONFIG_DIR=${acc}"`, 'claude %*', 'exit /b %errorlevel%', ''].join('\r\n')
    : ['#!/bin/sh', `node '${SCRIPT}' sync work`, '[ $? -eq 3 ] && exit 3',
       `CLAUDE_CONFIG_DIR='${acc}' exec claude "$@"`, ''].join('\n');
  assert.strictEqual(text, expected);
  if (!IS_WIN) assert.ok(fs.statSync(sb.launcher('work')).mode & 0o100, 'executable');
}));

test('LAUNCH-2: the launcher starts claude in the account folder after a failed sync', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  // A conflict makes sync exit 1.
  fs.mkdirSync(path.join(sb.store, 'teams'));
  fs.mkdirSync(path.join(sb.acc('work'), 'teams'));
  assert.strictEqual(sb.run('sync', 'work').status, 1);

  fakeClaude(sb);
  const r = runLauncher(sb, 'work');
  assert.ok(r.stdout.includes(`CONFIG=${sb.acc('work')} ARGS=--resume x`), r.stdout + r.stderr);
}));

test('LAUNCH-3: add replaces a launcher of the account and keeps any other file', withSandbox((sb) => {
  sb.seedStore();
  const hand = IS_WIN
    ? '@echo off\r\nset "CLAUDE_CONFIG_DIR=%USERPROFILE%\\.claude-work"\r\nclaude %*\r\n'
    : '#!/bin/sh\nCLAUDE_CONFIG_DIR="$HOME/.claude-work" exec claude "$@"\n';
  fs.writeFileSync(sb.launcher('work'), hand);
  assert.strictEqual(sb.run('add', 'work').status, 0);
  assert.match(fs.readFileSync(sb.launcher('work'), 'utf8'), /claude-account\.mjs/);

  fs.writeFileSync(sb.launcher('lab'), 'my own tool\n');
  const r = sb.run('add', 'lab');
  assert.strictEqual(r.status, 1);
  assert.strictEqual(fs.readFileSync(sb.launcher('lab'), 'utf8'), 'my own tool\n');
}));

test('LAUNCH-4: the launcher does not start claude while a move-store is unfinished', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  const dest = path.join(sb.root, 'moved');
  fs.mkdirSync(dest);
  const marker = { from: sb.store, to: dest, copying: null };
  writeJson(path.join(dest, '.claude-accounts-move'), marker);
  writeJson(path.join(sb.store, '.claude-accounts-move'), marker);
  fakeClaude(sb);
  const r = runLauncher(sb, 'work');
  assert.strictEqual(r.status, 3, r.stdout + r.stderr);
  assert.ok(!r.stdout.includes('CONFIG='), r.stdout);
  assert.match(r.stderr, /move-store work/);
}));
