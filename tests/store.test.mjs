import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { withSandbox, readJson, writeJson, linkTarget, samePath, snapshot, markRunning } from './sandbox.mjs';

const record = (sb, name) => readJson(path.join(sb.acc(name), 'claude-accounts.json')).store;

/** Every link of an account folder, as name → absolute target. */
function links(dir) {
  const out = {};
  for (const e of fs.readdirSync(dir)) {
    const t = linkTarget(path.join(dir, e));
    if (t) out[e] = t;
  }
  return out;
}

function assertLinksInto(dir, store) {
  const all = links(dir);
  assert.ok(Object.keys(all).length > 0, `${dir} has links`);
  for (const [name, target] of Object.entries(all)) {
    assert.ok(samePath(target, path.join(store, name)), `${name} -> ${target}`);
  }
}

test('STORE-1: add --store creates the store with every shared-dir and links into it', withSandbox((sb) => {
  const store = path.join(sb.root, 'shared');
  const r = sb.run('add', 'work', '--store', store);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  for (const d of ['projects', 'plugins', 'skills', 'agents', 'commands', 'hooks']) {
    assert.ok(fs.statSync(path.join(store, d)).isDirectory(), d);
  }
  for (const f of ['settings.json', 'CLAUDE.md', 'history.jsonl']) assert.ok(fs.existsSync(path.join(store, f)), f);
  assert.ok(samePath(record(sb, 'work'), store));
  assertLinksInto(sb.acc('work'), store);
}));

test('STORE-2: add without --store records ~/.claude', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'work');
  assert.ok(samePath(record(sb, 'work'), sb.store));
}));

test('STORE-3: a store overlapping an account folder, another store or home is refused', withSandbox((sb) => {
  sb.seedStore();
  sb.run('add', 'home');
  const other = path.join(sb.root, 'other');
  sb.run('add', 'lab', '--store', other);
  const before = [snapshot(sb.root)];
  const places = [
    path.join(sb.acc('home'), 'store'), sb.acc('home'), sb.acc('work'), path.join(sb.acc('work'), 'x'),
    path.join(other, 'inner'), path.join(sb.store, 'inner'), sb.home, sb.root,
  ];
  for (const place of places) {
    const r = sb.run('add', 'work', '--store', place);
    assert.strictEqual(r.status, 1, `${place}: ${r.stdout}${r.stderr}`);
  }
  assert.deepStrictEqual([snapshot(sb.root)], before);
}));

function twoAccounts(sb) {
  sb.seedStore();
  sb.run('add', 'a');
  sb.run('add', 'b');
}

test('STORE-4: move-store moves the shared items and relinks the group', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);

  for (const item of ['projects', 'plugins', 'skills', 'settings.json', 'CLAUDE.md', 'history.jsonl']) {
    assert.ok(fs.existsSync(path.join(dest, item)), `${item} moved`);
    assert.ok(!fs.existsSync(path.join(sb.store, item)), `${item} left the old store`);
  }
  assert.ok(fs.existsSync(path.join(dest, 'projects', 'session.jsonl')));
  for (const n of ['a', 'b']) {
    assert.ok(samePath(record(sb, n), dest), n);
    assertLinksInto(sb.acc(n), dest);
  }
  for (const kept of ['.credentials.json', '.claude.json', 'sessions', 'stats-cache.json']) {
    assert.ok(fs.existsSync(path.join(sb.store, kept)), `${kept} stays`);
  }
}));

test('STORE-5: move-store refuses while a Claude Code of the group runs', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  for (const running of [sb.acc('b'), sb.store]) {
    markRunning(running);
    const before = snapshot(sb.home);
    const r = sb.run('move-store', 'a', dest);
    assert.strictEqual(r.status, 1, running);
    assert.deepStrictEqual(snapshot(sb.home), before);
    assert.ok(!fs.existsSync(dest));
    fs.rmSync(path.join(running, 'sessions', `${process.pid}.json`));
  }
}));

test('STORE-6: move-store refuses a non-empty folder holding nothing of the store', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'busy');
  fs.mkdirSync(dest);
  fs.writeFileSync(path.join(dest, 'other.txt'), 'x');
  const before = fs.readdirSync(sb.store).sort();
  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 1);
  assert.deepStrictEqual(fs.readdirSync(sb.store).sort(), before);
  assert.deepStrictEqual(fs.readdirSync(dest), ['other.txt']);
  for (const place of [path.join(sb.acc('b'), 'x'), path.join(sb.store, 'x'), sb.home]) {
    assert.strictEqual(sb.run('move-store', 'a', place).status, 1, place);
  }
  assert.deepStrictEqual(fs.readdirSync(sb.store).sort(), before);
}));

test('STORE-7: move-store run again after a partial move finishes it', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  // A first run stopped after moving two items: the move marker and those items are there.
  fs.mkdirSync(dest);
  const marker = { from: sb.store, to: dest, copying: null };
  writeJson(path.join(dest, '.claude-accounts-move'), marker);
  writeJson(path.join(sb.store, '.claude-accounts-move'), marker);
  fs.renameSync(path.join(sb.store, 'projects'), path.join(dest, 'projects'));
  fs.renameSync(path.join(sb.store, 'settings.json'), path.join(dest, 'settings.json'));

  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  for (const item of ['projects', 'plugins', 'skills', 'settings.json', 'CLAUDE.md']) {
    assert.ok(fs.existsSync(path.join(dest, item)), item);
  }
  assert.ok(!fs.existsSync(path.join(dest, '.claude-accounts-move')));
  assert.ok(!fs.existsSync(path.join(sb.store, '.claude-accounts-move')));
  for (const n of ['a', 'b']) {
    assert.ok(samePath(record(sb, n), dest));
    assertLinksInto(sb.acc(n), dest);
  }
}));

test('STORE-8: a launcher start between two runs of an unfinished move-store loses nothing', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  fs.mkdirSync(dest);
  const marker = { from: sb.store, to: dest, copying: null };
  writeJson(path.join(dest, '.claude-accounts-move'), marker);
  writeJson(path.join(sb.store, '.claude-accounts-move'), marker);
  fs.renameSync(path.join(sb.store, 'projects'), path.join(dest, 'projects'));

  const s = sb.run('sync', 'a');
  assert.strictEqual(s.status, 3);
  assert.match(s.stderr, /move-store a/);
  assert.ok(!fs.existsSync(path.join(sb.store, 'projects')), 'sync recreates nothing in the old store');

  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual(fs.readFileSync(path.join(dest, 'projects', 'session.jsonl'), 'utf8'), '{"type":"user"}\n');
}));

test('STORE-9: move-store rewrites the plugin paths into the new store', withSandbox((sb) => {
  twoAccounts(sb);
  const old = path.join(sb.store, 'plugins', 'cache', 'p', '1.0');
  const viaAccount = path.join(sb.acc('b'), 'plugins', 'cache', 'q', '2.0');
  writeJson(path.join(sb.store, 'plugins', 'installed_plugins.json'), {
    version: 2, plugins: { p: [{ installPath: old }], q: [{ installPath: viaAccount }] },
  });
  const dest = path.join(sb.root, 'moved');
  assert.strictEqual(sb.run('move-store', 'a', dest).status, 0);
  const j = readJson(path.join(dest, 'plugins', 'installed_plugins.json'));
  assert.ok(samePath(j.plugins.p[0].installPath, path.join(dest, 'plugins', 'cache', 'p', '1.0')));
  assert.ok(samePath(j.plugins.q[0].installPath, path.join(dest, 'plugins', 'cache', 'q', '2.0')));
  assert.strictEqual(j.version, 2);
}));

test('STORE-10: move-store stopped while relinking finishes the remaining accounts', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  assert.strictEqual(sb.run('move-store', 'a', dest).status, 0);
  // Back to the state of a run stopped after relinking a but before b.
  writeJson(path.join(sb.acc('b'), 'claude-accounts.json'), { store: sb.store });
  const marker = { from: sb.store, to: dest, copying: null };
  writeJson(path.join(dest, '.claude-accounts-move'), marker);
  writeJson(path.join(sb.store, '.claude-accounts-move'), marker);
  assert.strictEqual(sb.run('sync', 'b').status, 3, 'b does not recreate the old store');
  assert.strictEqual(sb.run('sync', 'a').status, 3, 'a sees the move is unfinished');

  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(samePath(record(sb, 'b'), dest));
  assertLinksInto(sb.acc('b'), dest);
  assert.ok(!fs.existsSync(path.join(dest, '.claude-accounts-move')));
  assert.ok(!fs.existsSync(path.join(sb.store, '.claude-accounts-move')));
}));

test('STORE-11: a rerun after the original of a whole copy was partly deleted keeps the copy', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  fs.mkdirSync(path.join(dest, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(dest, 'skills', 'a.md'), 'a');
  fs.writeFileSync(path.join(dest, 'skills', 'b.md'), 'b');
  fs.writeFileSync(path.join(sb.store, 'skills', 'b.md'), 'b');
  // The original predates its copy.
  const earlier = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(sb.store, 'skills', 'b.md'), earlier, earlier);
  const marker = { from: sb.store, to: dest, copying: null, deleting: 'skills' };
  writeJson(path.join(dest, '.claude-accounts-move'), marker);
  writeJson(path.join(sb.store, '.claude-accounts-move'), marker);

  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.deepStrictEqual(fs.readdirSync(path.join(dest, 'skills')).sort(), ['a.md', 'b.md']);
  assert.ok(!fs.existsSync(path.join(sb.store, 'skills')));
}));

test('STORE-12: move-store to another place refuses while a move is unfinished, for an account of either store', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  fs.mkdirSync(dest);
  const marker = { from: sb.store, to: dest, copying: null, deleting: null };
  writeJson(path.join(dest, '.claude-accounts-move'), marker);
  writeJson(path.join(sb.store, '.claude-accounts-move'), marker);
  fs.renameSync(path.join(sb.store, 'projects'), path.join(dest, 'projects'));
  const before = snapshot(sb.home);
  const other = path.join(sb.root, 'other');
  const r = sb.run('move-store', 'a', other);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /move-store a .*moved/);
  assert.ok(!fs.existsSync(other));
  assert.deepStrictEqual(snapshot(sb.home), before);

  // An account already relinked records the new store, which holds the marker too.
  writeJson(path.join(sb.acc('a'), 'claude-accounts.json'), { store: dest });
  const before2 = [snapshot(sb.home), snapshot(dest)];
  const r2 = sb.run('move-store', 'a', other);
  assert.strictEqual(r2.status, 1, r2.stdout);
  assert.ok(!fs.existsSync(other));
  assert.deepStrictEqual([snapshot(sb.home), snapshot(dest)], before2);
}));

test('STORE-13: a rerun keeps what was written into the old item since its copy was made, same size included', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  fs.mkdirSync(dest);
  fs.cpSync(path.join(sb.store, 'projects'), path.join(dest, 'projects'), { recursive: true });
  // A plain claude in ~/.claude wrote a new session after the copy.
  fs.writeFileSync(path.join(sb.store, 'projects', 'new.jsonl'), 'new');
  // ... and rewrote another at the same length.
  const same = path.join(sb.store, 'projects', 'session.jsonl');
  fs.writeFileSync(same, '{"type":"USER"}\n');
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(same, later, later);
  const marker = { from: sb.store, to: dest, copying: null, deleting: 'projects' };
  writeJson(path.join(dest, '.claude-accounts-move'), marker);
  writeJson(path.join(sb.store, '.claude-accounts-move'), marker);

  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 1, r.stdout);
  assert.strictEqual(fs.readFileSync(path.join(sb.store, 'projects', 'new.jsonl'), 'utf8'), 'new');
  assert.strictEqual(fs.readFileSync(same, 'utf8'), '{"type":"USER"}\n');
  assert.match(r.stderr, /move it into/);
}));

test('STORE-14: a move stopped while relinking finishes after the old store was deleted', withSandbox((sb) => {
  twoAccounts(sb);
  const dest = path.join(sb.root, 'moved');
  assert.strictEqual(sb.run('move-store', 'a', dest).status, 0);
  writeJson(path.join(sb.acc('b'), 'claude-accounts.json'), { store: sb.store });
  writeJson(path.join(dest, '.claude-accounts-move'), { from: sb.store, to: dest, copying: null, deleting: null });
  fs.rmSync(sb.store, { recursive: true });

  const r = sb.run('move-store', 'a', dest);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(samePath(record(sb, 'b'), dest));
  assertLinksInto(sb.acc('b'), dest);
  assert.ok(!fs.existsSync(path.join(dest, '.claude-accounts-move')));
  assert.strictEqual(sb.run('sync', 'a').status, 0);
}));
