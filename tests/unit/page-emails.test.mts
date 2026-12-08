// Rendered-HTML e-mail gate for manifest values no real crate has (yet): the REAL page templates (release page, crate
// page, through Base.astro) are rendered with the Astro container API from synthetic manifests whose description, people
// names and other strings hold an address. The whole document (<head>, attributes, screen-reader text) is scanned with the
// dist gate's detector (tests/support/emails.mts). Needs src/generated (npm run build runs first in the gate).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildReleases } from '../../scripts/lib/releases.mts';
import { decodeEmail, parseMaintainer } from '../../scripts/lib/obfuscate.mts';
import { hasEmail, maskAttr } from '../../scripts/lib/diff-view.mts';
import { emailHits } from '../support/emails.mts';
import { createContainer } from '../support/container.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MAIL = 'jo@acme-mail.io'; // not an RFC 2606 reserved domain: the shared detector must catch it
const ENC = 'jo&#64;acme-mail.io'; // entity-masked form of the same address

const man = (version: string, extra: string) =>
  parseManifest(`foo-${version}.toml`, 'foo', version, `name = "foo"\nversion = "${version}"\n${extra}`, 'fo');

let server: ViteDevServer;
let container: Awaited<ReturnType<typeof AstroContainer.create>>;
const load = async (p: string) => (await server.ssrLoadModule(p)).default;
const render = async (page: string, url: string, props: Record<string, unknown>) =>
  container.renderToString(await load(page), { props, request: new Request(`http://localhost${url}`) });

before(async () => {
  const cfg = await getViteConfig({ root }, { root, logLevel: 'error' })({ mode: 'development', command: 'serve' });
  server = await createServer({ ...cfg, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  container = await createContainer(server);
});
after(async () => {
  // Astro compiles its dev app in the background (astro/dist/core/constants.js devServerAppReadySymbol): closing before it
  // settles makes it log a spurious "Failed to create the dev server app".
  await (server as unknown as Record<symbol, Promise<void> | undefined>)[Symbol.for('astro.devServerAppReady')];
  await server?.close();
});

/** Every "Show email" button of the page, decoded. */
const revealed = (html: string) => [...html.matchAll(/data-email-obf="([^"]+)"/g)].map((m) => decodeEmail(m[1]!));
const srOnly = (html: string) => [...html.matchAll(/<span class="sr-only"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]!);
const head = (html: string) => /<head>[\s\S]*<\/head>/.exec(html)?.[0] ?? '';

test('maskAttr / hasEmail: the shared detector, every form; reserved example domains untouched', () => {
  assert.equal(maskAttr(`ask ${MAIL} or ${ENC} now`), 'ask [email hidden] or [email hidden] now');
  assert.equal(maskAttr('x@example.org'), 'x@example.org');
  assert.equal(hasEmail(`https://h.io/u/${MAIL}`), true);
  assert.equal(hasEmail('https://h.io/u/jo%40acme-mail.io'), true);
  assert.equal(hasEmail('plain'), false);
});

test('release page: address in description (meta/title/body), people names (diff + facts, visible + sr-only), other manifest strings: none in plaintext anywhere', async () => {
  // "Contact <addr>" / "Team <addr> <ann@...>": an address inside a NAME is cut out of the name by parseMaintainer (dette 007 b)
  // into the person's one click-to-reveal address (the <...> address wins when there is one)
  const people = `maintainers = ["Contact ${MAIL}", "Team ${MAIL} <ann@acme-mail.io>"]\nauthors = ["Written by ${ENC}"]\n`;
  const rs = buildReleases([
    man('1.0.0', 'description = "old"\nmaintainers = ["Ann <ann@acme-mail.io>"]\nauthors = ["Zed"]\n'),
    man('1.1.0', `description = "Mail ${MAIL} for help"\n${people}licenses = "MIT OR ${MAIL}"\nwebsite = "https://h.io/u/${MAIL}"\n` +
      `tags = ["${MAIL}"]\nmaintainers-logins = ["${MAIL}"]\nexecutables = ["${MAIL}"]\nproject-files = ["${MAIL}.gpr"]\n` +
      `[[depends-on]]\n"${MAIL}" = "*"\n["${MAIL}"]\nx = 1\n`),
  ], new Map(), () => {});
  const rel = rs[1]!;
  assert.equal(rel.diff!.changed.some((c) => c.attr === 'maintainers'), true, 'the people diff is on the page (N1)');
  const html = await render('/src/pages/crates/[name]/[version].astro', '/crates/foo/1.1.0.html', { release: rel });

  assert.deepEqual(emailHits(head(html)), [], 'N2: <head> (<title>, <meta name="description">)');
  const changes = /<section[^>]*data-section="changes"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
  assert.match(changes, /data-diff-changed="maintainers"/);
  assert.deepEqual(emailHits(changes), [], 'N1: people names in "Changes since" (visible + sr-only)');
  assert.deepEqual(emailHits(html), [], 'no plaintext address in the full HTML (head, attributes, text)');
  assert.ok(!html.includes('acme-mail'), 'not even the domain');
  // N2: <meta name="description"> and <title> are masked, never dropped
  assert.match(head(html), /<meta name="description" content="foo 1\.1\.0: Mail \[email hidden\] for help \(release page\)">/);
  // N1: the name parts are click-to-reveal buttons (diff "After" + facts), sr-only text never holds the address
  const got = revealed(html);
  assert.ok(got.filter((a) => a === MAIL).length >= 6, `address revealable from the page: ${JSON.stringify(got)}`);
  assert.ok(got.includes('ann@acme-mail.io'));
  for (const s of srOnly(html)) assert.ok(!hasEmail(s), s);
  assert.ok(srOnly(html).includes(' of Team'), 'the name is what is left once the address is cut out of it (dette 007 b): the label holds no address and no placeholder');
  // a URL holding an address is not linked
  assert.ok(!/href="[^"]*u\/jo/.test(html));
});

test('crate page: address in description (meta/title/body), people names (visible + sr-only), other strings: none in plaintext anywhere', async () => {
  const crates = JSON.parse(readFileSync(join(root, 'src/generated/crates.json'), 'utf8')) as any[];
  const hal = crates.find((c) => c.name === 'hal');
  assert.ok(hal, 'src/generated/crates.json has hal (run npm run build first)');
  const crate = {
    ...hal,
    description: `Mail ${MAIL} for help`,
    maintainers: [parseMaintainer(`Contact ${MAIL}`), parseMaintainer(`Team ${MAIL} <ann@acme-mail.io>`)],
    authors: [parseMaintainer(`Written by ${ENC}`)],
    licenses: `MIT OR ${MAIL}`,
    website: `https://h.io/u/${MAIL}`, website_href: `https://h.io/u/${MAIL}`,
    tags: [MAIL], maintainers_logins: [MAIL], executables: [MAIL],
    dependencies: [{ name: MAIL, version: `^1 ${MAIL}`, condition: [] }],
  };
  const html = await render('/src/pages/crates/[name].astro', '/crates/hal.html', { crate, tombstone: null });

  assert.deepEqual(emailHits(head(html)), [], 'N2: <head> (<title>, <meta name="description">)');
  assert.deepEqual(emailHits(html), [], 'no plaintext address in the full HTML (head, attributes, text)');
  assert.ok(!html.includes('acme-mail'), 'not even the domain');
  assert.match(head(html), /<meta name="description" content="Mail \[email hidden\] for help">/);
  const got = revealed(html);
  assert.ok(got.filter((a) => a === MAIL).length >= 6, `address revealable from the page: ${JSON.stringify(got)}`);
  for (const s of srOnly(html)) assert.ok(!hasEmail(s), s);
  assert.ok(srOnly(html).includes(' of Team'), 'dette 007 (b): the address is no longer part of the name');
});
