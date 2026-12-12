#!/usr/bin/env node
// claude-account: several Claude Code accounts on one computer over one shared store.
// The behaviour is stated in docs/spec/; the tests in tests/ are named by its criteria.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT);
const IS_WIN = process.platform === 'win32';
const NAME_RE = /^[a-z0-9][a-z0-9_-]*$/;
const RECORD = 'claude-accounts.json';
const STORE_LAYOUT = 'claude-accounts.txt';
const MOVE_MARKER = '.claude-accounts-move';
const LAYOUT_KINDS = ['per-account-dir', 'shared-dir', 'shared-file', 'copied-key'];
const ID_KEYS = ['userID', 'machineID', 'remoteControlMachineId'];

const USAGE = `usage:
  node claude-account.mjs add <name> [--store <path>]
  node claude-account.mjs sync|remove <name>
  node claude-account.mjs move-store <name> <path>
  node claude-account.mjs doctor [<name>] [--fix]`;

/** An error ending the command with the given exit status. */
class Exit extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const usage = (message) => new Exit(2, `${message}\n${USAGE}`);
const fail = (message) => new Exit(1, message);
/** The status of a sync refused while a move-store is unfinished: the launcher stops on it. */
const UNFINISHED_MOVE = 3;

const home = () => os.homedir();
const accountDir = (name) => path.join(home(), `.claude-${name}`);
const defaultStore = () => path.join(home(), '.claude');
const binDir = () =>
  process.env.CLAUDE_ACCOUNTS_BIN || (IS_WIN ? path.join(home(), 'bin') : path.join(home(), '.local', 'bin'));
const launcherPath = (name) => path.join(binDir(), IS_WIN ? `claude-${name}.cmd` : `claude-${name}`);

/** The absolute path with links resolved as far as the path exists, for comparisons. */
function canonical(p) {
  let rest = '';
  let cur = path.resolve(p);
  for (;;) {
    try {
      const real = path.join(fs.realpathSync.native(cur), rest);
      return IS_WIN ? real.toLowerCase() : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return IS_WIN ? path.resolve(p).toLowerCase() : path.resolve(p);
      rest = path.join(path.basename(cur), rest);
      cur = parent;
    }
  }
}
const samePath = (a, b) => canonical(a) === canonical(b);
/** True when `inner` lies inside `outer` or is `outer` itself. */
function isWithin(inner, outer) {
  const rel = path.relative(canonical(outer), canonical(inner));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

const lstat = (p) => fs.lstatSync(p, { throwIfNoEntry: false });
const isLink = (p) => lstat(p)?.isSymbolicLink() ?? false;
const linkTarget = (p) => path.resolve(path.dirname(p), fs.readlinkSync(p));

/** Links `p` to `target`: a junction for a folder on Windows, a symlink otherwise. */
function makeLink(target, p) {
  const dir = fs.statSync(target).isDirectory();
  fs.symlinkSync(target, p, dir ? (IS_WIN ? 'junction' : 'dir') : 'file');
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
function writeJson(p, value) {
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, p);
}
/**
 * Moves a file or folder, copying across volumes: the copy is compared by size before the
 * original is deleted. `onCopy` runs before a copy starts, `onCopied` once the copy is
 * whole and before the original is deleted.
 */
function moveItem(from, to, { onCopy = () => {}, onCopied = () => {}, replace = false } = {}) {
  if (replace) fs.rmSync(to, { force: true });
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    onCopy();
    fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    if (treeSize(from) !== treeSize(to)) throw fail(`copying ${from} to ${to} lost data; the original is kept`);
    onCopied();
    fs.rmSync(from, { recursive: true });
  }
}
function treeSize(p) {
  const st = fs.lstatSync(p);
  if (!st.isDirectory()) return st.size;
  return fs.readdirSync(p).reduce((sum, e) => sum + treeSize(path.join(p, e)), 0);
}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The layout: `layout.txt` beside the script, extended by the store's own file. */
function readLayout(store) {
  const layout = Object.fromEntries(LAYOUT_KINDS.map((k) => [k, new Set()]));
  for (const file of [path.join(SCRIPT_DIR, 'layout.txt'), store && path.join(store, STORE_LAYOUT)]) {
    if (!file || !fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.trim().match(/^(\S+)\s+(.+)$/);
      if (m && layout[m[1]]) layout[m[1]].add(m[2].trim());
    }
  }
  return layout;
}

/** The items of a store that accounts link: folders and files, by name. */
function sharedItems(store, layout) {
  const dirs = [];
  const files = [];
  for (const e of fs.readdirSync(store)) {
    const st = fs.statSync(path.join(store, e), { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) {
      if (!layout['per-account-dir'].has(e)) dirs.push(e);
    } else if (layout['shared-file'].has(e) || e.endsWith('.md')) {
      files.push(e);
    }
  }
  return { dirs, files };
}

/** Creates in the store each shared-dir and shared-file of the layout that is absent. */
function ensureStore(store, layout) {
  for (const d of layout['shared-dir']) fs.mkdirSync(path.join(store, d), { recursive: true });
  for (const f of layout['shared-file']) {
    const p = path.join(store, f);
    if (lstat(p)) continue;
    try {
      fs.writeFileSync(p, f.endsWith('.json') ? '{}' : '', { flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

/** The unfinished move-store this folder takes part in, or null. */
function readMoveMarker(dir) {
  try {
    return readJson(path.join(dir, MOVE_MARKER));
  } catch {
    return null;
  }
}

function readRecord(acc) {
  const { store } = readJson(path.join(acc, RECORD));
  if (typeof store !== 'string' || !path.isAbsolute(store)) throw new Error(`${RECORD} names no absolute store`);
  return store;
}
/** The store an account records, or exit 1 naming doctor. */
function recordOf(name) {
  try {
    return readRecord(accountDir(name));
  } catch (e) {
    throw fail(`${name}: ${e.code === 'ENOENT' ? `${RECORD} is missing` : e.message}; run doctor ${name} --fix`);
  }
}
function writeRecord(acc, store) {
  writeJson(path.join(acc, RECORD), { store: path.resolve(store) });
}

/**
 * The names of every account folder of this computer: a folder `~/.claude-<name>` holding
 * a store record or a link. A copy of a config folder holds neither.
 */
function listAccounts() {
  const out = [];
  for (const e of fs.readdirSync(home(), { withFileTypes: true })) {
    const m = e.name.match(/^\.claude-(.+)$/);
    if (!m || !NAME_RE.test(m[1]) || !e.isDirectory()) continue;
    const dir = path.join(home(), e.name);
    const items = fs.readdirSync(dir);
    if (items.includes(RECORD) || items.some((i) => isLink(path.join(dir, i)))) out.push(m[1]);
  }
  return out.sort();
}

/** The store each account records; an account without a readable record is left out. */
function accountStores() {
  const out = new Map();
  for (const name of listAccounts()) {
    try {
      out.set(name, readRecord(accountDir(name)));
    } catch {
      // doctor reports it
    }
  }
  return out;
}

/** The accounts recording `store`. */
function groupOf(store) {
  return [...accountStores()].filter(([, s]) => samePath(s, store)).map(([n]) => n);
}

/**
 * Refuses a place for a store: an account folder, a folder inside or around one (the home
 * folder among them), and a folder inside or around another store. `current` is
 * the store being moved away from, which the new place may not equal either.
 */
function checkStorePlace(place, { self, current } = {}) {
  const accounts = new Set(listAccounts());
  if (self) accounts.add(self);
  for (const n of accounts) {
    const acc = accountDir(n);
    if (isWithin(place, acc) || isWithin(acc, place)) throw fail(`${place} overlaps the account folder of ${n}`);
  }
  for (const [n, other] of accountStores()) {
    if (current && samePath(other, current)) {
      if (isWithin(place, current) || isWithin(current, place)) throw fail(`${place} overlaps the store ${current}`);
      continue;
    }
    if (samePath(place, other)) continue;
    if (isWithin(place, other) || isWithin(other, place)) throw fail(`${place} overlaps the store ${other} of ${n}`);
  }
}

/** True when `sessions/<pid>.json` of a config folder names a live process. */
function runsIn(dir) {
  const sessions = path.join(dir, 'sessions');
  if (!fs.existsSync(sessions) || isLink(sessions)) return false;
  for (const f of fs.readdirSync(sessions)) {
    if (!/^\d+\.json$/.test(f)) continue;
    try {
      if (pidAlive(readJson(path.join(sessions, f)).pid)) return true;
    } catch {
      // a file being written: the next one decides
    }
  }
  return false;
}
const isRunning = (name) => runsIn(accountDir(name));
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

/** The `.claude.json` files of logins that are not accounts: the store's and the default ones. */
function otherLoginFiles(store) {
  const files = [path.join(store, '.claude.json'), path.join(defaultStore(), '.claude.json'), path.join(home(), '.claude.json')];
  return files.filter((f, i) => files.findIndex((g) => samePath(f, g)) === i);
}

/** The `.claude.json` a new account receives: only the copied keys of an existing config. */
function newClaudeJson(store, layout) {
  const src = otherLoginFiles(store).find((p) => fs.existsSync(p));
  let from = {};
  try {
    from = src ? readJson(src) : {};
  } catch {
    // an unreadable source gives an empty start
  }
  const out = {};
  for (const k of layout['copied-key']) if (k in from) out[k] = from[k];
  return out;
}

const loginKey = (o) => `login:${o.accountUuid}:${o.organizationUuid}`;

/**
 * Sync steps 5 and 6 for one account: it learns the other logged-in accounts of its group,
 * approves moves from them to it, and receives their decisions about this computer. Only
 * its own `.claude.json` changes, and only by added keys. Returns true when the file
 * changed, or would change when `write` is false.
 */
function shareAccountState(name, group, write = true) {
  const file = path.join(accountDir(name), '.claude.json');
  let json;
  try {
    json = readJson(file);
  } catch {
    return false;
  }
  const before = JSON.stringify(json);
  const others = [];
  for (const n of group) {
    if (n === name) continue;
    try {
      others.push(readJson(path.join(accountDir(n), '.claude.json')));
    } catch {
      // absent or invalid: doctor reports it
    }
  }

  const me = json.oauthAccount;
  if (me?.accountUuid) {
    for (const o of others) {
      const oa = o.oauthAccount;
      if (!oa?.accountUuid || oa.accountUuid === me.accountUuid) continue;
      const known = (json.knownAccounts ??= {});
      const entry = (known[oa.accountUuid] ??= { emailAddress: oa.emailAddress, organizations: {} });
      entry.organizations ??= {};
      if (oa.organizationUuid && !(oa.organizationUuid in entry.organizations)) {
        entry.organizations[oa.organizationUuid] = oa.organizationName ?? '';
      }
      (json.approvedAccountMoves ??= {})[`${loginKey(oa)}>${loginKey(me)}`] ??= true;
    }
  }
  applyDecisions(json, mergedDecisions(others));

  const changed = JSON.stringify(json) !== before;
  if (changed && write) writeJson(file, json);
  return changed;
}

/** The decisions of the given configs, united; the first config naming a server wins. */
function mergedDecisions(jsons) {
  const u = { projects: {}, mcpServers: {}, githubRepoPaths: {} };
  for (const j of jsons) {
    for (const [p, proj] of Object.entries(isObject(j.projects) ? j.projects : {})) {
      if (!isObject(proj)) continue;
      const t = (u.projects[p] ??= { flags: new Set(), enabled: new Set(), disabled: new Set(), mcpServers: {} });
      for (const f of ['hasTrustDialogAccepted', 'hasClaudeMdExternalIncludesApproved']) {
        if (proj[f] === true) t.flags.add(f);
      }
      for (const s of Array.isArray(proj.enabledMcpjsonServers) ? proj.enabledMcpjsonServers : []) t.enabled.add(s);
      for (const s of Array.isArray(proj.disabledMcpjsonServers) ? proj.disabledMcpjsonServers : []) t.disabled.add(s);
      for (const [n, v] of Object.entries(isObject(proj.mcpServers) ? proj.mcpServers : {})) t.mcpServers[n] ??= v;
    }
    for (const [n, v] of Object.entries(isObject(j.mcpServers) ? j.mcpServers : {})) u.mcpServers[n] ??= v;
    for (const [repo, paths] of Object.entries(isObject(j.githubRepoPaths) ? j.githubRepoPaths : {})) {
      const set = (u.githubRepoPaths[repo] ??= new Set());
      for (const p of Array.isArray(paths) ? paths : []) set.add(p);
    }
  }
  return u;
}

/** Adds to one config what the union holds and it lacks; replaces and removes nothing. */
function applyDecisions(j, u) {
  for (const [p, t] of Object.entries(u.projects)) {
    const servers = Object.keys(t.mcpServers);
    if (!t.flags.size && !t.enabled.size && !t.disabled.size && !servers.length) continue;
    if (!isObject(j.projects)) j.projects = {};
    if (!isObject(j.projects[p])) j.projects[p] = {};
    const proj = j.projects[p];
    for (const f of t.flags) proj[f] = true;
    const named = new Set([...(proj.enabledMcpjsonServers ?? []), ...(proj.disabledMcpjsonServers ?? [])]);
    for (const [list, from] of [['enabledMcpjsonServers', t.enabled], ['disabledMcpjsonServers', t.disabled]]) {
      for (const s of from) if (!named.has(s)) (proj[list] ??= []).push(s);
    }
    if (servers.length) {
      proj.mcpServers ??= {};
      for (const [n, v] of Object.entries(t.mcpServers)) if (!(n in proj.mcpServers)) proj.mcpServers[n] = v;
    }
  }
  if (Object.keys(u.mcpServers).length) {
    j.mcpServers ??= {};
    for (const [n, v] of Object.entries(u.mcpServers)) if (!(n in j.mcpServers)) j.mcpServers[n] = v;
  }
  if (Object.keys(u.githubRepoPaths).length) {
    j.githubRepoPaths ??= {};
    for (const [repo, set] of Object.entries(u.githubRepoPaths)) {
      const have = (j.githubRepoPaths[repo] ??= []);
      for (const p of set) if (!have.includes(p)) have.push(p);
    }
  }
}

/** `p` re-rooted from `from` to `to` when it lies inside `from`, by spelling; else null. */
function rebase(p, from, to) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return null;
  const norm = (s) => (IS_WIN ? path.normalize(s).toLowerCase() : path.normalize(s));
  const a = norm(p);
  const b = norm(from).replace(/[\\/]+$/, '');
  if (a !== b && !a.startsWith(b + path.sep)) return null;
  return path.join(to, path.normalize(p).slice(b.length));
}

/**
 * Claude Code records absolute paths of the plugins it installs in the JSON files of
 * `plugins`. Rewrites every such path under one of `fromRoots` into the same path under
 * `toRoot`, so a path written through an account folder or into a former store keeps
 * working for the whole group. Returns the names of the files rewritten.
 */
function rebasePluginPaths(pluginsDir, fromRoots, toRoot) {
  if (!fs.existsSync(pluginsDir)) return [];
  const rewritten = [];
  for (const f of fs.readdirSync(pluginsDir)) {
    if (!f.endsWith('.json')) continue;
    const file = path.join(pluginsDir, f);
    let json;
    try {
      json = readJson(file);
    } catch {
      continue;
    }
    let changed = false;
    const walk = (v) => {
      if (typeof v === 'string') {
        for (const from of fromRoots) {
          const r = rebase(v, from, toRoot);
          if (r !== null && r !== v) {
            changed = true;
            return r;
          }
        }
        return v;
      }
      if (Array.isArray(v)) return v.map(walk);
      if (isObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      return v;
    };
    const out = walk(json);
    if (changed) {
      writeJson(file, out);
      rewritten.push(f);
    }
  }
  return rewritten;
}

/**
 * The real items of an account folder that the store lacks and that would be shared there:
 * folders no per-account-dir names, shared-file entries and `*.md` files.
 */
function unsharedItems(acc, store, layout) {
  const out = [];
  for (const e of fs.readdirSync(acc)) {
    const st = lstat(path.join(acc, e));
    if (st.isSymbolicLink() || lstat(path.join(store, e))) continue;
    const shared = st.isDirectory()
      ? !layout['per-account-dir'].has(e)
      : layout['shared-file'].has(e) || e.endsWith('.md');
    if (shared) out.push(e);
  }
  return out;
}

/**
 * Syncs an account folder with its store (spec/sync.md). Prints the links it adds or
 * removes and every conflict; returns the number of conflicts.
 */
function sync(name, print = console.log, { relinking = false } = {}) {
  const acc = accountDir(name);
  if (!fs.existsSync(acc)) throw fail(`${name}: the account folder ${acc} is missing; run add ${name}`);
  const store = recordOf(name);
  if (!fs.existsSync(store)) throw fail(`${name}: the store ${store} is missing; run doctor ${name}`);
  const move = readMoveMarker(store);
  if (move && !relinking) {
    throw new Exit(UNFINISHED_MOVE, `${name}: moving the store to ${move.to} is unfinished; run move-store ${name} ${move.to}`);
  }
  const layout = readLayout(store);
  ensureStore(store, layout);
  let conflicts = 0;
  const conflict = (what) => {
    conflicts++;
    console.error(`${name}: ${what}; run doctor ${name} --fix`);
  };

  for (const e of fs.readdirSync(acc)) {
    const p = path.join(acc, e);
    if (isLink(p) && !fs.existsSync(p)) {
      fs.unlinkSync(p);
      print(`${name}: removed ${e}`);
    }
  }

  for (const d of layout['per-account-dir']) {
    const p = path.join(acc, d);
    if (isLink(p)) {
      fs.unlinkSync(p);
      fs.mkdirSync(p, { recursive: true });
      print(`${name}: ${d} is now per-account`);
    }
  }
  const { dirs, files } = sharedItems(store, layout);
  for (const [item, kind] of [...dirs.map((d) => [d, 'folder']), ...files.map((f) => [f, 'file'])]) {
    const p = path.join(acc, item);
    const target = path.join(store, item);
    if (!lstat(p)) {
      try {
        makeLink(target, p);
        print(`${name}: linked ${item}`);
      } catch (e) {
        // A link another sync created meanwhile is no conflict.
        if (!(e.code === 'EEXIST' && isLink(p) && samePath(linkTarget(p), target))) {
          conflict(`cannot link ${item}: ${e.code ?? e.message}`);
        }
      }
    } else if (!isLink(p)) {
      conflict(`${item} is a real ${kind} where a link belongs`);
    }
  }
  for (const d of unsharedItems(acc, store, layout)) {
    conflict(`${d} is an item of this account only, absent from the store`);
  }

  const group = groupOf(store);
  rebasePluginPaths(path.join(store, 'plugins'), group.map((n) => path.join(accountDir(n), 'plugins')), path.join(store, 'plugins'));
  shareAccountState(name, group);
  return conflicts;
}

function launcherText(name) {
  const acc = accountDir(name);
  if (IS_WIN) {
    return ['@echo off', 'setlocal', `call node "${SCRIPT}" sync ${name}`, `if errorlevel ${UNFINISHED_MOVE} exit /b ${UNFINISHED_MOVE}`,
      `set "CLAUDE_CONFIG_DIR=${acc}"`, 'claude %*', 'exit /b %errorlevel%', ''].join('\r\n');
  }
  const q = (s) => `'${s.replaceAll("'", "'\\''")}'`;
  return ['#!/bin/sh', `node ${q(SCRIPT)} sync ${name}`, `[ $? -eq ${UNFINISHED_MOVE} ] && exit ${UNFINISHED_MOVE}`,
    `CLAUDE_CONFIG_DIR=${q(acc)} exec claude "$@"`, ''].join('\n');
}

/** The state of the launcher file: 'current', 'missing', 'outdated', or 'foreign'. */
function launcherState(name) {
  let text;
  try {
    text = fs.readFileSync(launcherPath(name), 'utf8');
  } catch {
    return 'missing';
  }
  if (text === launcherText(name)) return 'current';
  // A launcher of this account sets CLAUDE_CONFIG_DIR to its folder; anything else is not ours.
  return text.includes('CLAUDE_CONFIG_DIR') && text.includes(`.claude-${name}`) ? 'outdated' : 'foreign';
}

function writeLauncher(name) {
  const p = launcherPath(name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, launcherText(name), { mode: 0o755 });
  if (!IS_WIN) fs.chmodSync(p, 0o755);
  return p;
}
const binOnPath = () =>
  (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).some((d) => samePath(d, binDir()));

function canSymlinkFiles() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-account-'));
  try {
    fs.writeFileSync(path.join(dir, 'f'), '');
    fs.symlinkSync(path.join(dir, 'f'), path.join(dir, 'l'), 'file');
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function add(name, storeArg) {
  const acc = accountDir(name);
  const recorded = fs.existsSync(path.join(acc, RECORD));
  let store = storeArg ? path.resolve(storeArg) : defaultStore();
  if (recorded) {
    const kept = recordOf(name);
    if (!fs.existsSync(kept)) throw fail(`${name}: the store ${kept} is missing; run doctor ${name}`);
    if (storeArg && !samePath(kept, store)) {
      console.log(`note: ${name} keeps its store ${kept}; move it with move-store ${name} <path>`);
    }
    store = kept;
  } else {
    checkStorePlace(store, { self: name });
  }
  if (fs.existsSync(store) && !fs.statSync(store).isDirectory()) throw fail(`${store} is no folder`);
  if (!canSymlinkFiles()) throw fail('file symlinks are not permitted: enable Developer Mode or use an elevated shell');

  if (!fs.existsSync(store)) {
    fs.mkdirSync(store, { recursive: true });
    console.log(`created the store ${store}`);
  }
  if (!fs.existsSync(acc)) {
    fs.mkdirSync(acc);
    console.log(`created ${acc}`);
  }
  if (!recorded) {
    writeRecord(acc, store);
    console.log(`recorded the store ${store}`);
  }

  let conflicts = sync(name);

  const cj = path.join(acc, '.claude.json');
  if (!fs.existsSync(cj)) {
    writeJson(cj, newClaudeJson(store, readLayout(store)));
    console.log(`created ${cj}`);
  }

  const state = launcherState(name);
  if (state === 'foreign') {
    conflicts++;
    console.error(`${launcherPath(name)} exists and is no launcher of ${name}; it is kept`);
  } else if (state !== 'current') {
    console.log(`wrote the launcher ${writeLauncher(name)}`);
  }
  if (!binOnPath()) console.log(`note: ${binDir()} is not on PATH`);

  console.log(`group ${store}: ${groupOf(store).join(' ')}`);
  console.log(`next: claude-${name} /login`);
  return conflicts ? 1 : 0;
}

/**
 * Items of an account folder that hold data of their own and are neither a link nor
 * per-account state: a real item where a link belongs, a folder the store lacks, and
 * the backups of doctor.
 */
function keptItems(name) {
  const acc = accountDir(name);
  const out = [];
  if (fs.existsSync(path.join(acc, '.doctor-backup')) && fs.readdirSync(path.join(acc, '.doctor-backup')).length) {
    out.push('.doctor-backup');
  }
  let store;
  try {
    store = readRecord(acc);
  } catch {
    throw fail(`${name}: ${RECORD} is missing or names no store; run doctor ${name} --fix before removing`);
  }
  if (!fs.existsSync(store)) {
    throw fail(`${name}: the store ${store} is missing; restore it before removing, since the account folder may hold data of its own`);
  }
  const layout = readLayout(store);
  const { dirs, files } = sharedItems(store, layout);
  for (const item of [...dirs, ...files]) {
    const st = lstat(path.join(acc, item));
    if (st && !st.isSymbolicLink()) out.push(item);
  }
  return [...out, ...unsharedItems(acc, store, layout)];
}

function remove(name) {
  const acc = accountDir(name);
  if (!listAccounts().includes(name)) throw fail(`${acc} is no account folder; nothing removed`);
  if (isRunning(name)) throw fail(`a Claude Code runs under ${name}; close it first`);
  const kept = keptItems(name);
  if (kept.length) {
    throw fail(`${name} holds ${kept.join(', ')}, which removing would lose; run doctor ${name} --fix, or move them away`);
  }
  for (const e of fs.readdirSync(acc)) {
    const p = path.join(acc, e);
    if (isLink(p)) fs.unlinkSync(p);
  }
  fs.rmSync(acc, { recursive: true, force: true });
  if (launcherState(name) !== 'foreign') fs.rmSync(launcherPath(name), { force: true });
  console.log(`removed ${name}`);
  return 0;
}

/**
 * Deletes from `from` every file whose counterpart in `to` has the same size and is not
 * older, and every folder emptied so. A copy is as new as the copying; a file changed in
 * the original since is newer. Returns true when `from` is gone.
 */
function removeCopied(from, to) {
  const st = lstat(from);
  if (!st) return true;
  const there = lstat(to);
  if (st.isDirectory() && !st.isSymbolicLink()) {
    if (!there?.isDirectory()) return false;
    let all = true;
    for (const e of fs.readdirSync(from)) all = removeCopied(path.join(from, e), path.join(to, e)) && all;
    if (all) fs.rmdirSync(from);
    return all;
  }
  if (!there || there.size !== st.size || st.mtimeMs > there.mtimeMs) return false;
  fs.unlinkSync(from);
  return true;
}

function moveStore(name, destArg) {
  const acc = accountDir(name);
  if (!listAccounts().includes(name)) throw fail(`${acc} is no account folder`);
  const dest = path.resolve(destArg);
  let store = recordOf(name);
  const pending = readMoveMarker(store);
  if (pending && !samePath(pending.to, dest)) {
    throw fail(`moving ${pending.from} to ${pending.to} is unfinished; run move-store ${name} ${pending.to}`);
  }
  let marker = readMoveMarker(dest);
  if (samePath(dest, store)) {
    // A move stopped while relinking: some accounts already record the new store.
    if (!marker) throw fail(`${dest} is already the store`);
    store = marker.from;
  }
  const group = [...new Set([...groupOf(store), ...(marker ? groupOf(dest) : [])])].sort();

  const running = group.filter(isRunning);
  if (runsIn(store)) running.push(`the config folder ${store}`);
  if (running.length) throw fail(`a Claude Code runs under ${running.join(', ')}; close it first`);
  checkStorePlace(dest, { current: store });
  const destMarker = path.join(dest, MOVE_MARKER);
  const storeMarker = path.join(store, MOVE_MARKER);
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) {
    if (!marker || !samePath(marker.from, store)) throw fail(`${dest} is not empty`);
  }
  if (!canSymlinkFiles()) throw fail('file symlinks are not permitted: enable Developer Mode or use an elevated shell');

  fs.mkdirSync(dest, { recursive: true });
  marker = { from: store, to: dest, copying: marker?.copying ?? null, deleting: marker?.deleting ?? null };
  // An old store deleted after its items left: only the relinking remains.
  const oldGone = !fs.existsSync(store);
  const mark = () => {
    writeJson(destMarker, marker);
    if (!oldGone) writeJson(storeMarker, marker);
  };
  mark();

  const items = [];
  if (!oldGone) {
    const { dirs, files } = sharedItems(store, readLayout(store));
    items.push(...dirs, ...files);
    if (fs.existsSync(path.join(store, STORE_LAYOUT))) items.push(STORE_LAYOUT);
  }
  for (const item of items) {
    const from = path.join(store, item);
    const to = path.join(dest, item);
    if (lstat(to)) {
      if (marker.deleting === item) {
        // The copy across volumes was whole; deleting the original stopped part-way.
        if (!removeCopied(from, to)) {
          throw fail(`what remains in ${from} differs from its copy; move it into ${to}, then run move-store again`);
        }
        marker.deleting = null;
        mark();
        console.log(`moved ${item}`);
        continue;
      } else if (marker.copying === item) {
        // A copy across volumes stopped part-way; the original is whole.
        fs.rmSync(to, { recursive: true });
      } else if (lstat(from).isDirectory() && !fs.readdirSync(from).length) {
        fs.rmdirSync(from);
        continue;
      } else {
        throw fail(`${item} is both in ${store} and in ${dest}; merge them by hand, then run move-store again`);
      }
    }
    moveItem(from, to, {
      onCopy: () => {
        marker.copying = item;
        mark();
      },
      onCopied: () => {
        marker.copying = null;
        marker.deleting = item;
        mark();
      },
    });
    if (marker.deleting === item || marker.copying === item) {
      marker.copying = null;
      marker.deleting = null;
      mark();
    }
    console.log(`moved ${item}`);
  }

  const pluginRoots = [path.join(store, 'plugins'), ...group.map((n) => path.join(accountDir(n), 'plugins'))];
  for (const f of rebasePluginPaths(path.join(dest, 'plugins'), pluginRoots, path.join(dest, 'plugins'))) {
    console.log(`rewrote the plugin paths of ${f}`);
  }
  for (const n of group) {
    writeRecord(accountDir(n), dest);
    sync(n, () => {}, { relinking: true });
    console.log(`relinked ${n}`);
  }
  fs.rmSync(storeMarker, { force: true });
  fs.unlinkSync(destMarker);
  return 0;
}

/** The backup folder of one doctor run, created when the first item is moved into it. */
function backupFolder(acc) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const dir = path.join(acc, '.doctor-backup', stamp);
  return {
    put(item, rel) {
      const to = path.join(dir, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(item, to);
    },
  };
}

/** Moves a real folder's content into the store, clashing files into the backup. */
function mergeIntoStore(real, storeDir, backup, rel) {
  fs.mkdirSync(storeDir, { recursive: true });
  for (const e of fs.readdirSync(real)) {
    const from = path.join(real, e);
    const to = path.join(storeDir, e);
    const st = lstat(from);
    const there = lstat(to);
    if (!there) moveItem(from, to);
    else if (st.isDirectory() && !st.isSymbolicLink() && there.isDirectory()) {
      mergeIntoStore(from, to, backup, path.join(rel, e));
    } else backup.put(from, path.join(rel, e));
  }
  fs.rmdirSync(real);
}

/** True for a store file sync created as a stand-in: empty, or `{}`. */
const isStub = (p) => ['', '{}'].includes(fs.readFileSync(p, 'utf8').trim());
const sameFile = (a, b) => fs.readFileSync(a).equals(fs.readFileSync(b));

/** The `.claude.json` of every other login of this computer, by a label naming it. */
function otherLogins(name, store) {
  const out = [];
  for (const n of listAccounts()) {
    if (n !== name) out.push([n, path.join(accountDir(n), '.claude.json')]);
  }
  for (const f of otherLoginFiles(store)) out.push([f, f]);
  return out.flatMap(([label, f]) => {
    try {
      return [[label, readJson(f)]];
    } catch {
      return [];
    }
  });
}

/** Checks one account; returns its problems, each with a repair or the reason for none. */
function diagnose(name) {
  const problems = [];
  const report = (severity, check, problem, repair = null, reason = 'no repair') =>
    problems.push({ severity, check, problem, repair, reason });
  const acc = accountDir(name);
  if (!fs.existsSync(acc)) {
    report('fail', 'account folder', `${acc} is missing`, null, `run add ${name}`);
    return problems;
  }
  const backup = backupFolder(acc);

  let store;
  try {
    store = readRecord(acc);
  } catch {
    const targets = fs.readdirSync(acc).map((e) => path.join(acc, e)).filter(isLink).map((p) => path.dirname(linkTarget(p)));
    const one = targets.length && targets.every((t) => samePath(t, targets[0])) ? targets[0] : null;
    report('fail', 'store record', `${RECORD} is missing or names no store`,
      one && (() => writeRecord(acc, one)), 'the links lead into no single store');
    if (!one) return problems;
    store = one;
  }

  if (!fs.existsSync(store)) {
    report('fail', 'shared store', `${store} is missing`, null, 'restore it, or run move-store again');
    return problems;
  }
  const move = readMoveMarker(store);
  if (move) {
    report('fail', 'shared store', `moving it to ${move.to} is unfinished`, null, `run move-store ${name} ${move.to}`);
    return problems;
  }
  for (const n of listAccounts()) {
    if (isWithin(store, accountDir(n)) || isWithin(accountDir(n), store)) {
      report('fail', 'shared store', `${store} overlaps the account folder of ${n}`);
    }
  }
  for (const [n, other] of accountStores()) {
    if (!samePath(other, store) && (isWithin(store, other) || isWithin(other, store))) {
      report('fail', 'shared store', `${store} overlaps the store of ${n}`);
    }
  }
  if (fs.existsSync(path.join(store, '.credentials.json'))) {
    report('warn', 'shared store', 'a login .credentials.json is left in the store', null,
      'remove it once no Claude Code started without CLAUDE_CONFIG_DIR runs');
  }
  if (IS_WIN && !canSymlinkFiles()) {
    report('fail', 'platform', 'file symlinks are not permitted', null, 'enable Developer Mode');
  }

  const layout = readLayout(store);
  const { dirs, files } = sharedItems(store, layout);
  const running = isRunning(name);
  const busy = 'a Claude Code of the account runs';
  for (const e of fs.readdirSync(acc)) {
    const p = path.join(acc, e);
    if (!isLink(p) || layout['per-account-dir'].has(e) || e === '.credentials.json') continue;
    if (!fs.existsSync(p)) {
      report('warn', 'link', `${e} leads to ${linkTarget(p)}, which no longer exists`, () => fs.unlinkSync(p));
    } else if (!samePath(linkTarget(p), path.join(store, e))) {
      const right = path.join(store, e);
      report('fail', 'link', `${e} leads to ${linkTarget(p)}, not into the store`, () => {
        fs.unlinkSync(p);
        if (lstat(right)) makeLink(right, p);
      });
    }
  }
  for (const d of layout['per-account-dir']) {
    const p = path.join(acc, d);
    if (isLink(p)) {
      report('warn', 'link', `${d} is a per-account folder present as a link`, () => {
        fs.unlinkSync(p);
        fs.mkdirSync(p, { recursive: true });
      });
    }
  }
  for (const item of [...dirs, ...files]) {
    const p = path.join(acc, item);
    const target = path.join(store, item);
    const st = lstat(p);
    if (!st) {
      report('warn', 'link', `${item} of the store is not linked`, () => makeLink(target, p));
    } else if (st.isSymbolicLink()) {
      continue;
    } else if (st.isDirectory()) {
      report('fail', 'link', `${item} is a real folder where a link belongs`, running ? null : () => {
        mergeIntoStore(p, target, backup, item);
        makeLink(target, p);
      }, busy);
    } else {
      report('fail', 'link', `${item} is a real file where a link belongs`, running ? null : () => {
        if (sameFile(p, target)) fs.unlinkSync(p);
        else if (isStub(target)) moveItem(p, target, { replace: true });
        else backup.put(p, item);
        makeLink(target, p);
      }, busy);
    }
  }
  for (const d of unsharedItems(acc, store, layout)) {
    const p = path.join(acc, d);
    report('fail', 'link', `${d} is an item of this account only, absent from the store`, running ? null : () => {
      moveItem(p, path.join(store, d));
      makeLink(path.join(store, d), p);
    }, busy);
  }

  const cred = path.join(acc, '.credentials.json');
  if (isLink(cred)) report('fail', 'login', '.credentials.json is a link', () => fs.unlinkSync(cred));

  const cj = path.join(acc, '.claude.json');
  let json = null;
  if (!fs.existsSync(cj)) {
    report('fail', '.claude.json', 'missing', () => writeJson(cj, newClaudeJson(store, layout)));
  } else {
    try {
      json = readJson(cj);
    } catch {
      report('fail', '.claude.json', 'not valid JSON', () => {
        backup.put(cj, '.claude.json');
        writeJson(cj, newClaudeJson(store, layout));
      });
    }
  }
  if (json) {
    if (!json.oauthAccount) report('warn', 'login', 'not logged in', null, `run claude-${name} /login`);
    const others = otherLogins(name, store);
    for (const key of ID_KEYS) {
      const clash = json[key] && others.find(([, j]) => j[key] === json[key]);
      if (clash) {
        report('fail', '.claude.json', `${key} equals that of ${clash[0]}`, () => {
          const j = readJson(cj);
          for (const k of ID_KEYS) delete j[k];
          writeJson(cj, j);
        });
        break;
      }
    }
    const same = json.oauthAccount && others.find(([, j]) => j.oauthAccount?.accountUuid === json.oauthAccount.accountUuid);
    if (same) report('warn', '.claude.json', `logged in as the same account as ${same[0]}`, null, 'two folders of one login share its limits');
    if (shareAccountState(name, groupOf(store), false)) {
      report('warn', '.claude.json', 'an introduction or a shared decision is missing', () => shareAccountState(name, groupOf(store)));
    }
  }

  const state = launcherState(name);
  if (state === 'foreign') {
    report('warn', 'launcher', `${launcherPath(name)} is no launcher of ${name}`, null, 'rename or remove that file');
  } else if (state !== 'current') {
    report('warn', 'launcher', `${launcherPath(name)} is ${state}`, () => writeLauncher(name));
  }
  if (!binOnPath()) report('warn', 'launcher', `${binDir()} is not on PATH`, null, 'add it to PATH');
  return problems;
}

function doctor(name, fix) {
  const names = name ? [name] : listAccounts();
  const groups = new Map();
  for (const n of names) {
    let store = '?';
    try {
      store = readRecord(accountDir(n));
    } catch {
      // diagnose reports it
    }
    const key = store === '?' ? '?' : canonical(store);
    if (!groups.has(key)) groups.set(key, { store, members: [] });
    groups.get(key).members.push(n);
  }
  let remaining = 0;
  for (const { store, members } of groups.values()) {
    console.log(`store ${store}: ${members.join(' ')}`);
    for (const n of members) {
      const problems = diagnose(n);
      if (!problems.length) {
        console.log(`${n}: ok`);
        continue;
      }
      for (const p of problems) {
        let line = `${n}: ${p.severity} ${p.check}: ${p.problem}`;
        if (fix) {
          if (p.repair) {
            try {
              p.repair();
              line += ': fixed';
            } catch (e) {
              line += `: not fixed: ${e.message}`;
              remaining++;
            }
          } else {
            line += `: not fixed: ${p.reason}`;
            remaining++;
          }
        } else {
          remaining++;
        }
        console.log(line);
      }
    }
  }
  return remaining ? 1 : 0;
}

function checkName(name) {
  if (name === undefined) throw usage('missing <name>');
  if (!NAME_RE.test(name)) throw usage(`invalid name: ${name}`);
  return name;
}

function main(argv) {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 20) throw new Exit(2, `Node.js 20 or later is required, this is ${process.version}`);
  if (process.platform === 'darwin') throw new Exit(2, 'macOS is not supported: there is no Mac to test the script on');
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case 'add': {
      const i = rest.indexOf('--store');
      let store;
      let positional = rest;
      if (i >= 0) {
        store = rest[i + 1];
        if (store === undefined) throw usage('--store needs a path');
        positional = rest.filter((_, k) => k !== i && k !== i + 1);
      }
      if (positional.length !== 1 || positional[0].startsWith('--')) throw usage('add takes one <name>');
      return add(checkName(positional[0]), store);
    }
    case 'sync':
    case 'remove':
      if (rest.length !== 1) throw usage(`${cmd} takes one <name>`);
      checkName(rest[0]);
      return cmd === 'sync' ? (sync(rest[0]) ? 1 : 0) : remove(rest[0]);
    case 'move-store':
      if (rest.length !== 2) throw usage('move-store takes <name> <path>');
      return moveStore(checkName(rest[0]), rest[1]);
    case 'doctor': {
      const flags = rest.filter((a) => a.startsWith('--'));
      const args = rest.filter((a) => !a.startsWith('--'));
      if (args.length > 1 || flags.some((f) => f !== '--fix')) throw usage('doctor takes [<name>] [--fix]');
      if (args[0] !== undefined) checkName(args[0]);
      return doctor(args[0], flags.includes('--fix'));
    }
    default:
      throw usage(cmd ? `unknown command: ${cmd}` : 'missing command');
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (e instanceof Exit) {
    console.error(e.message);
    process.exitCode = e.status;
  } else {
    console.error(e.message ?? String(e));
    process.exitCode = 1;
  }
}
