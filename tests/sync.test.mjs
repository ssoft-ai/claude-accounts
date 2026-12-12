import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { withSandbox, readJson, writeJson, linkTarget, samePath, oauth } from './sandbox.mjs';

const claudeJson = (sb, name) => readJson(path.join(sb.acc(name), '.claude.json'));
const moveKey = (from, to) =>
  `login:${oauth(from).accountUuid}:${oauth(from).organizationUuid}>login:${oauth(to).accountUuid}:${oauth(to).organizationUuid}`;

test('SYNC-1: a new store folder is linked once and reported once', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  fs.mkdirSync(path.join(sb.store, 'teams'));
  const first = sb.run('sync', 'work');
  assert.strictEqual(first.status, 0, first.stderr);
  assert.ok(samePath(linkTarget(path.join(sb.acc('work'), 'teams')), path.join(sb.store, 'teams')));
  assert.strictEqual(first.stdout.trim().split('\n').length, 1, first.stdout);
  assert.match(first.stdout, /teams/);
  const second = sb.run('sync', 'work');
  assert.strictEqual(second.stdout, '');
}));

test('SYNC-2: a link to a deleted store folder is removed', withSandbox((sb) => {
  sb.seedStore();
  fs.mkdirSync(path.join(sb.store, 'teams'));
  sb.run('add', 'work');
  assert.ok(linkTarget(path.join(sb.acc('work'), 'teams')));
  fs.rmSync(path.join(sb.store, 'teams'), { recursive: true });
  const r = sb.run('sync', 'work');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(fs.lstatSync(path.join(sb.acc('work'), 'teams'), { throwIfNoEntry: false }), undefined);
}));

test('SYNC-3: a real folder where a link belongs is a conflict and stays as it is', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  fs.mkdirSync(path.join(sb.store, 'teams'));
  const real = path.join(sb.acc('work'), 'teams');
  fs.mkdirSync(real);
  fs.writeFileSync(path.join(real, 'mine.txt'), 'mine');
  const r = sb.run('sync', 'work');
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout + r.stderr, /doctor work --fix/);
  assert.strictEqual(linkTarget(real), null);
  assert.strictEqual(fs.readFileSync(path.join(real, 'mine.txt'), 'utf8'), 'mine');
}));

test('SYNC-4: two logged-in accounts know each other and approve moves between them', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'a');
  sb.run('add', 'b');
  sb.login('a', { userID: 'user-a', remoteControlMachineId: 'rc-a', numStartups: 4 });
  sb.login('b', { userID: 'user-b' });
  const before = { a: claudeJson(sb, 'a'), b: claudeJson(sb, 'b') };
  for (const n of ['a', 'b']) {
    const r = sb.run('sync', n);
    assert.strictEqual(r.status, 0, r.stderr);
  }
  const a = claudeJson(sb, 'a');
  const b = claudeJson(sb, 'b');
  assert.deepStrictEqual(a, {
    ...before.a,
    knownAccounts: { [oauth('b').accountUuid]: { emailAddress: 'b@example.com', organizations: { 'org-b': "b's Organization" } } },
    approvedAccountMoves: { [moveKey('b', 'a')]: true },
  });
  assert.deepStrictEqual(b, {
    ...before.b,
    knownAccounts: { [oauth('a').accountUuid]: { emailAddress: 'a@example.com', organizations: { 'org-a': "a's Organization" } } },
    approvedAccountMoves: { [moveKey('a', 'b')]: true },
  });
}));

test('SYNC-11: sync changes only the .claude.json of its own account', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'a');
  sb.run('add', 'b');
  sb.login('a', { projects: { X: { hasTrustDialogAccepted: true } } });
  sb.login('b');
  const file = path.join(sb.acc('a'), '.claude.json');
  const before = fs.readFileSync(file, 'utf8');
  sb.run('sync', 'b');
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
  assert.strictEqual(claudeJson(sb, 'b').projects.X.hasTrustDialogAccepted, true);
}));

test('SYNC-5: a folder trusted under one account is trusted under the other', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'a');
  sb.run('add', 'b');
  sb.login('a', { projects: { 'D:/work/x': { hasTrustDialogAccepted: true, lastCost: 3 } } });
  sb.login('b', { projects: { 'D:/work/y': { hasTrustDialogAccepted: false, lastCost: 5 } } });
  sb.run('sync', 'b');
  const b = claudeJson(sb, 'b');
  assert.strictEqual(b.projects['D:/work/x'].hasTrustDialogAccepted, true);
  assert.strictEqual(b.projects['D:/work/x'].lastCost, undefined, 'only decisions are shared');
  assert.deepStrictEqual(b.projects['D:/work/y'], { hasTrustDialogAccepted: false, lastCost: 5 });
}));

test('SYNC-6: MCP servers of each account reach the other, each unchanged', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'a');
  sb.run('add', 'b');
  const one = { type: 'http', url: 'https://one.example' };
  const two = { type: 'stdio', command: 'two' };
  sb.login('a', {
    mcpServers: { one },
    projects: { P: { mcpServers: { one }, enabledMcpjsonServers: ['x'] } },
    githubRepoPaths: { 'o/r': ['C:/r1'] },
  });
  sb.login('b', {
    mcpServers: { two, one: { type: 'stdio', command: 'b-own' } },
    projects: { P: { mcpServers: { two }, disabledMcpjsonServers: ['y'] } },
    githubRepoPaths: { 'o/r': ['C:/r2'] },
  });
  sb.run('sync', 'a');
  sb.run('sync', 'b');
  const a = claudeJson(sb, 'a');
  const b = claudeJson(sb, 'b');
  assert.deepStrictEqual(a.mcpServers, { one, two });
  assert.deepStrictEqual(b.mcpServers, { two, one: { type: 'stdio', command: 'b-own' } }, 'never replaced');
  assert.deepStrictEqual(a.projects.P.mcpServers, { one, two });
  assert.deepStrictEqual(b.projects.P.mcpServers, { two, one });
  assert.deepStrictEqual(a.projects.P.disabledMcpjsonServers, ['y']);
  assert.deepStrictEqual(b.projects.P.enabledMcpjsonServers, ['x']);
  assert.deepStrictEqual(a.githubRepoPaths['o/r'].sort(), ['C:/r1', 'C:/r2']);
}));

test('SYNC-7: accounts of different stores share nothing', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'a');
  sb.run('add', 'c', '--store', path.join(sb.root, 'other'));
  sb.login('a', { projects: { X: { hasTrustDialogAccepted: true } } });
  sb.login('c');
  sb.run('sync', 'a');
  sb.run('sync', 'c');
  const a = claudeJson(sb, 'a');
  const c = claudeJson(sb, 'c');
  assert.strictEqual(a.knownAccounts?.[oauth('c').accountUuid], undefined);
  assert.strictEqual(c.knownAccounts?.[oauth('a').accountUuid], undefined);
  assert.strictEqual(c.projects?.X, undefined);
}));

test('SYNC-9: a folder of the account only is reported and left as it is', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  const own = path.join(sb.acc('work'), 'teams');
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(own, 't.json'), '{}');
  fs.writeFileSync(path.join(sb.acc('work'), 'notes.md'), 'n');
  const r = sb.run('sync', 'work');
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /teams.*doctor work --fix/);
  assert.match(r.stderr, /notes\.md.*doctor work --fix/);
  assert.strictEqual(linkTarget(own), null);
  assert.ok(fs.existsSync(path.join(own, 't.json')));
}));

test('SYNC-10: a plugin path recorded through an account folder is rewritten into the store', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  const file = path.join(sb.store, 'plugins', 'installed_plugins.json');
  writeJson(file, { plugins: { p: [{ installPath: path.join(sb.acc('work'), 'plugins', 'cache', 'p') }] }, other: 'text' });
  assert.strictEqual(sb.run('sync', 'work').status, 0);
  const j = readJson(file);
  assert.ok(samePath(j.plugins.p[0].installPath, path.join(sb.store, 'plugins', 'cache', 'p')));
  assert.strictEqual(j.other, 'text');
}));
