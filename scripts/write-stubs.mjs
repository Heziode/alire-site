// Post-build: extension-less legacy URLs. For every dist/crates/<name>.html write dist/crates/<name>/index.html,
// a meta-refresh stub to ../<name>.html (relative, host-neutral) with a canonical link. Served at /crates/<name>/
// (GitHub Pages and most static hosts redirect /crates/<name> -> /crates/<name>/ for a directory). A host that
// serves .html files for extension-less paths (GitHub Pages does) needs no stub at all; a host with
// html_handling "none" (Cloudflare Workers assets) needs a rule or relies on these stubs (see docs/data-model.md).
// A stub is NEVER written over an existing file or directory: collisions are skipped and reported.
import { existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function stubHtml(name) {
  const to = `../${name}.html`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Redirecting to ${name}</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${to}">
<meta http-equiv="refresh" content="0; url=${to}">
</head>
<body>
<p>This page moved to <a href="${to}">${name}</a>.</p>
</body>
</html>
`;
}

/** Crate names are [a-z0-9_]+ (RC:159); anything else is never turned into a path. */
const NAME = /^[a-z0-9_]+$/;

export async function writeStubs(dist) {
  const dir = join(dist, 'crates');
  const written = [];
  const collisions = [];
  for (const f of (await readdir(dir)).sort()) {
    if (!f.endsWith('.html')) continue;
    const name = f.slice(0, -5);
    if (!NAME.test(name)) continue; // e.g. page-2.html (pagination) has no stub
    const target = join(dir, name);
    if (existsSync(target)) { collisions.push(name); continue; }
    await mkdir(target);
    await writeFile(join(target, 'index.html'), stubHtml(name));
    written.push(name);
  }
  return { written, collisions };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { written, collisions } = await writeStubs(resolve(root, process.argv[2] ?? 'dist'));
  console.log(`[write-stubs] ${written.length} extension-less stub(s) written${collisions.length ? `; SKIPPED (collision): ${collisions.join(', ')}` : ''}`);
  if (collisions.length) process.exitCode = 1;
}
