// A temporary home folder for one test: the script under test sees it as `~`, so no test
// reaches the real `~/.claude`, an account folder or a store.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SCRIPT = fileURLToPath(new URL('../claude-account.mjs', import.meta.url));
export const IS_WIN = process.platform === 'win32';

/** Removes a tree without following links, so a link into a store never empties the store. */
export function removeTree(p) {
  const st = fs.lstatSync(p, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isSymbolicLink()) { fs.unlinkSync(p); return; }
  if (st.isDirectory()) {
    for (const e of fs.readdirSync(p)) removeTree(path.join(p, e));
    fs.rmdirSync(p);
    return;
  }
  fs.unlinkSync(p);
}

export function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
export function writeJson(p, v) { fs.writeFileSync(p, JSON.stringify(v, null, 2)); }

/** The absolute path a link leads to, or null for an item that is not a link. */
export function linkTarget(p) {
  const st = fs.lstatSync(p, { throwIfNoEntry: false });
  if (!st || !st.isSymbolicLink()) return null;
  return path.resolve(path.dirname(p), fs.readlinkSync(p));
}

export function samePath(a, b) {
  const norm = (p) => (IS_WIN ? path.resolve(p).toLowerCase() : path.resolve(p));
  return norm(a) === norm(b);
}

/** The login Claude Code records in `.claude.json` after `/login`. */
export function oauth(n) {
  return {
    accountUuid: `acc-${n}`,
    emailAddress: `${n}@example.com`,
    organizationUuid: `org-${n}`,
    organizationName: `${n}'s Organization`,
  };
}

export function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-accounts-'));
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(home);
  fs.mkdirSync(bin);
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CLAUDE_ACCOUNTS_BIN: bin,
    // The launcher calls `node`: the one running the tests, whatever else is on PATH.
    PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
  };
  delete env.CLAUDE_CONFIG_DIR;

  const sb = {
    root,
    home,
    bin,
    env,
    store: path.join(home, '.claude'),
    acc: (name) => path.join(home, `.claude-${name}`),
    launcher: (name) => path.join(bin, IS_WIN ? `claude-${name}.cmd` : `claude-${name}`),
    run: (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: 'utf8' }),
    /** A store as a Claude Code in use leaves it: shared folders and files, and a login. */
    seedStore(store = sb.store) {
      for (const d of ['projects', 'plugins', 'skills', 'sessions', 'cache']) {
        fs.mkdirSync(path.join(store, d), { recursive: true });
      }
      fs.writeFileSync(path.join(store, 'projects', 'session.jsonl'), '{"type":"user"}\n');
      writeJson(path.join(store, 'settings.json'), { theme: 'dark' });
      fs.writeFileSync(path.join(store, 'CLAUDE.md'), '# Rules\n');
      fs.writeFileSync(path.join(store, 'history.jsonl'), '');
      fs.writeFileSync(path.join(store, 'stats-cache.json'), '{}');
      writeJson(path.join(store, '.credentials.json'), { token: 'main' });
      writeJson(path.join(store, '.claude.json'), {
        hasCompletedOnboarding: true,
        autoUpdates: false,
        oauthAccount: oauth('main'),
        userID: 'user-main',
        remoteControlMachineId: 'rc-main',
      });
      return store;
    },
    /** Marks an account as logged in, as `/login` does. */
    login(name, extra = {}) {
      const file = path.join(sb.acc(name), '.claude.json');
      writeJson(file, { ...readJson(file), oauthAccount: oauth(name), ...extra });
    },
    cleanup: () => removeTree(root),
  };
  return sb;
}

/** Runs `body` with a fresh sandbox and removes it afterwards. */
export function withSandbox(body) {
  return () => {
    const sb = sandbox();
    try {
      return body(sb);
    } finally {
      sb.cleanup();
    }
  };
}

/** Files and contents of a tree, links listed as their targets and not followed. */
export function snapshot(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d).sort()) {
      const p = path.join(d, e);
      const r = path.join(rel, e);
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink()) out.push([r, '->', linkTarget(p)]);
      else if (st.isDirectory()) { out.push([r, 'dir']); walk(p, r); }
      else out.push([r, fs.readFileSync(p, 'utf8')]);
    }
  };
  walk(dir, '');
  return out;
}

/** Marks a config folder as one a live Claude Code runs in: the test runner's own pid. */
export function markRunning(dir) {
  fs.mkdirSync(path.join(dir, 'sessions'), { recursive: true });
  writeJson(path.join(dir, 'sessions', `${process.pid}.json`), { pid: process.pid });
}
