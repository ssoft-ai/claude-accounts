import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { withSandbox, readJson, linkTarget, samePath, snapshot, markRunning } from './sandbox.mjs';

test('ADD-1: add links every store folder but the per-account ones, and the shared files', withSandbox((sb) => {
  sb.seedStore();
  const r = sb.run('add', 'work');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const acc = sb.acc('work');

  for (const d of ['projects', 'plugins', 'skills']) {
    assert.ok(samePath(linkTarget(path.join(acc, d)), path.join(sb.store, d)), d);
  }
  for (const d of ['sessions', 'cache']) {
    assert.strictEqual(linkTarget(path.join(acc, d)), null, `${d} is per account`);
  }
  for (const f of ['settings.json', 'CLAUDE.md', 'history.jsonl']) {
    assert.ok(samePath(linkTarget(path.join(acc, f)), path.join(sb.store, f)), f);
  }
  assert.ok(!fs.existsSync(path.join(acc, 'stats-cache.json')), 'an unlisted file is not linked');
  assert.ok(!fs.existsSync(path.join(acc, '.credentials.json')), 'the login is not linked');
  assert.ok(fs.existsSync(sb.launcher('work')));
  assert.match(r.stdout, /claude-work \/login/);
}));

test('ADD-1: the new .claude.json carries the copied keys only', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  const j = readJson(path.join(sb.acc('work'), '.claude.json'));
  assert.deepStrictEqual(j, { hasCompletedOnboarding: true, autoUpdates: false });
}));

test('ADD-2: add again leaves an existing .claude.json unchanged', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  sb.login('work');
  const file = path.join(sb.acc('work'), '.claude.json');
  const before = fs.readFileSync(file, 'utf8');
  const r = sb.run('add', 'work');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
}));

test('ADD-3: remove deletes the folder and the launcher and keeps the store', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  const before = snapshot(sb.store);
  const r = sb.run('remove', 'work');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(sb.acc('work')));
  assert.ok(!fs.existsSync(sb.launcher('work')));
  assert.deepStrictEqual(snapshot(sb.store), before);
}));

test('ADD-4: remove refuses a folder that is no account folder', withSandbox((sb) => {
  sb.seedStore();
  const copy = sb.acc('copy');
  fs.mkdirSync(copy);
  fs.writeFileSync(path.join(copy, 'precious.txt'), 'keep');
  const r = sb.run('remove', 'copy');
  assert.strictEqual(r.status, 1);
  assert.strictEqual(fs.readFileSync(path.join(copy, 'precious.txt'), 'utf8'), 'keep');
}));

test('ADD-5: remove refuses while a Claude Code of the account runs', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  markRunning(sb.acc('work'));
  const before = [snapshot(sb.acc('work')), snapshot(sb.bin)];
  const r = sb.run('remove', 'work');
  assert.strictEqual(r.status, 1);
  assert.deepStrictEqual([snapshot(sb.acc('work')), snapshot(sb.bin)], before);
}));

test('ADD-6: the new .claude.json comes from the store of the account first', withSandbox((sb) => {
  sb.seedStore();
  const other = path.join(sb.root, 'other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, '.claude.json'), JSON.stringify({ autoUpdates: true, userID: 'x' }));
  sb.run('add', 'work', '--store', other);
  assert.deepStrictEqual(readJson(path.join(sb.acc('work'), '.claude.json')), { autoUpdates: true });
}));

test('ADD-7: remove refuses while the account folder holds data of its own or its store is unknown', async (t) => {
  const cases = {
    'a folder the store lacks': (sb, acc) => { fs.mkdirSync(path.join(acc, 'newthing')); fs.writeFileSync(path.join(acc, 'newthing', 'd.txt'), 'd'); },
    'a .md file the store lacks': (sb, acc) => fs.writeFileSync(path.join(acc, 'notes.md'), 'n'),
    'a real folder where a link belongs': (sb, acc) => { fs.unlinkSync(path.join(acc, 'skills')); fs.mkdirSync(path.join(acc, 'skills')); },
    'backups of doctor': (sb, acc) => fs.mkdirSync(path.join(acc, '.doctor-backup', '20260101T000000Z'), { recursive: true }),
    'a missing store': (sb) => fs.renameSync(sb.store, path.join(sb.root, 'unmounted')),
    'an unreadable record': (sb, acc) => fs.writeFileSync(path.join(acc, 'claude-accounts.json'), '{'),
  };
  for (const [label, setup] of Object.entries(cases)) {
    await t.test(label, withSandbox((sb) => {
      sb.seedStore();
      sb.run('add', 'work');
      const acc = sb.acc('work');
      setup(sb, acc);
      const before = snapshot(acc);
      const r = sb.run('remove', 'work');
      assert.strictEqual(r.status, 1, `${label}: ${r.stdout}`);
      assert.match(r.stderr, /doctor work|restore it/, label);
      assert.deepStrictEqual(snapshot(acc), before, label);
    }));
  }
});

test('ADD-8: add for an account whose store is missing creates nothing', withSandbox((sb) => {
  const store = path.join(sb.root, 'usb');
  sb.run('add', 'work', '--store', store);
  fs.renameSync(store, path.join(sb.root, 'elsewhere'));
  const r = sb.run('add', 'work');
  assert.strictEqual(r.status, 1);
  assert.ok(!fs.existsSync(store));
}));
