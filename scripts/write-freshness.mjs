// Post-build (D-J44): fill the footer freshness of every page from dist/api/v1/meta.json. Base.astro renders the fixed
// <p data-freshness>FRESHNESS_PLACEHOLDER</p> instead of the clocks, so page rendering does not depend on the build clock, the
// index sync clock or the index commit, and a page restored from the incremental build cache (rendered by an earlier build) gets
// THIS build's values. The result is byte for byte what Base.astro rendered before (D15: tests/support/volatile.mjs,
// scripts/check-determinism.mjs and the legacy D15 test read it unchanged):
//   Index synced <time datetime="ISO" data-volatile="synced">ISO</time> (<a ...>abcdef1</a>) · built <time datetime="ISO" data-volatile="built">ISO</time>
// ("Index sync time unknown" instead of the first part when index_synced_at is null).
// Strict: every page with a <footer> must hold the placeholder exactly once, inside its single <data-freshness> paragraph, or (a
// second run over the same dist) exactly the paragraph this build would write; anything else (a missing, doubled or misplaced
// placeholder, a footer with another build's values) fails the build.
//   node scripts/write-freshness.mjs [dist]
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FRESHNESS_PLACEHOLDER = '__ALIRE_FRESHNESS__';
const PARAGRAPH = `<p data-freshness>${FRESHNESS_PLACEHOLDER}</p>`;
const LINK = 'inline-block py-0.5 underline hover:underline hover:decoration-primary hover:decoration-2';
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const COMMIT = /^[0-9a-f]{7,64}$/;

/** The footer paragraph for meta.json values; refuses any value that is not exactly the expected shape (nothing is escaped). */
export function freshnessParagraph(meta) {
  const { built_at: built, index_synced_at: synced, index_commit: commit } = meta ?? {};
  if (typeof built !== 'string' || !ISO.test(built)) throw new Error(`meta.json built_at is not an RFC 3339 UTC instant: ${JSON.stringify(built)}`);
  if (synced !== null && (typeof synced !== 'string' || !ISO.test(synced))) throw new Error(`meta.json index_synced_at is neither null nor an RFC 3339 UTC instant: ${JSON.stringify(synced)}`);
  if (typeof commit !== 'string' || !COMMIT.test(commit)) throw new Error(`meta.json index_commit is not a commit id: ${JSON.stringify(commit)}`);
  const sync = synced ? `Index synced <time datetime="${synced}" data-volatile="synced">${synced}</time>` : 'Index sync time unknown';
  return `<p data-freshness>${sync} (<a class="${LINK}" href="https://github.com/alire-project/alire-index/commit/${commit}">${commit.slice(0, 7)}</a>) · built <time datetime="${built}" data-volatile="built">${built}</time></p>`;
}

const count = (s, sub) => s.split(sub).length - 1;

/** One page: returns the filled HTML (unchanged when the page has no footer, or already carries exactly `paragraph`); throws on anything else. */
export function fillFreshness(html, paragraph) {
  const footers = count(html, '<footer');
  const placeholders = count(html, FRESHNESS_PLACEHOLDER);
  if (footers === 0) {
    if (placeholders > 0) throw new Error('freshness placeholder in a page without <footer>');
    return html;
  }
  if (footers > 1) throw new Error(`${footers} <footer> elements (expected one)`);
  const from = html.indexOf('<footer');
  const to = html.indexOf('</footer>', from);
  if (to < 0) throw new Error('unterminated <footer>');
  const footer = html.slice(from, to);
  if (placeholders === 0) {
    if (count(footer, paragraph) === 1 && count(html, 'data-freshness') === 1) return html; // already filled by this build: a second run changes nothing
    throw new Error('footer has no freshness placeholder (and not this build\'s values)');
  }
  if (placeholders !== 1 || count(footer, PARAGRAPH) !== 1) throw new Error(`expected the placeholder exactly once, as ${PARAGRAPH} inside the <footer>; found ${placeholders} placeholder(s)`);
  return html.slice(0, from) + footer.replace(PARAGRAPH, () => paragraph) + html.slice(to);
}

async function* htmlFiles(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith('.html')) yield p;
  }
}

/** Fills every page of `dist`; throws (naming the page) on the first anomaly. Returns { pages, filled }. */
export async function writeFreshness(dist) {
  const paragraph = freshnessParagraph(JSON.parse(await readFile(join(dist, 'api/v1/meta.json'), 'utf8')));
  let pages = 0;
  let filled = 0;
  for await (const f of htmlFiles(dist)) {
    const html = await readFile(f, 'utf8');
    let out;
    try { out = fillFreshness(html, paragraph); } catch (e) { throw new Error(`${f}: ${e.message}`); }
    if (html.includes('<footer')) pages++;
    if (out !== html) { await writeFile(f, out); filled++; }
  }
  if (pages === 0) throw new Error(`no page with a <footer> in ${dist}`);
  return { pages, filled };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const { pages, filled } = await writeFreshness(resolve(root, process.argv[2] ?? 'dist'));
    console.log(`[write-freshness] footer freshness written into ${filled} of ${pages} footer page(s)`);
  } catch (e) {
    console.error(`[write-freshness] ${e.message}`);
    process.exitCode = 1;
  }
}
