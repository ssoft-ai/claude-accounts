import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { withSandbox, readJson, writeJson, linkTarget, samePath, removeTree, snapshot, markRunning, oauth } from './sandbox.mjs';

/** A healthy logged-in account `work` over the seeded store. */
function healthy(sb) {
  sb.seedStore();
  fs.unlinkSync(path.join(sb.store, '.credentials.json'));
  sb.run('add', 'work');
  sb.login('work');
  return sb.acc('work');
}

function backups(acc) {
  const root = path.join(acc, '.doctor-backup');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).map((stamp) => path.join(root, stamp));
}

test('DOC-2: a healthy account is ok', withSandbox((sb) => {
  healthy(sb);
  const r = sb.run('doctor', 'work');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^work: ok$/m);
}));

test('DOC-1: doctor without --fix exits 1 and changes nothing', withSandbox((sb) => {
  const acc = healthy(sb);
  fs.unlinkSync(path.join(acc, 'plugins'));
  fs.mkdirSync(path.join(acc, 'plugins'));
  fs.writeFileSync(path.join(acc, 'plugins', 'x.txt'), 'x');
  fs.unlinkSync(sb.launcher('work'));
  const before = [snapshot(acc), snapshot(sb.store), fs.readdirSync(sb.bin)];
  const r = sb.run('doctor', 'work');
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /work: fail link: plugins/);
  assert.match(r.stdout, /work: warn launcher/);
  assert.deepStrictEqual([snapshot(acc), snapshot(sb.store), fs.readdirSync(sb.bin)], before);
}));

test('DOC-3: a real folder is merged into the store, clashes go to the backup', withSandbox((sb) => {
  const acc = healthy(sb);
  const real = path.join(acc, 'projects');
  fs.unlinkSync(real);
  fs.mkdirSync(path.join(real, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(real, 'sub', 'only-here.jsonl'), 'mine');
  fs.writeFileSync(path.join(real, 'session.jsonl'), 'account copy');

  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual(fs.readFileSync(path.join(sb.store, 'projects', 'sub', 'only-here.jsonl'), 'utf8'), 'mine');
  assert.strictEqual(fs.readFileSync(path.join(sb.store, 'projects', 'session.jsonl'), 'utf8'), '{"type":"user"}\n');
  const [backup] = backups(acc);
  assert.strictEqual(fs.readFileSync(path.join(backup, 'projects', 'session.jsonl'), 'utf8'), 'account copy');
  assert.ok(samePath(linkTarget(real), path.join(sb.store, 'projects')));
}));

test('DOC-4: a real file identical to the store file becomes a link without a backup', withSandbox((sb) => {
  const acc = healthy(sb);
  const file = path.join(acc, 'CLAUDE.md');
  fs.unlinkSync(file);
  fs.copyFileSync(path.join(sb.store, 'CLAUDE.md'), file);
  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(samePath(linkTarget(file), path.join(sb.store, 'CLAUDE.md')));
  assert.deepStrictEqual(backups(acc), []);
}));

test('DOC-5: a real file differing from the store file is backed up, then linked', withSandbox((sb) => {
  const acc = healthy(sb);
  const file = path.join(acc, 'CLAUDE.md');
  fs.unlinkSync(file);
  fs.writeFileSync(file, 'mine');
  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(samePath(linkTarget(file), path.join(sb.store, 'CLAUDE.md')));
  const [backup] = backups(acc);
  assert.strictEqual(fs.readFileSync(path.join(backup, 'CLAUDE.md'), 'utf8'), 'mine');
  assert.match(path.basename(backup), /^\d{8}T\d{6}Z$/);
}));

test('DOC-6: a Remote Control id shared with another account is removed with userID', withSandbox((sb) => {
  const acc = healthy(sb);
  sb.run('add', 'other');
  sb.login('other', { userID: 'u-other', remoteControlMachineId: 'rc-same' });
  sb.login('work', { userID: 'u-work', machineID: 'm-work', remoteControlMachineId: 'rc-same', numStartups: 7 });
  const before = readJson(path.join(acc, '.claude.json'));
  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /remoteControlMachineId/);
  const { knownAccounts, approvedAccountMoves, ...j } = readJson(path.join(acc, '.claude.json'));
  const { userID, machineID, remoteControlMachineId, ...kept } = before;
  assert.deepStrictEqual(j, kept);
  assert.strictEqual(readJson(path.join(sb.acc('other'), '.claude.json')).remoteControlMachineId, 'rc-same');
}));

test('DOC-7: a real folder is left alone while a Claude Code of the account runs', withSandbox((sb) => {
  const acc = healthy(sb);
  markRunning(acc);
  const real = path.join(acc, 'plugins');
  fs.unlinkSync(real);
  fs.mkdirSync(real);
  fs.writeFileSync(path.join(real, 'x.txt'), 'x');
  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /plugins.*not fixed/);
  assert.strictEqual(linkTarget(real), null);
  assert.strictEqual(fs.readFileSync(path.join(real, 'x.txt'), 'utf8'), 'x');
}));

test('DOC-8: links into another store are moved to the recorded store', withSandbox((sb) => {
  const acc = healthy(sb);
  const old = path.join(sb.root, 'old');
  sb.seedStore(old);
  for (const d of ['projects', 'plugins']) {
    fs.unlinkSync(path.join(acc, d));
    fs.symlinkSync(path.join(old, d), path.join(acc, d), process.platform === 'win32' ? 'junction' : 'dir');
  }
  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  for (const d of ['projects', 'plugins']) {
    assert.ok(samePath(linkTarget(path.join(acc, d)), path.join(sb.store, d)), d);
  }
  removeTree(old);
}));

test('DOC-12: doctor without a name checks every account, group by group', withSandbox((sb) => {
  healthy(sb);
  sb.run('add', 'solo', '--store', path.join(sb.root, 'other'));
  sb.login('solo');
  const r = sb.run('doctor');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^store .*: work$/m);
  assert.match(r.stdout, /^store .*other: solo$/m);
  assert.match(r.stdout, /^solo: ok$/m);
}));

test('DOC-9: a folder of the account only is moved into the store and linked', withSandbox((sb) => {
  const acc = healthy(sb);
  const own = path.join(acc, 'teams');
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(own, 't.json'), 'team');
  fs.writeFileSync(path.join(acc, 'notes.md'), 'notes');
  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual(fs.readFileSync(path.join(sb.store, 'teams', 't.json'), 'utf8'), 'team');
  assert.ok(samePath(linkTarget(own), path.join(sb.store, 'teams')));
  assert.strictEqual(fs.readFileSync(path.join(sb.store, 'notes.md'), 'utf8'), 'notes');
  assert.ok(samePath(linkTarget(path.join(acc, 'notes.md')), path.join(sb.store, 'notes.md')));
  assert.strictEqual(sb.run('sync', 'work').status, 0);
}));

test('DOC-10: ids equal to those of the login in ~/.claude are removed', withSandbox((sb) => {
  const acc = healthy(sb);
  sb.login('work', { userID: 'user-main', machineID: 'm', remoteControlMachineId: 'rc-main' });
  const r = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const j = readJson(path.join(acc, '.claude.json'));
  for (const k of ['userID', 'machineID', 'remoteControlMachineId']) assert.strictEqual(j[k], undefined, k);
  assert.strictEqual(readJson(path.join(sb.store, '.claude.json')).userID, 'user-main');
}));

test('DOC-11: every problem with a repair is gone after --fix', withSandbox((sb) => {
  const acc = healthy(sb);
  sb.run('add', 'b');
  sb.login('b');
  fs.unlinkSync(path.join(acc, 'claude-accounts.json'));
  fs.symlinkSync(path.join(sb.store, '.credentials.json.absent'), path.join(acc, 'dangling'), 'file');
  fs.writeFileSync(path.join(sb.store, '.credentials-src'), '{}');
  fs.symlinkSync(path.join(sb.store, '.credentials-src'), path.join(acc, '.credentials.json'), 'file');
  fs.symlinkSync(path.join(sb.store, 'sessions'), path.join(acc, 'sessions'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.unlinkSync(path.join(acc, 'skills'));
  fs.writeFileSync(sb.launcher('work'), '@echo off\nset CLAUDE_CONFIG_DIR=%USERPROFILE%\\.claude-work\n');
  const broken = path.join(sb.acc('b'), '.claude.json');
  fs.writeFileSync(broken, '{ not json');

  const first = sb.run('doctor', 'work', '--fix');
  assert.strictEqual(first.status, 0, first.stdout + first.stderr);
  assert.ok(samePath(readJson(path.join(acc, 'claude-accounts.json')).store, sb.store));
  assert.strictEqual(fs.lstatSync(path.join(acc, '.credentials.json'), { throwIfNoEntry: false }), undefined);
  assert.strictEqual(linkTarget(path.join(acc, 'sessions')), null);
  assert.ok(linkTarget(path.join(acc, 'skills')));
  const b = sb.run('doctor', 'b', '--fix');
  assert.match(b.stdout, /b: fail \.claude\.json: not valid JSON: fixed/);
  sb.login('b');
  const again = sb.run('doctor', 'work', '--fix');
  assert.match(again.stdout, /introduction.*fixed/);
  assert.strictEqual(readJson(path.join(acc, '.claude.json')).knownAccounts[oauth('b').accountUuid].emailAddress, 'b@example.com');
  const last = sb.run('doctor', 'work');
  assert.strictEqual(last.status, 0, last.stdout);
}));

test('DOC-13: a real file whose store copy is an empty stand-in is moved into the store', withSandbox((sb) => {
  const store = path.join(sb.root, 'new-store');
  const acc = sb.acc('work');
  fs.mkdirSync(acc);
  fs.writeFileSync(path.join(acc, 'CLAUDE.md'), '# my memory\n');
  sb.run('add', 'work', '--store', store);
  assert.strictEqual(fs.readFileSync(path.join(store, 'CLAUDE.md'), 'utf8'), '');
  const r = sb.run('doctor', 'work', '--fix');
  assert.match(r.stdout, /CLAUDE\.md.*fixed/);
  assert.strictEqual(fs.readFileSync(path.join(store, 'CLAUDE.md'), 'utf8'), '# my memory\n');
  assert.ok(samePath(linkTarget(path.join(acc, 'CLAUDE.md')), path.join(store, 'CLAUDE.md')));
  assert.deepStrictEqual(backups(acc), []);
}));
