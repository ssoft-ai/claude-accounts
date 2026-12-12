import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { withSandbox, writeJson, snapshot } from './sandbox.mjs';

test('ACC-1: a write through the settings.json link reaches the store', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  fs.writeFileSync(path.join(sb.acc('work'), 'settings.json'), '{"theme":"light"}');
  assert.strictEqual(fs.readFileSync(path.join(sb.store, 'settings.json'), 'utf8'), '{"theme":"light"}');
}));

test('ACC-2: a ~/.claude-* folder without a record or a link is no account', withSandbox((sb) => {
  sb.seedStore();
  fs.unlinkSync(path.join(sb.store, '.credentials.json'));
  sb.run('add', 'work');
  sb.login('work');
  const copy = path.join(sb.home, '.claude-backup');
  fs.mkdirSync(copy);
  writeJson(path.join(copy, '.claude.json'), { userID: 'copied' });
  fs.writeFileSync(path.join(copy, 'precious.txt'), 'keep');
  const before = snapshot(copy);

  const doctor = sb.run('doctor');
  assert.strictEqual(doctor.status, 0, doctor.stdout + doctor.stderr);
  assert.doesNotMatch(doctor.stdout, /backup/);
  assert.strictEqual(sb.run('remove', 'backup').status, 1);
  assert.strictEqual(sb.run('move-store', 'backup', path.join(sb.root, 'x')).status, 1);
  assert.deepStrictEqual(snapshot(copy), before);
}));
