// Writes src/styles/shiki.css from the two shiki themes (src/lib/highlight.ts). `--check`: exit 1 when the committed file differs.
import { readFileSync, writeFileSync } from 'node:fs';
import { shikiCss } from '../src/lib/highlight.ts';

const file = new URL('../src/styles/shiki.css', import.meta.url);
const css = shikiCss();
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== css) { console.error('src/styles/shiki.css is stale: run `npm run gen:shiki-css`'); process.exit(1); }
} else writeFileSync(file, css);
