// Runs the four dist/ linters (criterion 15) and reports all of them; exit 2 if any had an operational error, else 1 if
// any found violations, else 0.   usage: node tools/lint-dist.mjs [dist-dir] [public-dir] [src-dir]
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, readText, rel, runCli, walk } from './lib/common.mjs';
import { lint as dates } from './check-dates.mjs';
import { lint as claims } from './lint-claims.mjs';
import { lint as third } from './check-third-party.mjs';
import { lint as sinks } from './lint-sinks.mjs';

/** D-J28: README images are never published by this site; a dist/readme-assets/ is a leftover of the removed pipeline (served without its old sandbox headers). */
export function noReadmeAssets([dist]) {
  return existsSync(join(dist, 'readme-assets')) ? [{ file: 'readme-assets', line: 1, rule: 'readme-assets', message: 'dist/readme-assets/ must not exist (the self-hosted README image pipeline was removed, D-J28)' }] : [];
}

/** Lot 4A: code is highlighted at build time; no shiki / TextMate / Oniguruma code or WASM may be served (zero shiki JS in the browser). */
const SHIKI_RUNTIME = /vscode-textmate|oniguruma|@shikijs|createHighlighter|createJavaScriptRegexEngine|shiki-themes/;
export function noShikiRuntime([dist]) {
  const out = walk(dist, /\.wasm$/).map((f) => ({ file: rel(dist, f), line: 1, rule: 'no-shiki-runtime', message: 'no .wasm file may be published (Oniguruma / shiki run at build time only)' }));
  for (const f of walk(dist, /\.(m?js|html)$/)) {
    const t = readText(f);
    const m = SHIKI_RUNTIME.exec(f.endsWith('.html') ? [...t.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((x) => x[1]).join('\n') : t);
    if (m) out.push({ file: rel(dist, f), line: 1, rule: 'no-shiki-runtime', message: `script code mentions "${m[0]}": shiki must not ship to the browser` });
  }
  return out;
}

/** Themes (docs/themes.md, ARCHITECTURE-THEMES §3): crate pages ship no framework JS, whatever the theme; a free zone is static by contract.
 * Any <astro-island> in dist/crates/**.html (README tab, sub-tabs, release pages) is a violation. */
export function noCrateIslands([dist]) {
  const dir = join(dist, 'crates');
  if (!existsSync(dir)) return [];
  return walk(dir, /\.html$/).filter((f) => readText(f).includes('<astro-island'))
    .map((f) => ({ file: rel(dist, f), line: 1, rule: 'no-crate-islands', message: 'a crate page must not contain an island (<astro-island>): crate pages and free zones are static' }));
}

export function lintDist(dist = 'dist', pub = 'public', src = 'src', io = {}) {
  const codes = [
    runCli('check-dates', dates, [dist], io),
    runCli('lint-claims', claims, [dist], io),
    runCli('check-third-party', third, [dist], io),
    runCli('lint-sinks', sinks, [dist, pub, src], io),
    runCli('no-readme-assets', noReadmeAssets, [dist], io),
    runCli('no-shiki-runtime', noShikiRuntime, [dist], io),
    runCli('no-crate-islands', noCrateIslands, [dist], io),
  ];
  return codes.includes(2) ? 2 : codes.includes(1) ? 1 : 0;
}

if (isMain(import.meta.url)) process.exit(lintDist(process.argv[2], process.argv[3], process.argv[4]));
