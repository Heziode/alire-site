// Lot F2: the file tree of the Code page from the flat list of a forge (forges.ts), rooted at the crate's `origin.subdir`, and the bounded
// sessionStorage cache of trees and files. Pure (the storage is injected); unit-tested in tests/unit/code-browser.test.mts.
import type { TreeEntry } from './forges';

export interface TreeNode {
  /** Last segment. */
  name: string;
  /** From the crate root (the subdir), '' for the root itself. */
  path: string;
  /** From the repository root: what the forge APIs take. */
  repoPath: string;
  type: 'file' | 'dir' | 'submodule';
  size: number | null;
  /** Directories only, sorted: directories first, then by name. */
  children?: TreeNode[];
}

const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
const order = (a: TreeNode, b: TreeNode) =>
  (a.type === 'dir' ? 0 : 1) - (b.type === 'dir' ? 0 : 1) || cmp(a.name.toLowerCase(), b.name.toLowerCase()) || cmp(a.name, b.name);

/** The tree under `subdir` ('' = the repository root), or null when the subdir is not in the list (moved or misspelt in the manifest). */
export function buildTree(entries: TreeEntry[], subdir: string): { root: TreeNode; files: number } | null {
  const prefix = subdir ? `${subdir}/` : '';
  if (subdir && !entries.some((e) => e.path.startsWith(prefix))) return null;
  const root: TreeNode = { name: '', path: '', repoPath: subdir, type: 'dir', size: null, children: [] };
  const dirs = new Map<string, TreeNode>([['', root]]);
  const dirOf = (path: string): TreeNode => {
    const known = dirs.get(path);
    if (known) return known;
    const i = path.lastIndexOf('/');
    const parent = dirOf(i < 0 ? '' : path.slice(0, i));
    const node: TreeNode = { name: path.slice(i + 1), path, repoPath: prefix + path, type: 'dir', size: null, children: [] };
    parent.children!.push(node);
    dirs.set(path, node);
    return node;
  };
  let files = 0;
  for (const e of entries) {
    if (!e.path.startsWith(prefix)) continue;
    const rel = e.path.slice(prefix.length);
    if (!rel) continue;
    if (e.type === 'dir') { dirOf(rel); continue; }
    const i = rel.lastIndexOf('/');
    dirOf(i < 0 ? '' : rel.slice(0, i)).children!.push({ name: rel.slice(i + 1), path: rel, repoPath: e.path, type: e.type, size: e.size });
    if (e.type === 'file') files++;
  }
  for (const d of dirs.values()) d.children!.sort(order);
  return { root, files };
}

/** The node at `path` (from the crate root; a trailing `/` is ignored), or null. */
export function findNode(root: TreeNode, path: string): TreeNode | null {
  let node: TreeNode | undefined = root;
  for (const p of path.split('/').filter(Boolean)) {
    node = node?.children?.find((c) => c.name === p);
    if (!node) return null;
  }
  return node ?? null;
}

/** `#path=src/a.adb` ⇄ 'src/a.adb'. Segments are percent-encoded, the slashes kept; '' is the root (`#`). */
export const pathHash = (path: string): string => (path ? `#path=${path.split('/').map(encodeURIComponent).join('/')}` : '#');
export function hashPath(hash: string): string {
  const m = /^#path=(.*)$/.exec(hash);
  if (!m) return '';
  try { return m[1].split('/').map(decodeURIComponent).join('/'); } catch { return m[1]; }
}

// ---- cache ----

/** What the cache needs of sessionStorage (injected: tests pass a Map-backed one). */
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export const CACHE_PREFIX = 'alire-code:v1:';
const INDEX = `${CACHE_PREFIX}index`;
/** Bound of the cache in characters of JSON, every entry counted; the oldest entries go first. */
export const CACHE_BUDGET = 2_000_000;

/** A bounded cache in sessionStorage: one key per tree or file, an index of [key, size] in insertion order. A write the storage refuses
 * (quota, private mode) drops the older entries and retries once; when it still fails, `set` returns false and the caller says so (the
 * page keeps working from the network). */
export function makeCache(kv: KV | null, budget = CACHE_BUDGET) {
  const readIndex = (): [string, number][] => {
    try {
      const v = JSON.parse(kv?.getItem(INDEX) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number') : [];
    } catch { return []; }
  };
  return {
    get<T>(key: string): T | null {
      if (!kv) return null;
      try {
        const v = kv.getItem(CACHE_PREFIX + key);
        return v === null ? null : (JSON.parse(v) as T);
      } catch { return null; }
    },
    set(key: string, value: unknown): boolean {
      if (!kv) return false;
      const text = JSON.stringify(value);
      if (text.length > budget) return false;
      const full = CACHE_PREFIX + key;
      let index = readIndex().filter(([k]) => k !== full);
      const evict = (need: number) => {
        let used = index.reduce((s, [, n]) => s + n, 0);
        while (index.length > 0 && used + need > budget) {
          const [k, n] = index.shift()!;
          try { kv.removeItem(k); } catch { /* the storage refuses even a removal: the next write fails and set() says so */ }
          used -= n;
        }
      };
      evict(text.length);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          kv.setItem(full, text);
          index.push([full, text.length]);
          kv.setItem(INDEX, JSON.stringify(index));
          return true;
        } catch {
          evict(budget); // quota: drop every older entry, then retry once
          index = [];
        }
      }
      return false;
    },
  };
}
