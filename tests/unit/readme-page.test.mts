// The README section of the REAL crate page template (Astro container API, like page-emails.test.mts): the fallback chain
// rendered README > long description > link, the visible frame, the pinned-commit link kept in every case. Synthetic README
// entries and a synthetic crate derived from the first source crate of the generated data (no live crate is named).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { renderReadmeMarkdown } from '../../src/lib/markdown.ts';
import { BENIGN_MD, HOSTILE_MD } from '../fixtures/readme/docs.mts';
import { isImageHostAllowed } from '../../src/lib/readme-forges.ts';
import { createContainer } from '../support/container.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const COMMIT = 'd'.repeat(40);
const REPO = 'https://github.com/o/synthetic';
const BASE = `${REPO}/blob/${COMMIT}/`;
const LONG = 'A long description that is **not** the README.';

let server: ViteDevServer;
let container: Awaited<ReturnType<typeof AstroContainer.create>>;
before(async () => {
  const cfg = await getViteConfig({ root }, { root, logLevel: 'error' })({ mode: 'development', command: 'serve' });
  server = await createServer({ ...cfg, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  container = await createContainer(server);
});
after(async () => {
  await (server as unknown as Record<symbol, Promise<void> | undefined>)[Symbol.for('astro.devServerAppReady')];
  await server?.close();
});

function crate(over: Record<string, unknown> = {}) {
  const all = JSON.parse(readFileSync(join(root, 'src/generated/crates.json'), 'utf8')) as any[];
  const c = all.find((x) => x.variant === 'source' && x.versions.length > 0);
  assert.ok(c, 'src/generated/crates.json has a source crate (run npm run build first)');
  const v0 = { ...c.versions[0], origin: { ...c.versions[0].origin, kind: 'git', repository: REPO, commit: COMMIT, readme_href: `${REPO}/tree/${COMMIT}`, source_href: `${REPO}/tree/${COMMIT}`, source_link: `${REPO}/tree/${COMMIT}` } };
  return { ...c, long_description: null, versions: [v0, ...c.versions.slice(1)], ...over };
}
const page = async (c: any, readmeEntry: unknown) => {
  const mod = (await server.ssrLoadModule('/src/pages/crates/[name].astro')).default;
  return container.renderToString(mod, { props: { crate: c, tombstone: null, readmeEntry }, request: new Request(`http://localhost/crates/${c.name}.html`) });
};
const entry = (md: string) => ({ repository: REPO, commit: COMMIT, file: 'README.md', kind: 'markdown', sha256: 'x', bytes: md.length, html: renderReadmeMarkdown(md, BASE) });
// the dev server adds data-astro-source-* attributes to every element: not part of what is asserted
const plain = (html: string) => html.replace(/ data-astro-source-(?:file|loc)="[^"]*"/g, '');
const section = (html: string) => /<section aria-labelledby="readme"[\s\S]*?<\/section>/.exec(plain(html))?.[0] ?? '';
const LINK = `href="${REPO}/tree/${COMMIT}"`;

test('chain 1a (D-J36): a long description wins over a rendered README: no README, no frame, no copy button; the pinned-commit link stays', async () => {
  const s = section(await page(crate({ long_description: LONG }), entry(BENIGN_MD)));
  assert.match(s, /<h2 id="readme"[^>]*>About<\/h2>/);
  assert.ok(s.includes('A long description that is <strong>not</strong> the README.'));
  assert.ok(!s.includes('data-readme') && !s.includes('Fixture Project') && s.includes('data-long-frame'));
  assert.ok(s.includes(LINK) && s.includes('README at pinned commit'));
});

test('chain 1b: no long description -> the rendered README; the frame names its source; the pinned-commit link stays', async () => {
  const s = section(await page(crate(), entry(BENIGN_MD)));
  assert.match(s, /<h2 id="readme"[^>]*>README<\/h2>/);
  // owner feedback #7: the forge's tree view at the pinned commit and the README file there; the short sha stays text; never "<repo>@<sha>"
  assert.match(s, /<p [^>]*data-readme-frame>README from <a href="https:\/\/github\.com\/o\/synthetic\/tree\/d{40}"[^>]*target="_blank"[^>]*data-provenance-tree[^>]*>o\/synthetic<span class="sr-only" data-new-tab-hint> \(opens in a new tab\)<\/span><\/a> at commit <code class="font-mono">d{12}<\/code> \(<a href="https:\/\/github\.com\/o\/synthetic\/blob\/d{40}\/README\.md"[^>]*data-provenance-file[^>]*>README\.md<span[^>]*>[^<]*<\/span><\/a>\), written by the author, not checked by Alire\.<\/p>/);
  assert.ok(!s.includes('synthetic@'), 'no made-up <repository>@<sha> URL');
  assert.ok(s.includes('data-readme-commit="' + COMMIT + '"'));
  assert.ok(s.includes('<h3 id="user-content-fixture-project">Fixture Project</h3>'));
  assert.ok(!s.includes('>About<'));
  assert.ok(s.includes(LINK) && s.includes('README at pinned commit'));
  assert.ok(!/acme-widgets/.test(s));
});

test('F1 (D-J36): a long description that sanitizes to nothing still wins over the README; its card shows the short line', async () => {
  for (const long of ['<script>x</script>', '<style>p{}</style><iframe src="https://e.example"></iframe>']) {
    const s = section(await page(crate({ long_description: long }), entry(BENIGN_MD)));
    assert.match(s, /<h2 id="readme"[^>]*>About<\/h2>/);
    assert.ok(s.includes('data-long-empty') && s.includes('no displayable content'), s);
    assert.ok(!s.includes('data-readme') && !s.includes('Fixture Project') && !s.includes('class="prose-md"'), s);
    assert.ok(s.includes(LINK));
  }
  // blank (whitespace only) is NOT a long description: the README is shown
  assert.match(section(await page(crate({ long_description: '  \n ' }), entry(BENIGN_MD))), /<h2 id="readme"[^>]*>README<\/h2>/);
});

// F3: the badge images follow SITE_URL at render time; unset (a local or subpath build) leaves the plain links only.
test('badges: SITE_URL unset -> links only; set -> two images and the snippet', async () => {
  const saved = process.env.SITE_URL;
  try {
    delete process.env.SITE_URL;
    const off = plain(await page(crate(), null));
    assert.ok(!off.includes('data-badges') && !off.includes('img.shields.io'));
    assert.ok(off.includes('>badge</a>') && off.includes('>state badge</a>'));
    process.env.SITE_URL = 'https://example.github.io/alire/';
    const on = plain(await page(crate(), null));
    // CDC C14: no badge image on the page; the Markdown of each badge is visible (selectable) with its own copy button
    assert.equal((on.match(/<img data-badge-img /g) ?? []).length, 0);
    assert.equal((on.match(/data-badge-markdown="(version|state)"/g) ?? []).length, 2);
    assert.equal((on.match(/<button [^>]*data-copy="\[!\[/g) ?? []).length, 2);
    assert.ok(on.includes('Copy badge Markdown') && on.includes('Copy state badge Markdown'));
    assert.ok(on.includes('https://img.shields.io/endpoint?url=https%3A%2F%2Fexample.github.io%2Falire%2Fbadges%2F'));
    assert.ok(on.includes('>badge</a>') && on.includes('>state badge</a>'));
  } finally { if (saved === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = saved; }
});

// R2-1: ExternalLink (FactsCard's manifest links) decides with isExternalHref + the SITE_URL origin, like the README renderer.
test('FactsCard: a manifest website on the site origin stays a plain link; the other-origin repository opens a new tab', async () => {
  const saved = process.env.SITE_URL;
  const SAME = 'https://example.github.io/alire/crates/other.html';
  const anchor = (html: string, href: string) => new RegExp(`<a href="${href.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"[^>]*>[\\s\\S]*?</a>`).exec(html)?.[0] ?? '';
  try {
    process.env.SITE_URL = 'https://example.github.io/alire/';
    const html = plain(await page(crate({ website: SAME, website_href: SAME }), null));
    const site = anchor(html, SAME);
    assert.ok(site.includes('data-user-link'), `website link rendered: ${site}`);
    assert.ok(!site.includes('target=') && !site.includes('rel=') && !site.includes('data-new-tab-hint'), site);
    const repo = anchor(html, `${REPO}/tree/${COMMIT}`);
    assert.ok(repo.includes('target="_blank"') && repo.includes('data-new-tab-hint') && repo.includes('noopener'), repo);
    delete process.env.SITE_URL;
    const off = anchor(plain(await page(crate({ website: SAME, website_href: SAME }), null)), SAME);
    assert.ok(off.includes('target="_blank"') && off.includes('data-new-tab-hint'), `no SITE_URL: every absolute URL is external: ${off}`);
  } finally { if (saved === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = saved; }
});

test('chain 2: no README -> the long description under "About"; the link stays', async () => {
  const s = section(await page(crate({ long_description: LONG }), null));
  assert.match(s, /<h2 id="readme"[^>]*>About<\/h2>/);
  assert.ok(s.includes('A long description that is <strong>not</strong> the README.'));
  assert.ok(!s.includes('data-readme'));
  assert.ok(s.includes(LINK));
});

test('chain 3: neither -> the plain notice and the link', async () => {
  const s = section(await page(crate(), null));
  // CDC C17 case 3: the explicit message (never an empty block), the repository link, the pinned-commit link
  assert.ok(s.includes('No description available: this crate has neither a long description nor a README.'));
  assert.ok(!s.includes('data-readme'));
  assert.ok(s.includes(LINK) && s.includes('README at pinned commit'));
  assert.ok(s.includes('data-no-description') && s.includes(REPO));
});

test('a hostile README page: nothing active in the section, ids prefixed, frame present', async () => {
  const html = await page(crate(), entry(HOSTILE_MD));
  const s = section(html);
  assert.ok(s.includes('data-readme-frame'));
  assert.ok(!/<(script|svg|iframe)\b/i.test(s) && !/javascript:/i.test(s));
  // the only images are the README's badges (owner feedback #3), on an allowed badge host
  for (const m of s.matchAll(/<img [^>]*src="([^"]*)"/g)) assert.ok(isImageHostAllowed(new URL(m[1]!).hostname), m[1]);
  for (const m of s.matchAll(/<[a-z][^>]*\sid="([^"]*)"/g)) assert.ok(m[1] === 'readme' || m[1]!.startsWith('user-content-'), m[1]);
  // no id of the page is duplicated by the README
  const idsOfPage = [...html.matchAll(/<[a-z][^>]*\sid="([^"]*)"/g)].map((m) => m[1]!);
  assert.deepEqual(idsOfPage.filter((id, i) => idsOfPage.indexOf(id) !== i), [], 'duplicate ids');
});
