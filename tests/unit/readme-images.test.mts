// Relative README images (D-J23): which references are fetched at all, which bytes are accepted, what each failure ends in, the cache,
// the bounds, the kill switches, and the <img> that comes out. Synthetic crates and routes only (D-J14): nothing here depends on the
// live index, on a live crate or on a live README.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCrates } from '../../scripts/lib/model.mts';
import { ReadmeCache, fixtureRawFetcher, type FixtureReadmeRoute, type RawFetcher } from '../../scripts/lib/readme.mts';
import { buildReadmes, readmeCandidates, type ReadmeConfig, type ReadmeResult } from '../../scripts/lib/readme-build.mts';
import { RenderPool } from '../../scripts/lib/readme-render.mts';
import {
  IMAGE_MAX_BYTES, IMAGE_STATUSES, MAX_IMAGES_PER_README, buildImageUrl, extensionVerdict, imagePathOf, sniffImage,
} from '../../scripts/lib/readme-images.mts';
import { renderReadmeMarkdownFull } from '../../src/lib/markdown.ts';
import { rewriteHtml } from '../../src/integrations/relative-urls.mjs';
import {
  GIF_1X1, IMAGES_HOSTILE_STATUS, JPEG_1X1, MANY_COUNT, PNG_1X1, PNG_BOMB, POLYGLOT_CHUNK, POLYGLOT_TRAILING, SVG_SCRIPT, WEBP_1X1,
} from '../fixtures/readme/docs.mts';

const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const COMMIT = 'ab'.repeat(20);
const BASE = `https://github.com/o/r/blob/${COMMIT}/`;
const ON: ReadmeConfig = { render: true, linkOnly: [] };
const tmp = () => mkdtempSync(join(tmpdir(), 'readme-img-'));

// ---------------------------------------------------------------------------------------------------------------------
// sniffing: magic bytes + structure
// ---------------------------------------------------------------------------------------------------------------------
test('I2 sniff: the four formats are recognised from their bytes, with their size', () => {
  assert.deepEqual(sniffImage(PNG_1X1), { type: 'png', ext: 'png', width: 1, height: 1 });
  assert.deepEqual(sniffImage(GIF_1X1), { type: 'gif', ext: 'gif', width: 1, height: 1 });
  assert.deepEqual(sniffImage(WEBP_1X1), { type: 'webp', ext: 'webp', width: 1, height: 1 });
  assert.deepEqual(sniffImage(JPEG_1X1), { type: 'jpeg', ext: 'jpg', width: 1, height: 1 });
});

test('I2/I5 sniff: SVG, a PNG header in front of HTML, a script in a chunk, a bitmap bomb, truncation and prose are all refused with a reason', () => {
  const reason = (b: Uint8Array) => ('reason' in sniffImage(b) ? (sniffImage(b) as { reason: string }).reason : null);
  assert.match(reason(SVG_SCRIPT)!, /magic bytes/);
  assert.match(reason(POLYGLOT_TRAILING)!, /IEND/);
  assert.equal(reason(POLYGLOT_CHUNK), 'markup inside the image');
  assert.match(reason(PNG_BOMB)!, /60000x60000 pixels/);
  assert.match(reason(PNG_1X1.subarray(0, 40))!, /IEND|too short/);
  assert.match(reason(GIF_1X1.subarray(0, GIF_1X1.length - 1))!, /trailer/);
  assert.match(reason(JPEG_1X1.subarray(0, JPEG_1X1.length - 2))!, /EOI/);
  assert.match(reason(Buffer.concat([WEBP_1X1, Buffer.from([0, 0])]))!, /RIFF size/);
  assert.match(reason(Buffer.from('just some text, not an image at all'))!, /magic bytes/);
  assert.match(reason(new Uint8Array())!, /magic bytes/);
  // the NAME is never consulted: these are the same bytes whatever they are called
  assert.deepEqual(sniffImage(PNG_1X1), sniffImage(Buffer.from(PNG_1X1)));
});

test('I2 extension gate: png/jpg/jpeg/gif/webp only; SVG is never inlined', () => {
  for (const p of ['a.png', 'a/B.PNG', 'x.jpg', 'x.jpeg', 'x.gif', 'x.webp']) assert.equal(extensionVerdict(p), null, p);
  assert.equal(extensionVerdict('v.svg'), 'SVG is never inlined');
  assert.equal(extensionVerdict('v.SVGZ'), 'SVG is never inlined');
  assert.match(extensionVerdict('a.avif')!, /not png/);
  assert.match(extensionVerdict('noext')!, /\(none\)/);
});

// ---------------------------------------------------------------------------------------------------------------------
// I1 the path
// ---------------------------------------------------------------------------------------------------------------------
test('I1 imagePathOf: a pinned URL gives its repository path; query, fragment, dot and encoded tricks are refused', () => {
  assert.deepEqual(imagePathOf(`${BASE}docs/a%20b.png`, BASE), { ok: true, path: 'docs/a b.png' });
  assert.deepEqual(imagePathOf(`${BASE}x.png`, BASE), { ok: true, path: 'x.png' });
  const bad = (u: string) => { const r = imagePathOf(u, BASE); assert.equal(r.ok, false, u); return (r as { reason: string }).reason; };
  assert.equal(bad(`${BASE}a.png?raw=true`), 'query string or fragment');
  assert.equal(bad(`${BASE}a.png#x`), 'query string or fragment');
  assert.equal(bad(`${BASE}a%2F..%2Fb.png`), 'separator or control character in a segment');
  assert.equal(bad(`${BASE}a%5Cb.png`), 'separator or control character in a segment');
  assert.equal(bad(`${BASE}a%00.png`), 'separator or control character in a segment');
  assert.equal(bad(`${BASE}a%.png`), 'malformed percent-encoding');
  assert.equal(bad(`${BASE}a//b.png`), 'empty or dot segment');
  assert.equal(bad(`${BASE}`), 'empty or dot segment');
  assert.equal(bad('https://github.com/o/r/blob/other/x.png'), 'outside the pinned commit');
  assert.equal(bad(`https://evil.example/${COMMIT}/x.png`), 'outside the pinned commit');
});

test('I1 the markdown pipeline never lets a reference leave the repository: escapes, rooted-to-host, scheme-relative and data URLs are not references', () => {
  const md = '![a](../../x.png) ![b](a/../../../x.png) ![c](//t.example/x.png) ![d](data:image/png;base64,AAAA) ![e](https://t.example/x.png) ![f](%2e%2e/%2e%2e/x.png) ![g](img/ok.png)';
  const r = renderReadmeMarkdownFull(md, BASE);
  // the encoded escape is reported AS WRITTEN (so the data step refuses it: bad_path), never as the URL a parser would make of it
  assert.deepEqual(r.refs, [`${BASE}%2e%2e/%2e%2e/x.png`, `${BASE}img/ok.png`]);
  assert.equal(imagePathOf(r.refs[0]!, BASE).ok, false);
  assert.ok(!r.html.includes('<img'), 'without a self-hosted copy nothing is an <img>');
});

test('I1 buildImageUrl: github and gitlab from parsed components, every segment re-encoded, an invalid commit is null', () => {
  const gh = { host: 'github.com', owner: 'o', repo: 'r' };
  const gl = { host: 'gitlab.com', owner: 'o', repo: 'r' };
  assert.equal(buildImageUrl(gh, COMMIT, 'docs/a b.png'), `https://raw.githubusercontent.com/o/r/${COMMIT}/docs/a%20b.png`);
  assert.equal(buildImageUrl(gl, COMMIT, 'x#y?.png'), `https://gitlab.com/o/r/-/raw/${COMMIT}/x%23y%3F.png`);
  assert.equal(buildImageUrl(gh, 'main', 'a.png'), null);
});

// ---------------------------------------------------------------------------------------------------------------------
// I4 the <img>
// ---------------------------------------------------------------------------------------------------------------------
const asset = (n: string) => ({ src: `/readme-assets/${n}.png`, width: 3, height: 2 });
test('I4 <img>: alt from the markdown, empty alt stays alt="" (decorative), lazy + async, width/height, no srcset, title kept, own origin', () => {
  const imgs = { [`${BASE}a.png`]: asset('aa'), [`${BASE}b.png`]: asset('bb') };
  const r = renderReadmeMarkdownFull('![A picture](a.png "the title") ![](b.png)', BASE, imgs);
  assert.equal(
    r.html,
    '<p><img src="/readme-assets/aa.png" alt="A picture" loading="lazy" decoding="async" data-readme-asset="" width="3" height="2" title="the title"> '
    + '<img src="/readme-assets/bb.png" alt="" loading="lazy" decoding="async" data-readme-asset="" width="3" height="2"></p>',
  );
  assert.ok(!/srcset/.test(r.html));
});

test('I4 <img>: no size known -> no width/height; an image without a copy keeps the link; an empty-alt image inside a link is named "image"', () => {
  const imgs = { [`${BASE}a.png`]: { src: '/readme-assets/aa.png', width: null, height: null }, [`${BASE}c.png`]: asset('cc') };
  const r = renderReadmeMarkdownFull('![x](a.png) ![nocopy](n.png) [![named](c.png)](guide.md) [![](c.png)](guide.md)', BASE, imgs);
  assert.ok(r.html.includes('<img src="/readme-assets/aa.png" alt="x" loading="lazy" decoding="async" data-readme-asset="">'));
  assert.ok(r.html.includes(`<a href="${BASE}n.png" rel="nofollow ugc noopener noreferrer">nocopy</a>`));
  assert.ok(r.html.includes(`<a href="${BASE}guide.md" rel="nofollow ugc noopener noreferrer"><img src="/readme-assets/cc.png" alt="named"`));
  assert.ok(r.html.includes(`<a href="${BASE}guide.md" rel="nofollow ugc noopener noreferrer"><img src="/readme-assets/cc.png" alt="image"`), 'a link whose only content would be an unnamed image gets a name');
  assert.deepEqual(r.refs, [`${BASE}a.png`, `${BASE}n.png`, `${BASE}c.png`]);
});

test('I4/I5 an author cannot forge a self-hosted image: HTML is text, /readme-assets/ in markdown is a pinned repo path, and the dist rewriter only touches ours', () => {
  const r = renderReadmeMarkdownFull('<img data-readme-asset src="/readme-assets/x.png"> ![forged](/readme-assets/x.png)', BASE, {});
  assert.ok(!r.html.includes('<img'));
  assert.ok(r.html.includes('&#x3C;img data-readme-asset'));
  const page = '<div data-user-content><p><img data-readme-asset src="/readme-assets/aa.png" alt="x"><img src="/readme-assets/bb.png"><a href="/readme-assets/cc.png">c</a></p></div><img src="/readme-assets/dd.png">';
  assert.equal(
    rewriteHtml(page, 'crates/x/1.0.0.html'),
    '<div data-user-content><p><img data-readme-asset src="../../readme-assets/aa.png" alt="x"><img src="/readme-assets/bb.png"><a href="/readme-assets/cc.png">c</a></p></div><img src="../../readme-assets/dd.png">',
  );
  assert.equal(rewriteHtml('<div data-user-content><img data-readme-asset src="//evil.example/a.png"></div>', 'a.html'), '<div data-user-content><img data-readme-asset src="//evil.example/a.png"></div>');
});

// ---------------------------------------------------------------------------------------------------------------------
// the data step, driven by the synthetic fixture crates (the same ones the e2e site is built from)
// ---------------------------------------------------------------------------------------------------------------------
async function fixtureRig() {
  const { readmeManifests, readmeFixture, readmeCrateName } = await import('../fixtures/external/routes.mts');
  const crates = buildCrates(readmeManifests());
  const fx = readmeFixture(readmeCandidates(crates));
  const calls: string[] = [];
  const inner = fixtureRawFetcher(fx.routes);
  const rawFetch: RawFetcher = async (u, cap) => { calls.push(u); return inner(u, cap); };
  const nameOf = (label: string) => readmeCrateName(label);
  return { crates, fx, calls, rawFetch, nameOf };
}
const run = async (o: Partial<Parameters<typeof buildReadmes>[0]> & Pick<Parameters<typeof buildReadmes>[0], 'crates' | 'rawFetch'>, pool: RenderPool): Promise<ReadmeResult> =>
  buildReadmes({ config: ON, cache: null, maxFetch: 1000, delayMs: 0, sleep: async () => {}, pool, ...o });
const imgTags = (html: string) => html.match(/<img[^>]*>/g) ?? [];

test('I1-I4 benign images scenario: four formats, decorative, linked images inlined; absolute and SVG stay links; exact statuses; one request per file', async () => {
  const { crates, calls, rawFetch, nameOf } = await fixtureRig();
  const pool = new RenderPool();
  try {
    const r = await run({ crates, rawFetch }, pool);
    const name = nameOf('images');
    assert.equal(r.status[name]!.status, 'rendered');
    assert.deepEqual(r.status[name]!.images, {
      'img/pic.png': 'inlined', 'img/pic.jpg': 'inlined', 'img/pic.gif': 'inlined', 'img/pic.webp': 'inlined', 'img/decor.png': 'inlined',
      'img/linked.png': 'inlined', 'img/unnamed.png': 'inlined', 'img/vector.svg': 'bad_type',
    });
    const html = Object.values(r.pages.get(name)!)[0]!.html;
    const tags = imgTags(html);
    assert.equal(tags.length, 7);
    for (const t of tags) assert.match(t, /^<img src="\/readme-assets\/(png|jpg|gif|webp)\/[0-9a-f]{64}\.\1" alt="[^"]*" loading="lazy" decoding="async" data-readme-asset="" width="1" height="1"( title="[^"]*")?>$/);
    assert.ok(html.includes('alt="" loading="lazy"'), 'the decorative image keeps alt=""');
    assert.ok(html.includes('>Vector picture</a>') && html.includes('>Absolute picture</a>'), 'SVG and the absolute image stay links');
    assert.ok(!/<img[^>]*(https?:)?\/\/(?!\/)/.test(html), 'no <img> of another origin');
    // content addressed: the files are the validated bytes, named by their hash
    assert.ok(r.assets.has(`png/${sha256(PNG_1X1)}.png`) && r.assets.has(`jpg/${sha256(JPEG_1X1)}.jpg`) && r.assets.has(`gif/${sha256(GIF_1X1)}.gif`) && r.assets.has(`webp/${sha256(WEBP_1X1)}.webp`));
    // one directory per format: <ext>/<sha256>.<ext>
    for (const [f, b] of r.assets) { const ext = f.slice(f.lastIndexOf('.') + 1); assert.equal(f, `${ext}/${sha256(b)}.${ext}`); }
    // the SVG (script inside) is never requested: the extension decides before any request
    assert.ok(!calls.some((u) => u.endsWith('/img/vector.svg')));
    assert.equal(calls.filter((u) => u.endsWith('/img/pic.png')).length, 1);
  } finally { await pool.close(); }
});

test('I2/I5 hostile images scenario: every reference ends in EXACTLY its status; nothing hostile is inlined, nothing leaves the origin, no cross-host request', async () => {
  const { crates, calls, rawFetch, nameOf } = await fixtureRig();
  const pool = new RenderPool();
  try {
    const r = await run({ crates, rawFetch }, pool);
    const name = nameOf('images_hostile');
    assert.equal(r.status[name]!.status, 'rendered');
    assert.deepEqual(r.status[name]!.images, IMAGES_HOSTILE_STATUS);
    const html = Object.values(r.pages.get(name)!)[0]!.html;
    assert.deepEqual(imgTags(html), []);
    assert.ok(!html.includes('/readme-assets/'));
    // the escapes / scheme-relative / data references were never references: no request for them, no status
    assert.ok(!calls.some((u) => /outside\.png|tracker\.example|evil\.example\/(?!img\/redirect)/.test(u)));
    assert.ok(!calls.includes('https://evil.example/img/redirect.png'), 'the cross-host redirect is not followed');
    assert.ok(!calls.some((u) => u.endsWith('/img/evil.svg') || u.includes('query.png')), 'SVG and query references are decided before any request');
    // R2/N2: an encoded dot segment is refused as written; the valid picture it would normalize to is never requested
    assert.ok(!calls.some((u) => u.includes('target.png')), 'encoded dot segments are refused before any request');
    // the hostile bytes are not published either
    for (const [f, b] of r.assets) assert.ok(!['polyglot', 'script', '<svg'].some((s) => Buffer.from(b).includes(s)), f);
  } finally { await pool.close(); }
});

test('I2 per-README cap: MAX_IMAGES_PER_README are fetched and inlined, the rest are too_many links and are never requested', async () => {
  const { crates, calls, rawFetch, nameOf } = await fixtureRig();
  const pool = new RenderPool();
  try {
    const r = await run({ crates, rawFetch }, pool);
    const imgs = r.status[nameOf('images_many')]!.images!;
    const values = Object.values(imgs);
    assert.equal(values.length, MANY_COUNT);
    assert.equal(values.filter((s) => s === 'inlined').length, MAX_IMAGES_PER_README);
    assert.equal(values.filter((s) => s === 'too_many').length, MANY_COUNT - MAX_IMAGES_PER_README);
    assert.deepEqual(Object.keys(imgs).filter((k) => imgs[k] === 'too_many'), Object.keys(imgs).slice(MAX_IMAGES_PER_README), 'the first ones win, in document order');
    assert.equal(calls.filter((u) => /\/p\d\d\.png$/.test(u)).length, MAX_IMAGES_PER_README);
    const html = Object.values(r.pages.get(nameOf('images_many'))!)[0]!.html;
    assert.equal(imgTags(html).length, MAX_IMAGES_PER_README);
    assert.equal((html.match(/<a href=/g) ?? []).length, MANY_COUNT - MAX_IMAGES_PER_README);
  } finally { await pool.close(); }
});

test('I2 global counts add up: every status of the closed list is a key, the sum is the number of (rendered README, image) pairs', async () => {
  const { crates, rawFetch } = await fixtureRig();
  const pool = new RenderPool();
  try {
    const r = await run({ crates, rawFetch }, pool);
    assert.deepEqual(Object.keys(r.images), [...IMAGE_STATUSES]);
    const pairs = Object.values(r.status).reduce((n, s) => n + Object.keys(s.images ?? {}).length, 0);
    assert.equal(Object.values(r.images).reduce((a, b) => a + b, 0), pairs);
    assert.equal(r.images.pending, 0);
  } finally { await pool.close(); }
});

test('I2 the cap handed to the fetcher is the image one (1 MiB, above the README one), so the streaming cut-off is the fetcher\'s', async () => {
  const { crates, fx, rawFetch, nameOf } = await fixtureRig();
  assert.ok(IMAGE_MAX_BYTES > 512 * 1024);
  const seen: (number | undefined)[] = [];
  const spy: RawFetcher = async (u, cap) => { seen.push(cap); return rawFetch(u, cap); };
  const pool = new RenderPool();
  try {
    await run({ crates, rawFetch: spy }, pool);
    assert.ok(seen.includes(IMAGE_MAX_BYTES), 'images are fetched with the image cap');
    assert.ok(seen.includes(512 * 1024), 'READMEs keep theirs');
    assert.equal(fx.scenarios[nameOf('images_hostile')], 'images_hostile');
  } finally { await pool.close(); }
});

// ---------------------------------------------------------------------------------------------------------------------
// I3 the cache, the bounds, the kill switches
// ---------------------------------------------------------------------------------------------------------------------
const imgDirs = (dir: string, crate: string, commit: string): string[] => {
  const d = join(dir, 'readme', crate, commit, 'img');
  return existsSync(d) ? readdirSync(d).sort() : [];
};

test('I3 cache: raw bytes + sha256 + status per image next to the README; a second build makes no request and renders the same bytes; negatives are not refetched', async () => {
  const { crates, calls, rawFetch, nameOf } = await fixtureRig();
  const dir = tmp();
  const pool = new RenderPool();
  try {
    const cache = new ReadmeCache(dir);
    const first = await run({ crates, rawFetch, cache }, pool);
    const after1 = calls.length;
    assert.ok(after1 > 0);
    const name = nameOf('images_hostile');
    const commit = first.status[name]!.commit!;
    const dirs = imgDirs(dir, name, commit);
    // one entry per image that was decided by a request or by the bytes; SVG / query / escapes are decided without an entry
    assert.ok(dirs.length >= 1);
    const metas = dirs.map((d) => JSON.parse(readFileSync(join(dir, 'readme', name, commit, 'img', d, 'meta.json'), 'utf8')) as { status: string; path: string; sha256: string | null; bytes: number });
    const byPath = Object.fromEntries(metas.map((m) => [m.path, m.status]));
    assert.equal(byPath['img/missing.png'], 'not_found');
    assert.equal(byPath['img/huge.png'], 'too_large');
    assert.equal(byPath['img/broken.png'], 'fetch_failed');
    assert.equal(byPath['img/polyglot-chunk.png'], 'bad_type');
    assert.equal(byPath['img/redirect.png'], 'fetch_failed');
    // bytes are kept only for a validated image
    const goodName = nameOf('images');
    const goodCommit = first.status[goodName]!.commit!;
    for (const d of imgDirs(dir, goodName, goodCommit)) {
      const m = JSON.parse(readFileSync(join(dir, 'readme', goodName, goodCommit, 'img', d, 'meta.json'), 'utf8')) as { status: string; sha256: string };
      assert.equal(m.status, 'ok');
      assert.equal(sha256(readFileSync(join(dir, 'readme', goodName, goodCommit, 'img', d, 'raw'))), m.sha256);
    }
    for (const d of dirs) if (byPath[metas.find((m) => sha256(Buffer.from(m.path)) === d)!.path] !== 'ok') assert.ok(!existsSync(join(dir, 'readme', name, commit, 'img', d, 'raw')));
    const second = await run({ crates, rawFetch, cache }, pool);
    assert.equal(calls.length - after1, 0, 'a README that failed to fetch is retried only after the delay; images from the cache and final negatives not at all');
    assert.deepEqual([...second.assets].map(([f, b]) => [f, sha256(b)]), [...first.assets].map(([f, b]) => [f, sha256(b)]));
    assert.deepEqual(second.status, first.status);
    assert.deepEqual([...second.pages].map(([c, e]) => [c, e]), [...first.pages].map(([c, e]) => [c, e]));
  } finally { await pool.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('I3 a damaged cached image (bytes no longer match their sha256) is deleted, warned about and fetched again; one that no longer validates becomes bad_type', async () => {
  const { crates, calls, rawFetch, nameOf } = await fixtureRig();
  const dir = tmp();
  const pool = new RenderPool();
  try {
    const cache = new ReadmeCache(dir);
    const first = await run({ crates, rawFetch, cache }, pool);
    const name = nameOf('images');
    const commit = first.status[name]!.commit!;
    const [d1] = imgDirs(dir, name, commit);
    const raw = join(dir, 'readme', name, commit, 'img', d1!, 'raw');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(raw, 'tampered');
    const warnings: string[] = [];
    const before = calls.length;
    const again = await run({ crates, rawFetch, cache, warn: (m) => warnings.push(m) }, pool);
    assert.ok(warnings.some((w) => /was damaged/.test(w)), warnings.join('\n'));
    assert.equal(calls.length - before, 1, 'exactly the damaged image is fetched again');
    assert.deepEqual(again.status[name]!.images, first.status[name]!.images);
    // a cached image that the CURRENT validator refuses (here: valid hash, but not an image any more)
    const cd = join(dir, 'readme', name, commit, 'img', d1!);
    const meta = JSON.parse(readFileSync(join(cd, 'meta.json'), 'utf8'));
    const junk = Buffer.from('<svg onload=alert(1)>');
    writeFileSync(join(cd, 'raw'), junk);
    writeFileSync(join(cd, 'meta.json'), JSON.stringify({ ...meta, sha256: sha256(junk), bytes: junk.length }) + '\n');
    const warnings2: string[] = [];
    const third = await run({ crates, rawFetch, cache, warn: (m) => warnings2.push(m) }, pool);
    assert.ok(warnings2.some((w) => /no longer validates/.test(w)), warnings2.join('\n'));
    assert.ok(Object.values(third.status[name]!.images!).includes('bad_type'));
    assert.ok(![...third.assets.values()].some((b) => Buffer.from(b).includes('<svg')));
  } finally { await pool.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('I3 takedown: a link-only crate loses its README AND its images (and the files nobody references any more); a removed crate too', async () => {
  const { crates, rawFetch, nameOf } = await fixtureRig();
  const dir = tmp();
  const pool = new RenderPool();
  try {
    const cache = new ReadmeCache(dir);
    const first = await run({ crates, rawFetch, cache }, pool);
    const name = nameOf('images');
    const other = nameOf('images_many');
    assert.ok(imgDirs(dir, name, first.status[name]!.commit!).length > 0 && imgDirs(dir, other, first.status[other]!.commit!).length > 0);
    const second = await run({ crates, rawFetch, cache, config: { render: true, linkOnly: [name] } }, pool);
    assert.equal(second.status[name]!.status, 'link_only');
    assert.equal(existsSync(join(dir, 'readme', name)), false, 'README entry and images gone');
    assert.ok(imgDirs(dir, other, first.status[other]!.commit!).length > 0, 'the others are untouched');
    assert.equal(second.pages.has(name), false);
    assert.equal(second.status[name]!.images, undefined);
    // a crate that left the index
    const third = await run({ crates: crates.filter((c) => c.name !== other), rawFetch, cache }, pool);
    assert.equal(existsSync(join(dir, 'readme', other)), false);
    assert.equal(third.status[other], undefined);
  } finally { await pool.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('I3 kill switch off: no image is fetched, rendered or published (and nothing is requested at all)', async () => {
  const { crates, calls, rawFetch } = await fixtureRig();
  const pool = new RenderPool();
  try {
    const r = await run({ crates, rawFetch, config: { render: false, linkOnly: [] } }, pool);
    assert.equal(calls.length, 0);
    assert.equal(r.assets.size, 0);
    assert.equal(r.pages.size, 0);
    assert.ok(Object.values(r.images).every((n) => n === 0));
    assert.ok(Object.values(r.status).every((s) => s.status === 'disabled' && s.images === undefined));
  } finally { await pool.close(); }
});

test('I3 per-crate link-only: no image of that crate is requested, rendered or published, whatever the fixture serves', async () => {
  const { crates, calls, rawFetch, nameOf } = await fixtureRig();
  const only = nameOf('images');
  const pool = new RenderPool();
  try {
    const r = await run({ crates: crates.filter((c) => c.name === only), rawFetch, config: { render: true, linkOnly: [only] } }, pool);
    assert.equal(calls.length, 0);
    assert.equal(r.assets.size, 0);
    assert.equal(r.status[only]!.status, 'link_only');
  } finally { await pool.close(); }
});

test('I2 budget: README_FETCH_MAX counts images too (one unit per file, READMEs first); what does not fit is pending, picked up by the next build', async () => {
  const { crates, calls, rawFetch, nameOf } = await fixtureRig();
  const only = crates.filter((c) => c.name === nameOf('images_many'));
  const dir = tmp();
  const pool = new RenderPool();
  try {
    const cache = new ReadmeCache(dir);
    const first = await run({ crates: only, rawFetch, cache, maxFetch: 6 }, pool);
    const imgs = first.status[nameOf('images_many')]!.images!;
    assert.equal(calls.length, 6, '1 README + 5 images');
    assert.equal(Object.values(imgs).filter((s) => s === 'inlined').length, 5);
    assert.equal(Object.values(imgs).filter((s) => s === 'pending').length, MAX_IMAGES_PER_README - 5);
    assert.equal(Object.values(imgs).filter((s) => s === 'too_many').length, MANY_COUNT - MAX_IMAGES_PER_README);
    assert.equal(first.images.pending, MAX_IMAGES_PER_README - 5);
    const second = await run({ crates: only, rawFetch, cache, maxFetch: 1000 }, pool);
    assert.equal(calls.length, 6 + (MAX_IMAGES_PER_README - 5), 'only the missing images are requested');
    assert.equal(Object.values(second.status[nameOf('images_many')]!.images!).filter((s) => s === 'inlined').length, MAX_IMAGES_PER_README);
    assert.equal(second.images.pending, 0);
  } finally { await pool.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('I2 throttle: every image request waits like a README request, and the transport breaker stops the image phase too', async () => {
  const { crates, nameOf } = await fixtureRig();
  const only = crates.filter((c) => c.name === nameOf('images_many'));
  const log: string[] = [];
  const inner = (await fixtureRig()).rawFetch;
  const pool = new RenderPool();
  try {
    const rawFetch: RawFetcher = async (u, c) => { log.push('fetch'); return inner(u, c); };
    const r = await run({ crates: only, rawFetch, delayMs: 1000, sleep: async (ms) => { log.push(`sleep${ms}`); } }, pool);
    assert.equal(r.requests, 1 + MAX_IMAGES_PER_README);
    assert.equal(log.filter((l) => l === 'sleep1000').length, r.requests - 1);
    // breaker: README fetched, then every image fails at the transport level
    const routes: Record<string, FixtureReadmeRoute> = {};
    const { readmeFixture } = await import('../fixtures/external/routes.mts');
    const fx = readmeFixture(readmeCandidates(crates));
    for (const [u, v] of Object.entries(fx.routes)) routes[u] = v;
    const calls: string[] = [];
    const flaky: RawFetcher = async (u, c) => {
      calls.push(u);
      if (/\/img\/p\d\d\.png$/.test(u)) throw Object.assign(new Error('boom'), { name: 'ReadmeFetchError', kind: 'failed' });
      return fixtureRawFetcher(routes)(u, c);
    };
    const warnings: string[] = [];
    const r2 = await run({ crates: only, rawFetch: flaky, breaker: 3, warn: (m) => warnings.push(m) }, pool);
    // the thrown object is a plain Error: fetchRawFile reports it as a transport failure
    assert.equal(calls.filter((u) => /\/img\/p\d\d\.png$/.test(u)).length, 3);
    const imgs = Object.values(r2.status[nameOf('images_many')]!.images!);
    assert.equal(imgs.filter((s) => s === 'fetch_failed').length, 3);
    assert.equal(imgs.filter((s) => s === 'pending').length, MAX_IMAGES_PER_README - 3);
    assert.equal(r2.status[nameOf('images_many')]!.status, 'rendered', 'a failing image never fails the README');
  } finally { await pool.close(); }
});

test('I6 deterministic: the same inputs give the same pages, statuses and asset set, byte for byte', async () => {
  const a = await fixtureRig();
  const b = await fixtureRig();
  const pool = new RenderPool();
  try {
    const r1 = await run({ crates: a.crates, rawFetch: a.rawFetch }, pool);
    const r2 = await run({ crates: b.crates, rawFetch: b.rawFetch }, pool);
    assert.equal(JSON.stringify([...r1.pages]), JSON.stringify([...r2.pages]));
    assert.equal(JSON.stringify(r1.status), JSON.stringify(r2.status));
    assert.deepEqual([...r1.assets.keys()], [...r2.assets.keys()]);
    assert.deepEqual([...r1.assets.keys()], [...r1.assets.keys()].sort());
  } finally { await pool.close(); }
});

// ---------------------------------------------------------------------------------------------------------------------
// R1/F1: only references that were RELATIVE as written are fetched and inlined
// ---------------------------------------------------------------------------------------------------------------------
test('R1/F1 markdown: relative references are refs; absolute pinned-blob, absolute raw, root-absolute and scheme-relative ones are NOT, whatever copies exist', () => {
  const abs = `${BASE}img/abs.png`;
  const raw = `https://raw.githubusercontent.com/o/r/${COMMIT}/img/raw.png`;
  const md = [
    '![rel](img/a.png)', '![dot](./img/b.png)', '![nested](docs/../img/c.png)',
    `![blob](${abs})`, `![raw](${raw})`, '![root](/img/root.png)', '![sr](//t.example/x.png)',
  ].join('\n\n');
  const every = Object.fromEntries([`${BASE}img/a.png`, `${BASE}img/b.png`, `${BASE}img/c.png`, abs, `${BASE}img/root.png`, raw].map((u) => [u, asset('zz')]));
  const r = renderReadmeMarkdownFull(md, BASE, every);
  assert.deepEqual(r.refs, [`${BASE}img/a.png`, `${BASE}img/b.png`, `${BASE}img/c.png`]);
  assert.equal(imgTags(r.html).length, 3, 'exactly the three relative ones are <img>');
  assert.ok(r.html.includes(`<a href="${abs}" rel="nofollow ugc noopener noreferrer">blob</a>`), 'absolute pinned-blob URL stays a link');
  assert.ok(r.html.includes(`<a href="${raw}" rel="nofollow ugc noopener noreferrer">raw</a>`), 'absolute raw URL stays a link');
  assert.ok(r.html.includes(`<a href="${BASE}img/root.png" rel="nofollow ugc noopener noreferrer">root</a>`), 'root-absolute path stays a link (to the pinned file)');
  assert.ok(!r.html.includes('t.example'));
});

test('R1/F1 data step: absolute pinned-blob URL, absolute raw URL and root-absolute path produce no request and no status; the relative one is inlined', async () => {
  const { parseManifest } = await import('../../scripts/lib/manifest.mts');
  const { buildReadmeUrl } = await import('../../scripts/lib/readme.mts');
  const commit = 'cd'.repeat(20);
  const m = parseManifest('zz_f1-1.0.0.toml', 'zz_f1', '1.0.0', `name = "zz_f1"\nversion = "1.0.0"\n[origin]\nurl = "git+https://github.com/o/zz_f1"\ncommit = "${commit}"\n`, 'zz');
  const crates = buildCrates([m]);
  const raw = (p: string) => `https://raw.githubusercontent.com/o/zz_f1/${commit}/${p}`;
  const md = `![rel](img/rel.png)\n![blob](https://github.com/o/zz_f1/blob/${commit}/img/blob.png)\n![raw](${raw('img/raw.png')})\n![root](/img/root.png)\n`;
  const routes: Record<string, FixtureReadmeRoute> = {
    [buildReadmeUrl({ host: 'github.com', owner: 'o', repo: 'zz_f1' }, commit, 'README.md')!]: { body: md },
    [raw('img/rel.png')]: { body: PNG_1X1 }, [raw('img/blob.png')]: { body: PNG_1X1 }, [raw('img/raw.png')]: { body: PNG_1X1 }, [raw('img/root.png')]: { body: PNG_1X1 },
  };
  const calls: string[] = [];
  const inner = fixtureRawFetcher(routes);
  const pool = new RenderPool();
  try {
    const r = await run({ crates, rawFetch: async (u, c) => { calls.push(u); return inner(u, c); } }, pool);
    assert.deepEqual(r.status.zz_f1!.images, { 'img/rel.png': 'inlined' });
    assert.deepEqual(calls.filter((u) => u.includes('/img/')), [raw('img/rel.png')]);
    assert.equal(imgTags(Object.values(r.pages.get('zz_f1')!)[0]!.html).length, 1);
  } finally { await pool.close(); }
});

test('R1/F2 headers file: nosniff, inline, a sandboxing CSP and the exact type per extension for /readme-assets/*', async () => {
  const { buildHeadersFile, ASSET_TYPES } = await import('../../scripts/write-headers.mjs');
  const h = buildHeadersFile("default-src 'self'");
  assert.ok(h.startsWith("/*\n  Content-Security-Policy: default-src 'self'\n"));
  const block = /\/readme-assets\/\*\n((?:  .+\n)+)/.exec(h)![1]!;
  assert.deepEqual(block.trim().split('\n').map((l) => l.trim()), ['X-Content-Type-Options: nosniff', 'Content-Disposition: inline', "Content-Security-Policy: default-src 'none'; sandbox"]);
  assert.deepEqual(ASSET_TYPES, { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' });
  for (const [ext, type] of Object.entries(ASSET_TYPES)) assert.ok(h.includes(`/readme-assets/${ext}/*\n  Content-Type: ${type}\n`), ext);
});

test('R2/N1 headers file: every rule pattern is in the portable subset (exact path or ONE trailing /*), and the matcher refuses anything else', async () => {
  const { buildHeadersFile, isPortablePattern, patternMatches, ASSET_TYPES } = await import('../../scripts/write-headers.mjs');
  const h = buildHeadersFile("default-src 'self'");
  const patterns = h.split('\n').filter((l) => l !== '' && !/^\s/.test(l));
  assert.deepEqual(patterns, ['/*', '/readme-assets/*', ...Object.keys(ASSET_TYPES).map((e) => `/readme-assets/${e}/*`)]);
  for (const p of patterns) {
    assert.ok(isPortablePattern(p), p);
    assert.equal(p.indexOf('*'), p.length - 1, `${p}: the only splat is the trailing one`);
  }
  for (const p of ['/readme-assets/*.png', '/a/*/b', '/a/**', '/*/x', '/a*', '/:name/x', 'https://h.example/*', 'a/b', '/a b', '/a?x', '/a#x', '']) {
    assert.equal(isPortablePattern(p), false, p);
    assert.throws(() => patternMatches(p, '/a'), /portable subset/, p);
  }
  // prefix semantics of the trailing splat, exact match otherwise
  assert.ok(patternMatches('/readme-assets/png/*', '/readme-assets/png/aa.png'));
  assert.ok(!patternMatches('/readme-assets/png/*', '/readme-assets/jpg/aa.jpg'));
  assert.ok(!patternMatches('/readme-assets/png/*', '/readme-assets/pngx/aa.png'));
  assert.ok(patternMatches('/*', '/crates/x.html'));
  assert.ok(patternMatches('/x.html', '/x.html') && !patternMatches('/x.html', '/x.html/y'));
});

test('R2/N1 e2e server: a _headers file with a pattern outside the portable subset makes it refuse to start', async () => {
  const { spawnSync } = await import('node:child_process');
  const { writeFileSync } = await import('node:fs');
  const dir = tmp(); // synthetic site dir: only this _headers file
  writeFileSync(join(dir, '_headers'), "/*\n  Content-Security-Policy: default-src 'self'\n\n/readme-assets/*.png\n  Content-Type: image/png\n");
  const { fileURLToPath } = await import('node:url');
  const serve = fileURLToPath(new URL('../support/serve.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [serve, '0', '/'], { env: { ...process.env, DIST_DIR: dir, ORACLE_RUN: 'x' }, encoding: 'utf8', timeout: 20_000 });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /outside the portable subset/);
});

test('R2/N2 markdown: a dot segment or separator hidden by percent-encoding is refused AS WRITTEN (before any URL normalization), never inlined', () => {
  const target = `${BASE}img/target.png`;
  const every = { [target]: asset('tt') };
  for (const src of ['img/sub/%2e%2e/target.png', 'img/sub/%2E%2E/target.png', 'img/sub/.%2e/target.png', 'img/sub/%2e./target.png', 'img/sub/%2E./target.png',
    'img/%2e/target.png', 'img/sub%2f..%2ftarget.png', 'img/sub%5C..%5Ctarget.png', 'img/sub/%2e%2e%2ftarget.png']) {
    const r = renderReadmeMarkdownFull(`![x](${src})`, BASE, every);
    assert.deepEqual(r.refs, [BASE + src], src);
    const p = imagePathOf(r.refs[0]!, BASE);
    assert.equal(p.ok, false, src);
    assert.equal(imgTags(r.html).length, 0, `${src}: no <img>, even with a copy of what it normalizes to`);
  }
  // a literal backslash is a separator too (the Markdown renderer encodes it as %5C)
  const bs = renderReadmeMarkdownFull('![x](img/sub\\\\..\\\\target.png)', BASE, every);
  assert.equal(bs.refs.length, 1);
  assert.equal(imagePathOf(bs.refs[0]!, BASE).ok, false);
  assert.equal(imgTags(bs.html).length, 0);
  // literal dot segments are ordinary relative syntax: resolved, kept under the commit, inlined
  for (const src of ['img/sub/../target.png', './img/target.png', 'img/./target.png']) {
    const r = renderReadmeMarkdownFull(`![x](${src})`, BASE, every);
    assert.deepEqual(r.refs, [target], src);
    assert.equal(imgTags(r.html).length, 1, src);
  }
});

test('R2/N2 data step: encoded dot segments end in bad_path with no request, even when what they normalize to is a valid picture', async () => {
  const { parseManifest } = await import('../../scripts/lib/manifest.mts');
  const { buildReadmeUrl } = await import('../../scripts/lib/readme.mts');
  const commit = 'ef'.repeat(20);
  const m = parseManifest('zz_n2-1.0.0.toml', 'zz_n2', '1.0.0', `name = "zz_n2"\nversion = "1.0.0"\n[origin]\nurl = "git+https://github.com/o/zz_n2"\ncommit = "${commit}"\n`, 'zz');
  const crates = buildCrates([m]);
  const raw = (p: string) => `https://raw.githubusercontent.com/o/zz_n2/${commit}/${p}`;
  const srcs = ['img/sub/%2e%2e/target.png', 'img/sub/%2E%2E/target.png', 'img/sub/.%2e/target.png', 'img/sub/%2e./target.png'];
  const md = srcs.map((s) => `![x](${s})`).join('\n\n') + '\n';
  const routes: Record<string, FixtureReadmeRoute> = {
    [buildReadmeUrl({ host: 'github.com', owner: 'o', repo: 'zz_n2' }, commit, 'README.md')!]: { body: md },
    [raw('img/target.png')]: { body: PNG_1X1 },
  };
  const calls: string[] = [];
  const inner = fixtureRawFetcher(routes);
  const pool = new RenderPool();
  try {
    const r = await run({ crates, rawFetch: async (u, c) => { calls.push(u); return inner(u, c); } }, pool);
    assert.deepEqual(r.status.zz_n2!.images, Object.fromEntries(srcs.map((s) => [s, 'bad_path'])));
    assert.deepEqual(calls.filter((u) => u.includes('/img/')), [], 'no image request');
    assert.equal(imgTags(Object.values(r.pages.get('zz_n2')!)[0]!.html).length, 0);
    assert.equal(r.assets.size, 0);
  } finally { await pool.close(); }
});
