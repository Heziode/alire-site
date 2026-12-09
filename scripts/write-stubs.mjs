// Post-build: legacy URLs without a page get a meta-refresh stub (LEGACY_STUBS below, e.g. /network).
// Extension-less legacy URLs: for every dist/crates/<name>.html write dist/crates/<name>/index.html,
// a meta-refresh stub to ../<name>.html (relative, host-neutral) with a canonical link, served at /crates/<name>/.
// On GitHub Pages (the host) the extension-less /crates/<name> already serves crates/<name>.html (checked live: 200, the crate
// page); the stub is what answers /crates/<name>/ (with the slash), whose directory exists anyway when the crate has release
// pages (<version>.html) and would otherwise be a 404 (see docs/data-model.md).
// A stub is NEVER written over an existing file: collisions are skipped and reported. dist/crates/<name>/ may already exist
// as the directory of the per-release pages (<version>.html): the stub then only adds its index.html there, and an
// existing index.html (or a non-directory) is a collision.
import { existsSync, statSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Meta-refresh stub: relative target `to` (fixed strings only, never user data), canonical, visible link. */
function redirectHtml(to, title, label) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${to}">
<meta http-equiv="refresh" content="0; url=${to}">
</head>
<body>
<p>This page moved to <a href="${to}">${label}</a>.</p>
</body>
</html>
`;
}

export function stubHtml(name) {
  return redirectHtml(`../${name}.html`, `Redirecting to ${name}`, name);
}

/**
 * Legacy URL shapes of the live site with no page in this site (doc 11:226: "Any URL shape in
 * tests/legacy-urls.txt without a page gets a meta-refresh stub"). /network was the live "Network Graph" of
 * crate dependencies; its nearest page is the crate list. GitHub Pages serves /network from network.html.
 */
export const LEGACY_STUBS = [
  { file: 'network.html', to: './crates.html', title: 'Network graph moved - Alire', label: 'the crate list' },
];

export function legacyStubHtml(s) {
  return redirectHtml(s.to, s.title, s.label);
}

/**
 * The crate list used to be paginated (crates.html = page 1, crates/page-N.html = the rest, 50 per page); it is now ONE page.
 * Old page-N URLs (bookmarks, search engines) get a meta-refresh stub to the full list instead of a 404. The range is a FIXED bound,
 * not derived from the current crate count: the registry can shrink across a page boundary and a page that was ever published must
 * not become a 404. 18 pages existed at 870 crates; 40 pages (2000 crates at the old 50 per page) is generous headroom.
 */
export const OLD_PAGE_STUBS_MAX = 40;
export const oldPageNumbers = () => Array.from({ length: OLD_PAGE_STUBS_MAX - 1 }, (_, i) => i + 2);
export const oldPageStubHtml = () => redirectHtml('../crates.html', 'The crate list moved - Alire', 'the full crate list');

/** Crate names are [a-z0-9_]+ (RC:159); anything else is never turned into a path. */
const NAME = /^[a-z0-9_]+$/;

export async function writeStubs(dist) {
  const dir = join(dist, 'crates');
  const written = [];
  const collisions = [];
  for (const s of LEGACY_STUBS) {
    const target = join(dist, s.file);
    if (existsSync(target)) { collisions.push(s.file); continue; }
    await writeFile(target, legacyStubHtml(s));
    written.push(s.file);
  }
  for (const n of oldPageNumbers()) {
    const file = `page-${n}.html`;
    if (existsSync(join(dir, file))) { collisions.push(`crates/${file}`); continue; }
    await writeFile(join(dir, file), oldPageStubHtml());
    written.push(`crates/${file}`);
  }
  for (const f of (await readdir(dir)).sort()) {
    if (!f.endsWith('.html')) continue;
    const name = f.slice(0, -5);
    if (!NAME.test(name)) continue; // e.g. page-2.html (the old pagination stubs above) has no extension-less stub
    const target = join(dir, name);
    if (existsSync(target) && (!statSync(target).isDirectory() || existsSync(join(target, 'index.html')))) { collisions.push(name); continue; }
    await mkdir(target, { recursive: true });
    await writeFile(join(target, 'index.html'), stubHtml(name));
    written.push(name);
  }
  return { written, collisions };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // output dir: argv, else dist
  const { written, collisions } = await writeStubs(resolve(root, process.argv[2] ?? 'dist'));
  console.log(`[write-stubs] ${written.length} stub(s) written (legacy + extension-less)${collisions.length ? `; SKIPPED (collision): ${collisions.join(', ')}` : ''}`);
  if (collisions.length) process.exitCode = 1;
}
