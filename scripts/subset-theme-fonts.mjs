#!/usr/bin/env node
// Theme 20 · the web fonts of the daisy lab, subset to the Latin range the site needs (`npm run fonts:subset`).
//
// Each .woff2 under src/themes/20-daisy/fonts/ is rewritten in place by fonttools' pyftsubset (set PYFTSUBSET to its path if it is not on
// PATH; fonttools and brotli are needed, e.g. in a private venv). The code points kept are the Latin range the site needs:
//   Basic Latin (U+0020–007E) + Latin-1 Supplement (U+00A0–00FF) + Latin Extended-A (U+0100–017F)
//   + the punctuation and symbols the built site renders that these files already cover (scan of the 8 family builds).
// A code point the files do not cover falls back exactly as before. fonts.css declares the same set as `unicode-range`.
// Every OpenType layout feature, the names and the hinting are kept; the variable faces (an fvar table) keep all their glyphs, since a
// glyph drop moved their advances at the instanced weights.
//
// Run from the original faces (git HEAD) to reproduce the committed files: the subsetting is not meant to be applied twice.
import { spawnSync } from 'node:child_process';
import { readdir, rename, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'themes', '20-daisy', 'fonts');
const PYFTSUBSET = process.env.PYFTSUBSET ?? 'pyftsubset';

/** The code points kept, as fonttools' unicodes list. Mirrored by the `unicode-range` of fonts.css. */
export const UNICODES = [
  'U+0020-007E', // Basic Latin
  'U+00A0-017F', // Latin-1 Supplement + Latin Extended-A
  'U+200B', 'U+2010-2011', 'U+2013-2014', 'U+2019', 'U+201C-201D', 'U+2022', 'U+2026', 'U+2049', 'U+2074', 'U+2077', // punctuation
  'U+20AC', 'U+2122', 'U+2193', 'U+2212', 'U+FFFD', // symbols, replacement character
].join(',');

/** The variable faces (an fvar table): every glyph kept. */
export const VARIABLE = new Set(['archivo-latin.woff2', 'libre-franklin-latin.woff2']);

const files = (await readdir(FONTS)).filter((f) => f.endsWith('.woff2')).sort();
for (const f of files) {
  const path = join(FONTS, f);
  const tmp = `${path}.tmp.woff2`;
  const args = [path, '--output-file=' + tmp, '--flavor=woff2', '--layout-features=*', '--name-IDs=*', '--glyph-names', '--notdef-outline'];
  args.push(VARIABLE.has(f) ? '--glyphs=*' : '--unicodes=' + UNICODES, ...(VARIABLE.has(f) ? ['--unicodes=*'] : []));
  const r = spawnSync(PYFTSUBSET, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${f}: pyftsubset exit ${r.status}: ${r.stderr || r.error}`);
  const before = (await stat(path)).size;
  await rename(tmp, path);
  console.log(String(before).padStart(7), '→', String((await stat(path)).size).padStart(7), f);
}
