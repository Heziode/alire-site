// Theme mechanism (docs/themes.md): the manifest validator (src/lib/theme-schema.ts), the ALIRE_THEME / ALIRE_DEMO reading
// (scripts/lib/theme-env.mjs), the cache identity of a theme or demo build (scripts/lib/astro-cache-dir.mjs) and the demo set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { manifestErrors, validateManifest, wordmarkErrors, WORDMARK_MAX_BYTES } from '../../src/lib/theme-schema.ts';
import { themeId, demoEnabled, DEFAULT_THEME } from '../../scripts/lib/theme-env.mjs';
import { astroCacheDir } from '../../scripts/lib/astro-cache-dir.mjs';
import { readDemoSet, currentSiteUrl } from '../../scripts/lib/demo-set.mjs';

const themesDir = join(import.meta.dirname, '../../src/themes');
const zonesOf = (id: string) => (existsSync(join(themesDir, id, 'zones')) ? readdirSync(join(themesDir, id, 'zones')).map((f) => f.replace(/\.astro$/, '')) : []);
const base = async () => structuredClone((await import('../../src/themes/00-base/theme.ts')).default) as any;

test('every theme of src/themes/ has a valid manifest, tokens.css, and an id equal to its directory', async () => {
  const ids = readdirSync(themesDir).filter((d) => /^\d\d-/.test(d));
  assert.ok(ids.includes(DEFAULT_THEME));
  for (const id of ids) {
    assert.ok(existsSync(join(themesDir, id, 'tokens.css')), `${id}: tokens.css`);
    const m = (await import(`../../src/themes/${id}/theme.ts`)).default;
    assert.deepEqual(manifestErrors(m, id, zonesOf(id)), [], id);
  }
});

test('lint (optional, lot R8b): absent is valid; { tokenSources, devOnly } of files and folders is valid; anything else is refused with a message', async () => {
  const m = await base();
  assert.deepEqual(manifestErrors({ ...m, lint: { tokenSources: ['themes.ts', 'baked.css', 'alire/02-catalogue.ts', 'alire/10-manuel.ts'], devOnly: ['lab'] } }, '00-base', []), [], 'a daisyUI theme, named files');
  for (const over of [
    { tokenSources: ['alire/*.ts'], devOnly: [] }, { tokenSources: ['**'], devOnly: [] }, { tokenSources: ['*.ts'], devOnly: [] },
    { tokenSources: ['alire'], devOnly: [] }, { tokenSources: ['.'], devOnly: [] }, { tokenSources: [''], devOnly: [] },
    { tokenSources: ['../x.ts'], devOnly: [] }, { tokenSources: ['/abs.ts'], devOnly: [] }, { tokenSources: ['alire/../x.ts'], devOnly: [] },
    { tokenSources: ['../../x.css'], devOnly: [] }, { tokenSources: ['theme.ts'], devOnly: [] }, { tokenSources: ['tokens.css'], devOnly: [] },
    { tokenSources: ['themes.ts', 'themes.ts'], devOnly: [] }, { tokenSources: ['a/b/c/d.ts'], devOnly: [] }, { tokenSources: ['x.html'], devOnly: [] },
    { tokenSources: ['lab/x.ts'], devOnly: ['lab'] },
    { tokenSources: [], devOnly: ['.'] }, { tokenSources: [], devOnly: ['..'] }, { tokenSources: [], devOnly: [''] }, { tokenSources: [], devOnly: ['*'] },
    { tokenSources: [], devOnly: ['lab/*'] }, { tokenSources: [], devOnly: ['lab.css'] }, { tokenSources: [], devOnly: ['/lab'] },
  ]) {
    const errors = manifestErrors({ ...m, lint: over }, '00-base', []);
    assert.ok(errors.length > 0, `over-broad, refused: ${JSON.stringify(over)}`);
    assert.ok(errors.every((e) => e.startsWith('lint')), `${JSON.stringify(over)}: ${errors.join(' | ')}`);
  }
  assert.deepEqual(manifestErrors({ ...m, lint: { tokenSources: [], devOnly: [] } }, '00-base', []), [], 'empty lists');
  for (const bad of [{ tokenSources: ['../x.ts'] }, { tokenSources: ['/abs.ts'] }, { tokenSources: 'themes.ts', devOnly: [] }, { tokenSources: [], devOnly: ['lab/../x'] }, { tokenSources: [], devOnly: 'lab' }, { tokenSources: [] }, { tokenSources: [], devOnly: [], extra: 1 }, 'themes.ts']) {
    const errors = manifestErrors({ ...m, lint: bad }, '00-base', []);
    assert.ok(errors.length > 0, JSON.stringify(bad));
    assert.ok(errors.every((e) => e.startsWith('lint')), `${JSON.stringify(bad)}: ${errors.join(' | ')}`);
  }
});

test('probe (optional): absent is valid; { facts } under src/ ending in .astro is valid; anything else is refused with a message', async () => {
  const m = await base();
  assert.deepEqual(manifestErrors(m, '00-base', []), [], 'absent');
  assert.deepEqual(manifestErrors({ ...m, probe: { facts: 'src/themes/20-daisy/alire/05-brutalisme/Facts.astro' } }, '00-base', []), [], 'a theme facts template');
  for (const bad of [{ facts: '../x.astro' }, { facts: 'src/x.svelte' }, { facts: 'src/a/../b.astro' }, { facts: 3 }, {}, { facts: 'src/x.astro', extra: 1 }, 'src/x.astro']) {
    const errors = manifestErrors({ ...m, probe: bad }, '00-base', []);
    assert.ok(errors.length > 0, JSON.stringify(bad));
    assert.ok(errors.every((e) => e.startsWith('probe')), `${JSON.stringify(bad)}: ${errors.join(' | ')}`);
  }
});

test('the incremental gate reads a theme\'s probe.facts from its theme.ts (scenario e), the socle FactsCard otherwise', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { factsProbe, DEFAULT_FACTS_PROBE } = await import('../../scripts/lib/theme-probe.mjs');
  const root = mkdtempSync(join(tmpdir(), 'probe-test-'));
  try {
    mkdirSync(join(root, 'src/themes/99-probe'), { recursive: true });
    mkdirSync(join(root, 'src/themes/98-plain'), { recursive: true });
    mkdirSync(join(root, 'src/mine'), { recursive: true });
    writeFileSync(join(root, 'src/mine/Facts.astro'), '<dl data-facts></dl>\n');
    writeFileSync(join(root, 'src/themes/99-probe/theme.ts'), "export default { id: '99-probe', probe: { facts: 'src/mine/Facts.astro' } };\n");
    writeFileSync(join(root, 'src/themes/98-plain/theme.ts'), "export default { id: '98-plain' };\n");
    assert.equal(factsProbe(root, '99-probe'), 'src/mine/Facts.astro');
    assert.equal(factsProbe(root, '98-plain'), DEFAULT_FACTS_PROBE);
    assert.equal(factsProbe(root, '97-missing'), DEFAULT_FACTS_PROBE);
    writeFileSync(join(root, 'src/themes/99-probe/theme.ts'), "export default { id: '99-probe', probe: { facts: 'src/gone/Facts.astro' } };\n");
    assert.throws(() => factsProbe(root, '99-probe'), /is not a file of the tree/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('inlineOnReadme: true is accepted for each of the three lists (CDC C23-C25)', async () => {
  for (const k of ['versions', 'dependencies', 'dependents']) {
    const m = await base();
    m.inlineOnReadme[k] = true;
    assert.deepEqual(manifestErrors(m, '00-base', []), [], k);
  }
});

test('00-base: every zone empty, cards first (the site as it was)', async () => {
  const m = await base();
  assert.deepEqual(Object.values(m.zones), [null, null, null, null]);
  assert.equal(m.layout.searchDefault, 'cards');
});

test('00-base keeps the site as it was: home order, 2 columns, facts on the right, no card meta (B2-2..B2-6 defaults)', async () => {
  const m = await base();
  assert.deepEqual(m.layout.home, { hero: 'centered', sections: ['stats', 'facets', 'newCrates', 'collections', 'latestUpdates', 'free'], columns: 2, title: 'wordmark', latestUpdates: 'block', blockStyle: 'plain' });
  assert.deepEqual(m.layout.crate, { facts: 'right', install: 'plain' });
  assert.deepEqual(m.search, { cardMeta: [] });
});

test('every home block of the spec is a known id (B2-3), and a block may be left out', async () => {
  const { HOME_BLOCKS } = await import('../../src/lib/theme-schema.ts');
  assert.deepEqual([...HOME_BLOCKS].sort(), ['collections', 'facets', 'free', 'latestUpdates', 'mostUsedCrates', 'mostUsedTags', 'newCrates', 'stats']);
  const m = await base();
  m.layout.home.sections = ['free'];
  assert.deepEqual(manifestErrors(m, '00-base', []), []);
});

test('invalid manifests fail with an explicit message per problem', async () => {
  const cases: [string, (m: any) => void, RegExp][] = [
    ['unknown top key', (m) => { m.colour = 'red'; }, /manifest: unknown key "colour"/],
    ['missing searchDefault (the switch default is mandatory)', (m) => { delete m.layout.searchDefault; }, /layout: missing key "searchDefault"/],
    ['value outside the list', (m) => { m.layout.searchDefault = 'list'; }, /layout\.searchDefault: "list" is not one of "cards" \| "table"/],
    ['a home hero the socle does not render', (m) => { m.layout.home.hero = 'diagonal'; }, /layout\.home\.hero: "diagonal" is not one of "centered" \| "split"/],
    ['an unknown home block', (m) => { m.layout.home.sections = ['stats', 'weather']; }, /layout\.home\.sections\[\]: "weather" is not one of "stats" \| "facets"/],
    ['a block listed twice', (m) => { m.layout.home.sections = ['stats', 'stats']; }, /layout\.home\.sections: "stats" listed twice/],
    ['sections not a list', (m) => { m.layout.home.sections = 'stats'; }, /layout\.home\.sections: must be a list of block ids/],
    ['four columns', (m) => { m.layout.home.columns = 4; }, /layout\.home\.columns: 4 is not one of 1 \| 2 \| 3/],
    ['a home key the socle lacks', (m) => { m.layout.home.aside = true; }, /layout\.home: unknown key "aside"/],
    ['crate facts outside the list', (m) => { m.layout.crate.facts = 'left'; }, /layout\.crate\.facts: "left" is not one of "right" \| "top"/],
    ['a crate key of the old string form', (m) => { m.layout.crate = 'facts-right'; }, /layout\.crate: must be an object/],
    ['card meta outside the list', (m) => { m.search.cardMeta = ['stars']; }, /search\.cardMeta\[\]: "stars" is not one of "dependents"/],
    ['no search key', (m) => { delete m.search; }, /manifest: missing key "search"/],
    ['a fourth zone (the aside)', (m) => { m.zones['crate.aside.free'] = null; }, /zones: unknown key "crate\.aside\.free"/],
    ['a missing zone key', (m) => { delete m.zones['home.free']; }, /zones: missing key "home\.free"/],
    ['C28 filled twice', (m) => { m.zones['crate.versions.free'] = 'A'; m.zones['crate.readme.after'] = 'B'; }, /C28 is ONE zone/],
    ['zone component missing', (m) => { m.zones['home.free'] = 'Nope'; }, /zones\/Nope\.astro does not exist/],
    ['id differs from the directory', (m) => { m.id = '01-other'; }, /id: "01-other" differs from the theme directory "00-base"/],
    ['an optional element (none wired yet)', (m) => { m.optional = { logoAnimated: true }; }, /optional: unknown key "logoAnimated"/],
    ['inlineOnReadme must be a boolean', (m) => { m.inlineOnReadme.versions = 'yes'; }, /inlineOnReadme\.versions: must be a boolean/],
    ['an unknown inlineOnReadme key', (m) => { m.inlineOnReadme.builds = true; }, /inlineOnReadme: unknown key "builds"/],
  ];
  for (const [what, edit, re] of cases) {
    const m = await base();
    edit(m);
    assert.throws(() => validateManifest(m, '00-base', []), (e: Error) => re.test(e.message) && /^\[theme\] invalid manifest src\/themes\/00-base\/theme\.ts/.test(e.message), what);
  }
  assert.throws(() => validateManifest(null, '00-base'), /manifest: must be an object/);
});

test('zones/Wordmark.astro: the shipped 99-smoke wordmark is inline markup within the budget', () => {
  const src = readFileSync(join(themesDir, '99-smoke/zones/Wordmark.astro'), 'utf8');
  assert.deepEqual(wordmarkErrors(src), []);
});

test('zones/Wordmark.astro: a short component that references a large image is refused (its size is not the cost)', () => {
  // Pre-fix, astro.config.mjs only measured this file: 200 bytes passed, while the image it names could be megabytes.
  const shortRef = '<svg viewBox="0 0 96 24" data-theme-wordmark><image href="/big.png" width="96" height="24" /></svg>';
  assert.ok(new TextEncoder().encode(shortRef).length < 300);
  assert.ok(wordmarkErrors(shortRef).some((e) => /<image|href/.test(e)), 'an <image> element is refused');
  const imgRef = '<img src="/big.png" alt="" />';
  assert.ok(wordmarkErrors(imgRef).some((e) => /loads a resource/.test(e)), 'an <img> element is refused');
  const frontmatterImport = "---\nimport big from './big.png';\n---\n<svg data-theme-wordmark></svg>";
  assert.ok(wordmarkErrors(frontmatterImport).some((e) => /frontmatter/.test(e)), 'a frontmatter is refused');
  const frontmatterFetch = "---\nconst png = await fetch('https://example.org/big.png');\n---\n<svg data-theme-wordmark></svg>";
  assert.ok(wordmarkErrors(frontmatterFetch).some((e) => /frontmatter/.test(e)), 'a fetch in the frontmatter is refused');
  assert.ok(wordmarkErrors(frontmatterFetch).some((e) => /fetch\(\)/.test(e)), 'and the fetch() itself is named');
  const dynamicImport = "<svg data-theme-wordmark><text>import('./big.png')</text></svg>";
  assert.ok(wordmarkErrors(dynamicImport).some((e) => /import/.test(e)), 'a dynamic import() is refused');
  const expression = '<svg data-theme-wordmark><text>{width}</text></svg>';
  assert.ok(wordmarkErrors(expression).some((e) => /expression/.test(e)), 'an expression is refused');
  const cssUrl = '<svg data-theme-wordmark><rect style="fill:url(/big.png)" /></svg>';
  assert.ok(wordmarkErrors(cssUrl).some((e) => /url\(\)/.test(e)), 'a url() is refused');
  const external = '<svg data-theme-wordmark><text>https://example.org/x.png</text></svg>';
  assert.ok(wordmarkErrors(external).some((e) => /external URL/.test(e)), 'an external URL is refused');
  const handler = '<svg data-theme-wordmark onload="x()"></svg>';
  assert.ok(wordmarkErrors(handler).some((e) => /event handler/.test(e)), 'an event handler is refused');
});

test('zones/Wordmark.astro: the xmlns of the SVG namespace is accepted in single or double quotes, spaces around = allowed', () => {
  assert.deepEqual(wordmarkErrors("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 24' data-theme-wordmark></svg>"), []);
  assert.deepEqual(wordmarkErrors('<svg xmlns = "http://www.w3.org/2000/svg" data-theme-wordmark></svg>'), []);
  assert.deepEqual(wordmarkErrors("<svg xmlns = 'http://www.w3.org/2000/svg' data-theme-wordmark></svg>"), []);
  assert.ok(wordmarkErrors("<svg xmlns='http://example.org/x' data-theme-wordmark></svg>").some((e) => /external URL/.test(e)), 'another namespace is an external URL');
});

test('zones/Wordmark.astro: the size budget is measured on the source, in bytes', () => {
  const big = `<svg data-theme-wordmark>${'x'.repeat(WORDMARK_MAX_BYTES)}</svg>`;
  assert.ok(wordmarkErrors(big).some((e) => /over the 10240-byte budget/.test(e)));
  assert.deepEqual(wordmarkErrors('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 24" data-theme-wordmark></svg>'), []);
});

test('ALIRE_THEME: unset or empty = 00-base, a malformed id is refused; ALIRE_DEMO: only "1"', () => {
  assert.equal(themeId({}), '00-base');
  assert.equal(themeId({ ALIRE_THEME: '' }), '00-base');
  assert.equal(themeId({ ALIRE_THEME: '99-smoke' }), '99-smoke');
  for (const bad of ['smoke', '../00-base', '1-x', '99-Smoke']) assert.throws(() => themeId({ ALIRE_THEME: bad }), /is not a theme id/, bad);
  for (const v of [undefined, '', '0', 'true', ' 1']) assert.equal(demoEnabled({ ALIRE_DEMO: v }), false, String(v));
  assert.equal(demoEnabled({ ALIRE_DEMO: '1' }), true);
});

test('cache identity: 00-base without demo = the directory of before; any other theme or the demo = its own sibling', () => {
  const root = '/proj';
  const plain = join(root, 'node_modules/.astro');
  assert.equal(astroCacheDir(root, {}), plain);
  assert.equal(astroCacheDir(root, { ALIRE_THEME: '00-base' }), plain);
  const dirs = [
    astroCacheDir(root, { ALIRE_THEME: '99-smoke' }),
    astroCacheDir(root, { ALIRE_DEMO: '1' }),
    astroCacheDir(root, { ALIRE_THEME: '99-smoke', ALIRE_DEMO: '1' }),
    astroCacheDir(root, { ALIRE_THEME: '99-smoke', PUBLIC_PALETTE_PREVIEW: '1' }),
  ];
  assert.deepEqual(dirs, [`${plain}-theme-99-smoke`, `${plain}-demo`, `${plain}-theme-99-smoke-demo`, `${plain}-theme-99-smoke-palette-preview`]);
  for (const d of dirs) assert.ok(!d.startsWith(`${plain}/`));
});

test('demo set: 25 distinct names (24 + the shared capture crate tzif, lot B5-7); the current-site URL must be https with a trailing slash', () => {
  const set = readDemoSet(join(import.meta.dirname, '../../data/demo-crates.toml'));
  assert.equal(set.size, 25);
  for (const n of ['hal', 'aunit', 'gnat_native', 'pkg_config', 'libsimpleio', 'tzif']) assert.ok(set.has(n), n);
  assert.equal(currentSiteUrl({}), 'https://heziode.github.io/alire-site/');
  assert.equal(currentSiteUrl({ ALIRE_DEMO_CURRENT_URL: 'https://alire.ada.dev/' }), 'https://alire.ada.dev/');
  for (const bad of ['http://x/', 'https://x', 'https://x/?q=1/']) assert.throws(() => currentSiteUrl({ ALIRE_DEMO_CURRENT_URL: bad }), /https URL/, bad);
});

test('lint-dist no-crate-islands: an <astro-island> in any crate page fails, static crate pages pass', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { noCrateIslands } = await import('../../tools/lint-dist.mjs');
  const dist = mkdtempSync(join(tmpdir(), 'crate-islands-'));
  try {
    mkdirSync(join(dist, 'crates/hal'), { recursive: true });
    writeFileSync(join(dist, 'crates/hal.html'), '<main><p>static</p></main>');
    writeFileSync(join(dist, 'index.html'), '<astro-island></astro-island>'); // not a crate page
    assert.deepEqual(noCrateIslands([dist]), []);
    writeFileSync(join(dist, 'crates/hal/versions.html'), '<div data-zone="crate.versions.free"><astro-island uid="x"></astro-island></div>');
    assert.deepEqual(noCrateIslands([dist]).map((v: any) => [v.file, v.rule]), [['crates/hal/versions.html', 'no-crate-islands']]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
