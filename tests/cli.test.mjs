import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { withSandbox, snapshot, SCRIPT } from './sandbox.mjs';

test('CLI-1: an invalid name or command exits 2 and changes nothing', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  const before = [snapshot(sb.home), snapshot(sb.bin)];
  const cases = [
    ['add', 'Bad Name'], ['add', '-x'], ['add'], ['add', 'a', 'b'], ['add', 'a', '--store'],
    ['frobnicate', 'work'], [], ['sync'], ['sync', 'work', 'extra'], ['remove', '../x'],
    ['move-store', 'work'], ['doctor', 'work', '--force'], ['doctor', 'a', 'b'],
  ];
  for (const args of cases) {
    const r = sb.run(...args);
    assert.strictEqual(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
  }
  assert.deepStrictEqual([snapshot(sb.home), snapshot(sb.bin)], before);
}));

test('CLI-2: an unreadable record or a store that is a file gives one line, no stack trace', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  fs.writeFileSync(path.join(sb.acc('work'), 'claude-accounts.json'), '{ broken');
  for (const args of [['add', 'work'], ['sync', 'work'], ['move-store', 'work', path.join(sb.root, 'x')]]) {
    const r = sb.run(...args);
    assert.strictEqual(r.status, 1, args.join(' '));
    assert.match(r.stderr, /doctor work --fix/);
    assert.doesNotMatch(r.stderr, /\n\s+at /);
  }
  const file = path.join(sb.root, 'file');
  fs.writeFileSync(file, '');
  const r = sb.run('add', 'lab', '--store', file);
  assert.strictEqual(r.status, 1);
  assert.ok(!fs.existsSync(sb.acc('lab')));
}));

test('CLI-3: on macOS the script exits 2 and changes nothing', withSandbox((sb) => {
  sb.seedStore();
  const before = [snapshot(sb.home), snapshot(sb.bin)];
  const asMac = 'data:text/javascript,Object.defineProperty(process,"platform",{value:"darwin"})';
  const r = spawnSync(process.execPath, ['--import', asMac, SCRIPT, 'add', 'work'], { env: sb.env, encoding: 'utf8' });
  assert.strictEqual(r.status, 2, r.stderr);
  assert.match(r.stderr, /macOS is not supported/);
  assert.deepStrictEqual([snapshot(sb.home), snapshot(sb.bin)], before);
}));
