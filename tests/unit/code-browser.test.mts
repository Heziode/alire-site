// Lot F2-2: the forge adapters of the Code page (src/lib/code-browser/forges.ts) on recorded answers (shapes of the real APIs probed on
// 2026-12-17; no network: `fetch` is injected), the errors (403/429 with their reset, 404, offline), GitLab and Codeberg pagination, the
// file rules (size, binary, text), the tree rooted at a subdir and the bounded sessionStorage cache (src/lib/code-browser/tree.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapterFor, ForgeError, MAX_FILE_BYTES, MAX_TREE_PAGES, retryAtOf, retryText, type Fetch } from '../../src/lib/code-browser/forges.ts';
import { codeSourceOf } from '../../src/lib/code-browser/source.ts';
import { buildTree, findNode, hashPath, makeCache, pathHash, CACHE_PREFIX, type KV } from '../../src/lib/code-browser/tree.ts';

const SHA = '084c64129b8993181d4078397bf022c7ea886c79';
const GH = codeSourceOf({ kind: 'git', url: 'git+https://github.com/Fabien-Chouteau/hal.git', commit: SHA, subdir: null })!;
const GL = codeSourceOf({ kind: 'git', url: 'git+https://gitlab.com/ada23/bindings/adamosquitto.git', commit: SHA, subdir: './mqttlib/' })!;
const CB = codeSourceOf({ kind: 'archive', url: 'https://codeberg.org/Ada_Xerxes/Wren/archive/0.1.0.tar.gz', commit: null, subdir: null })!;

/** A fetch that answers from a list of Responses in order and records the URLs it was asked. */
function recorded(answers: (Response | ((url: string) => Response))[]): Fetch & { urls: string[] } {
  const urls: string[] = [];
  const f = (async (url: string) => {
    urls.push(url);
    const a = answers.shift();
    if (!a) throw new Error(`unexpected request ${url}`);
    return typeof a === 'function' ? a(url) : a;
  }) as Fetch & { urls: string[] };
  f.urls = urls;
  return f;
}
const jsonRes = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const rejects = async (p: Promise<unknown>): Promise<ForgeError> => {
  try { await p; } catch (e) { assert.ok(e instanceof ForgeError, String(e)); return e; }
  assert.fail('expected a ForgeError');
};

test('GitHub tree: one request to the trees API (recursive), blob/tree/commit mapped, sizes kept, truncated read', async () => {
  const f = recorded([jsonRes({ sha: SHA, truncated: false, tree: [
    { path: 'src', mode: '040000', type: 'tree' },
    { path: 'src/hal.ads', mode: '100644', type: 'blob', size: 1203 },
    { path: 'ext/lib', mode: '160000', type: 'commit' },
  ] })]);
  const t = await adapterFor(GH, f).listTree();
  assert.deepEqual(f.urls, [`https://api.github.com/repos/Fabien-Chouteau/hal/git/trees/${SHA}?recursive=1`]);
  assert.deepEqual(t, { truncated: false, via: 'github', entries: [
    { path: 'src', type: 'dir', size: null }, { path: 'src/hal.ads', type: 'file', size: 1203 }, { path: 'ext/lib', type: 'submodule', size: null },
  ] });
  const big = recorded([jsonRes({ truncated: true, tree: [] })]);
  assert.equal((await adapterFor(GH, big).listTree()).truncated, true);
});

test('GitHub 403 with X-RateLimit-Remaining 0: rate-limit, retryAt = X-RateLimit-Reset, "retry after HH:MM" in local time', async () => {
  const reset = 1797504072; // the value GitHub sent on 2026-12-17
  const f = recorded([jsonRes({ message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }, 403)]);
  const e = await rejects(adapterFor(GH, f).listTree());
  assert.equal(e.kind, 'rate-limit');
  assert.equal(e.status, 403);
  assert.equal(e.retryAt!.getTime(), reset * 1000);
  const d = new Date(reset * 1000);
  assert.equal(retryText(e.retryAt), `retry after ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
});

test('429 with Retry-After in seconds or as a date; GitLab 429 without a readable header: retryAt null, "retry in a few minutes"', async () => {
  const now = Date.UTC(2026, 11, 17, 10, 0, 0);
  const e1 = await rejects(adapterFor(GH, recorded([new Response('', { status: 429, headers: { 'retry-after': '120' } })]), () => now).listTree());
  assert.equal(e1.kind, 'rate-limit');
  assert.equal(e1.retryAt!.getTime(), now + 120_000);
  assert.equal(retryAtOf(new Headers({ 'retry-after': 'Thu, 17 Dec 2026 11:30:00 GMT' }), now)!.toISOString(), '2026-12-17T11:30:00.000Z');
  const e2 = await rejects(adapterFor(GL, recorded([new Response('Retry later', { status: 429 })])).listTree());
  assert.equal(e2.kind, 'rate-limit');
  assert.equal(e2.retryAt, null);
  assert.equal(retryText(e2.retryAt), 'retry in a few minutes');
});

test('404 is not-found (commit gone, private or renamed repository); a 403 without quota headers and a 500 are http errors', async () => {
  const e404 = await rejects(adapterFor(GH, recorded([jsonRes({ message: 'Not Found' }, {}, 404)])).listTree());
  assert.deepEqual([e404.kind, e404.status, e404.message], ['not-found', 404, 'GitHub answered 404 for the file list.']);
  const e403 = await rejects(adapterFor(GH, recorded([jsonRes({}, { 'x-ratelimit-remaining': '42' }, 403)])).listTree());
  assert.deepEqual([e403.kind, e403.status], ['http', 403]);
  const e500 = await rejects(adapterFor(CB, recorded([new Response('', { status: 500 })])).readFile('readme.md', 10));
  assert.deepEqual([e500.kind, e500.message], ['http', 'Codeberg answered HTTP 500 for readme.md.']);
});

test('a fetch that fails: offline when navigator.onLine is false, else a network error with the cause', async () => {
  const boom: Fetch = async () => { throw new TypeError('Failed to fetch'); };
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
    const off = await rejects(adapterFor(GH, boom).listTree());
    assert.deepEqual([off.kind, off.message], ['offline', 'You are offline: the file list could not be loaded from GitHub.']);
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
    const net = await rejects(adapterFor(GH, boom).readFile('src/a.adb', 10));
    assert.deepEqual([net.kind, net.message], ['network', 'GitHub could not be reached for src/a.adb (Failed to fetch).']);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved);
  }
});

test('an unreadable or malformed answer is a bad-response, not an empty tree', async () => {
  const e1 = await rejects(adapterFor(GH, recorded([new Response('<html>', { status: 200 })])).listTree());
  assert.equal(e1.kind, 'bad-response');
  const e2 = await rejects(adapterFor(GH, recorded([jsonRes({ message: 'odd' })])).listTree());
  assert.deepEqual([e2.kind, e2.message], ['bad-response', 'GitHub sent a file list in an unknown format.']);
});

test('GitLab tree: pages of 100 followed through X-Next-Page until it is empty; the project path and the ref encoded', async () => {
  const page1 = Array.from({ length: 100 }, (_, i) => ({ path: `mqttlib/f${i}.adb`, type: 'blob' }));
  const f = recorded([jsonRes(page1, { 'x-next-page': '2' }), jsonRes([{ path: 'mqttlib/src', type: 'tree' }, { path: 'README.md', type: 'blob' }], { 'x-next-page': '' })]);
  const t = await adapterFor(GL, f).listTree();
  const api = `https://gitlab.com/api/v4/projects/ada23%2Fbindings%2Fadamosquitto/repository/tree?ref=${SHA}&recursive=true&per_page=100`;
  assert.deepEqual(f.urls, [`${api}&page=1`, `${api}&page=2`]);
  assert.equal(t.entries.length, 102);
  assert.equal(t.truncated, false);
  assert.deepEqual(t.entries[100], { path: 'mqttlib/src', type: 'dir', size: null });
});

test('GitLab tree without a readable X-Next-Page: a short page is the last; a tree longer than MAX_TREE_PAGES pages is truncated', async () => {
  const full = Array.from({ length: 100 }, (_, i) => ({ path: `f${i}`, type: 'blob' }));
  const f = recorded([jsonRes(full), jsonRes([{ path: 'last', type: 'blob' }])]);
  assert.equal((await adapterFor(GL, f).listTree()).entries.length, 101);
  assert.equal(f.urls.length, 2);
  const endless = recorded(Array.from({ length: MAX_TREE_PAGES }, () => () => jsonRes(full, { 'x-next-page': 'more' })));
  const t = await adapterFor(GL, endless).listTree();
  assert.equal(endless.urls.length, MAX_TREE_PAGES);
  assert.equal(t.truncated, true);
});

test('Codeberg tree: pages while `truncated` and fewer than total_count entries; the snapshot ref in the URL', async () => {
  const f = recorded([
    jsonRes({ sha: 'a6', tree: [{ path: '.gitignore', type: 'blob', size: 29 }, { path: 'src', type: 'tree' }], truncated: true, page: 1, total_count: 3 }),
    jsonRes({ sha: 'a6', tree: [{ path: 'src/wren.ads', type: 'blob', size: 900 }], truncated: false, page: 2, total_count: 3 }),
  ]);
  const t = await adapterFor(CB, f).listTree();
  assert.deepEqual(f.urls, [
    'https://codeberg.org/api/v1/repos/Ada_Xerxes/Wren/git/trees/0.1.0?recursive=true&per_page=1000&page=1',
    'https://codeberg.org/api/v1/repos/Ada_Xerxes/Wren/git/trees/0.1.0?recursive=true&per_page=1000&page=2',
  ]);
  assert.deepEqual(t, { truncated: false, entries: [
    { path: '.gitignore', type: 'file', size: 29 }, { path: 'src', type: 'dir', size: null }, { path: 'src/wren.ads', type: 'file', size: 900 },
  ] });
});

test('files: raw URLs per forge; above 1 MiB not fetched (known size) or not read (Content-Length); a NUL byte is binary; UTF-8 text', async () => {
  assert.equal(adapterFor(GH, recorded([])).rawUrl('src/a b.adb'), `https://raw.githubusercontent.com/Fabien-Chouteau/hal/${SHA}/src/a%20b.adb`);
  assert.equal(adapterFor(GL, recorded([])).rawUrl('mqttlib/src/m.ads'), `https://gitlab.com/api/v4/projects/ada23%2Fbindings%2Fadamosquitto/repository/files/mqttlib%2Fsrc%2Fm.ads/raw?ref=${SHA}`);
  assert.equal(adapterFor(CB, recorded([])).rawUrl('src/wren.ads'), 'https://codeberg.org/api/v1/repos/Ada_Xerxes/Wren/raw/src/wren.ads?ref=0.1.0');
  const none = recorded([]);
  assert.deepEqual(await adapterFor(GH, none).readFile('big.bin', MAX_FILE_BYTES + 1), { kind: 'too-large', size: MAX_FILE_BYTES + 1 });
  assert.equal(none.urls.length, 0, 'a file known to be too large is not fetched');
  const declared = recorded([new Response('x', { headers: { 'content-length': String(2 * MAX_FILE_BYTES) } })]);
  assert.deepEqual(await adapterFor(GL, declared).readFile('mqttlib/huge.txt', null), { kind: 'too-large', size: 2 * MAX_FILE_BYTES });
  const bin = recorded([new Response(new Uint8Array([0x89, 0x50, 0x00, 0x47]))]);
  assert.deepEqual(await adapterFor(GH, bin).readFile('logo.png', 4), { kind: 'binary', size: 4 });
  const txt = recorded([new Response('with Ada.Text_IO; -- é\n')]);
  assert.deepEqual(await adapterFor(CB, txt).readFile('src/wren.ads', 23), { kind: 'text', text: 'with Ada.Text_IO; -- é\n', size: 24 });
});

test('buildTree: rooted at the subdir (paths relative to it, repo paths kept), directories first then by name; null when the subdir is absent', () => {
  const entries = [
    { path: 'README.md', type: 'file' as const, size: 10 },
    { path: 'mqttlib/src/b.adb', type: 'file' as const, size: 2 },
    { path: 'mqttlib/Zeta.gpr', type: 'file' as const, size: 3 },
    { path: 'mqttlib/alpha.txt', type: 'file' as const, size: 1 },
    { path: 'mqttlib/src', type: 'dir' as const, size: null },
    { path: 'mqttlib/docs', type: 'dir' as const, size: null },
  ];
  const t = buildTree(entries, 'mqttlib')!;
  assert.equal(t.files, 3);
  assert.deepEqual(t.root.children!.map((c) => c.name), ['docs', 'src', 'alpha.txt', 'Zeta.gpr']);
  const b = findNode(t.root, 'src/b.adb')!;
  assert.deepEqual([b.path, b.repoPath, b.size], ['src/b.adb', 'mqttlib/src/b.adb', 2]);
  assert.equal(findNode(t.root, 'src/')!.type, 'dir');
  assert.equal(findNode(t.root, 'README.md'), null, 'outside the subdir');
  assert.deepEqual(findNode(t.root, 'docs')!.children, []);
  assert.equal(buildTree(entries, 'moved'), null);
  assert.equal(buildTree(entries, '')!.files, 4);
});

test('the hash of a path: segments encoded, slashes kept, round trip; no path = the root', () => {
  assert.equal(pathHash('src/my file#1.adb'), '#path=src/my%20file%231.adb');
  assert.equal(hashPath('#path=src/my%20file%231.adb'), 'src/my file#1.adb');
  assert.equal(hashPath(pathHash('docs/')), 'docs/');
  assert.equal(pathHash(''), '#');
  assert.equal(hashPath('#other'), '');
});

/** A Map-backed storage that refuses writes beyond `limit` characters in total, like a full sessionStorage. */
function store(limit = Infinity): KV & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      const used = [...map].reduce((s, [kk, vv]) => s + (kk === k ? 0 : vv.length), 0);
      if (used + v.length > limit) throw new DOMException('quota', 'QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k) => { map.delete(k); },
  };
}

test('cache: get after set; the oldest entries go when the budget is reached; a value larger than the budget is not stored', () => {
  const kv = store();
  const c = makeCache(kv, 100);
  assert.equal(c.set('a', 'x'.repeat(40)), true);
  assert.equal(c.set('b', 'y'.repeat(40)), true);
  assert.equal(c.get('a'), 'x'.repeat(40));
  assert.equal(c.set('c', 'z'.repeat(40)), true); // 3 × 42 > 100: "a" goes
  assert.equal(c.get('a'), null);
  assert.equal(c.get('b'), 'y'.repeat(40));
  assert.equal(c.set('huge', 'h'.repeat(200)), false);
  assert.equal(kv.map.has(`${CACHE_PREFIX}huge`), false);
});

test('cache: a storage that refuses (quota) is emptied of this cache and retried once; still refused → false; no storage → false', () => {
  const kv = store(150);
  const c = makeCache(kv, 10_000);
  assert.equal(c.set('a', 'x'.repeat(60)), true);
  assert.equal(c.set('b', 'y'.repeat(60)), true, 'quota: "a" is evicted, then the write succeeds');
  assert.equal(c.get('a'), null);
  assert.equal(c.get('b'), 'y'.repeat(60));
  assert.equal(makeCache(store(5), 10_000).set('k', 'v'.repeat(50)), false);
  assert.equal(makeCache(null).set('k', 1), false);
  assert.equal(makeCache(null).get('k'), null);
});
