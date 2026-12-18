// Lot G2 (Code page): (a) the colouring of a file (languages.ts, syntax.ts): the language of a name, the token classes, and the runs that give
// back the text exactly; (b) the file list of GitHub with the jsDelivr mirror as the fallback (forges.ts): GitHub first, then jsDelivr when
// GitHub fails, bounded in time, and both errors named when both fail. No network: `fetch` is injected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapterFor, ForgeError, jsdelivrEntries, type Fetch } from '../../src/lib/code-browser/forges.ts';
import { codeSourceOf } from '../../src/lib/code-browser/source.ts';
import { languageOf, MAX_HIGHLIGHT_BYTES, MAX_HIGHLIGHT_LINES } from '../../src/lib/code-browser/languages.ts';
import { highlight, tokenClasses } from '../../src/lib/code-browser/syntax.ts';

const SHA = '084c64129b8993181d4078397bf022c7ea886c79';
const GH = codeSourceOf({ kind: 'git', url: 'git+https://github.com/Fabien-Chouteau/hal.git', commit: SHA, subdir: null })!;

/** A fetch that answers from a list of Responses in order and records the URLs it was asked. */
function recorded(answers: (Response | ((url: string, init?: RequestInit) => Promise<Response>))[]): Fetch & { urls: string[] } {
  const urls: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    urls.push(url);
    const a = answers.shift();
    if (!a) throw new Error(`unexpected request ${url}`);
    return typeof a === 'function' ? a(url, init) : a;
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

const LIMITED = () => jsonRes({ message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1797504072' }, 403);
const JSD_FILES = {
  files: [
    { name: 'hal.gpr', type: 'file', size: 310 },
    { name: 'src', type: 'directory', files: [{ name: 'hal.ads', type: 'file', size: 1203 }, { name: 'sub', type: 'directory', files: [{ name: 'x.adb', type: 'file', size: 9 }] }] },
  ],
};

// ---- (a) colouring ----

test('G2a: the language of a file name: Ada and GPR (the Ada grammar), Makefile, the extensions; no language for the others', () => {
  assert.deepEqual(languageOf('src/hal.ads'), { key: 'ada', label: 'Ada' });
  assert.deepEqual(languageOf('hal.adb'), { key: 'ada', label: 'Ada' });
  assert.deepEqual(languageOf('hal.gpr'), { key: 'gpr', label: 'GPR (Ada grammar)' });
  assert.deepEqual(languageOf('config/Makefile'), { key: 'makefile', label: 'Makefile' });
  assert.deepEqual(languageOf('alire.TOML'), { key: 'toml', label: 'TOML' });
  assert.deepEqual(languageOf('docs/README.md'), { key: 'markdown', label: 'Markdown' });
  assert.equal(languageOf('LICENSE'), null);
  assert.equal(languageOf('.gitignore'), null, 'a dot file with no extension is plain text');
  assert.equal(languageOf('logo.png'), null);
});

test('G2a: the classes of a token: its kind (the theme token), the font style bits; a colour that is not a token kind gives no kind', () => {
  assert.deepEqual(tokenClasses('var(--shiki-token-keyword)', 3), ['ct-keyword', 'ct-italic', 'ct-bold']);
  assert.deepEqual(tokenClasses('var(--shiki-token-string-expression)', 4), ['ct-string-expression', 'ct-underline']);
  assert.deepEqual(tokenClasses('#ffffff', 0), []);
  assert.deepEqual(tokenClasses(undefined, undefined), []);
});

test('G2a: an Ada file gives runs that give back the text exactly, with keyword and comment classes; line breaks are runs of their own', async () => {
  const text = 'procedure Hal is\nbegin\n  null; -- done\nend Hal;\n';
  const runs = await highlight(text, 'ada');
  assert.equal(runs.map((r) => r.text).join(''), text);
  assert.ok(runs.some((r) => r.text === 'procedure' && r.classes.includes('ct-keyword')), JSON.stringify(runs));
  assert.ok(runs.some((r) => r.text.includes('-- done') && r.classes.includes('ct-comment')), JSON.stringify(runs));
  assert.ok(runs.filter((r) => r.text === '\n').every((r) => r.classes.length === 0));
});

test('G2a: a GPR file is coloured with the Ada grammar; an unknown key is refused', async () => {
  const runs = await highlight('project Hal is\nend Hal;\n', 'gpr');
  assert.equal(runs.map((r) => r.text).join(''), 'project Hal is\nend Hal;\n');
  // `end` is an Ada keyword; `project` is not one for the Ada grammar (the GPR file is read with it: same comments, strings, keywords)
  assert.ok(runs.some((r) => r.text === 'end' && r.classes.includes('ct-keyword')), JSON.stringify(runs));
  await assert.rejects(highlight('x', 'cobol'), /no grammar for cobol/);
});

test('G2a: the caps: a file above 256 KiB or 5 000 lines is not coloured (the page says so)', () => {
  assert.equal(MAX_HIGHLIGHT_BYTES, 256 * 1024);
  assert.equal(MAX_HIGHLIGHT_LINES, 5000);
});

// ---- (b) the GitHub file list: GitHub first, jsDelivr as the fallback ----

test('G2b: the jsDelivr list is flattened: directories give a dir entry then their content', () => {
  const e = jsdelivrEntries(JSD_FILES.files);
  assert.deepEqual(e, [
    { path: 'hal.gpr', type: 'file', size: 310 },
    { path: 'src', type: 'dir', size: null },
    { path: 'src/hal.ads', type: 'file', size: 1203 },
    { path: 'src/sub', type: 'dir', size: null },
    { path: 'src/sub/x.adb', type: 'file', size: 9 },
  ]);
});

/** Each unreadable answer is a bad-response that names what is wrong (review G2 r1, F2): never a silent gap in the file list. */
test('G2b (F2): an unreadable jsDelivr list is a bad-response, not a partial tree: no name, a name with a slash, an unknown type, a folder without files, a file without size, a value that is not an object, a non-list', () => {
  const bad = (x: unknown) => {
    try { jsdelivrEntries(x); } catch (e) { assert.ok(e instanceof ForgeError, String(e)); assert.equal(e.kind, 'bad-response'); return e.message; }
    assert.fail(`no error for ${JSON.stringify(x)}`);
  };
  assert.match(bad([{ type: 'file', size: 1 }]), /without a usable name under the root of the repository/);
  assert.match(bad([{ name: 'a/b', type: 'file', size: 1 }]), /without a usable name/);
  assert.match(bad([{ name: 'gone', type: 'link' }]), /unknown type link at gone/);
  assert.match(bad([{ name: 'src', type: 'directory' }]), /the folder src without its content/);
  assert.match(bad([{ name: 'src', type: 'directory', files: [{ name: 'x.adb', type: 'file' }] }]), /the file src\/x\.adb without its size/);
  assert.match(bad([42]), /an entry that is not an object under the root/);
  assert.match(bad([null]), /an entry that is not an object/);
  assert.match(bad({ files: [] }), /a file list in an unknown format/);
  assert.match(bad(undefined), /a file list in an unknown format/);
});

test('G2b (F2): an unreadable jsDelivr list through the adapter: the error names it, after GitHub\'s quota is spent (no partial tree)', async () => {
  const g = recorded([LIMITED(), jsonRes({ files: [{ type: 'file', size: 1 }] })]);
  const e = await rejects(adapterFor(GH, g).listTree());
  assert.equal(e.kind, 'rate-limit');
  assert.match(e.message, /Then jsDelivr: jsDelivr sent an entry without a usable name/);
});

test('G2b: GitHub refused by its quota (403): the jsDelivr list is read in its place, in that order, and says where it came from', async () => {
  const f = recorded([LIMITED(), jsonRes(JSD_FILES)]);
  const t = await adapterFor(GH, f).listTree();
  assert.deepEqual(f.urls, [
    `https://api.github.com/repos/Fabien-Chouteau/hal/git/trees/${SHA}?recursive=1`,
    `https://data.jsdelivr.com/v1/packages/gh/Fabien-Chouteau/hal@${SHA}?structure=tree`,
  ]);
  assert.equal(t.via, 'jsdelivr');
  assert.equal(t.truncated, false);
  assert.equal(t.entries.length, 5);
});

test('G2b: both refused: the error is the GitHub one (kind, status, reset time) and it names the jsDelivr one', async () => {
  const f = recorded([LIMITED(), jsonRes({ message: 'forbidden' }, {}, 500)]);
  const e = await rejects(adapterFor(GH, f).listTree());
  assert.equal(e.kind, 'rate-limit');
  assert.equal(e.status, 403);
  assert.equal(e.retryAt!.getTime(), 1797504072 * 1000);
  assert.match(e.message, /GitHub rate limit reached while loading the file list\. Then jsDelivr: jsDelivr answered HTTP 500 for the file list\./);
});

test('G2b: jsDelivr slower than its bound: aborted, the message says so, and the GitHub error stays first', async () => {
  const slow = (_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
  });
  const f = recorded([LIMITED(), slow]);
  const e = await rejects(adapterFor(GH, f, () => Date.now(), { jsdelivrTimeoutMs: 20 }).listTree());
  assert.equal(e.kind, 'rate-limit');
  assert.match(e.message, /Then jsDelivr: jsDelivr did not answer the file list in time\./);
});

test('G2b: GitHub answers: jsDelivr is not asked at all', async () => {
  const f = recorded([jsonRes({ truncated: false, tree: [{ path: 'src/hal.ads', mode: '100644', type: 'blob', size: 1203 }] })]);
  const t = await adapterFor(GH, f).listTree();
  assert.equal(f.urls.length, 1);
  assert.equal(t.via, 'github');
});
