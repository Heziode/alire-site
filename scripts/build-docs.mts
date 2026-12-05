// /docs/ data step (runs after build-data.mts, which wipes src/generated):
//   ALIRE_DOCS_DIR (default ../.cache/alire-docs, filled by scripts/sync-docs.sh)
//   -> src/generated/docs.json (rendered HTML + TOC + provenance + degradation) and public/docs/** (verbatim copy of
//      doc/, like legacy `cp -R doc/. docs/`: images, PDFs, the raw .md files).
// Fails loudly (exit 1) when the cache is missing or a section of the legacy index page is absent.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDEX_ORDER, aepTitle, firstIdsOf, hideEmailsInRaw, rawDocsInInventory, renderDocument } from './lib/docs.mts';
import { toJson } from './lib/emit.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = resolve(root, process.env.ALIRE_DOCS_DIR ?? '../.cache/alire-docs');
const docDir = join(docsDir, 'doc');

function fail(msg: string): never {
  console.error(`build-docs: ${msg}`);
  process.exit(1);
}
if (!existsSync(docDir) || !existsSync(join(docsDir, 'status.json'))) {
  fail(`no docs cache in ${docsDir} (expected doc/ and status.json): run scripts/sync-docs.sh ${docsDir}`);
}

const status = JSON.parse(readFileSync(join(docsDir, 'status.json'), 'utf8'));
const degraded: { at: string; kind: string; detail: string }[] = [];
if (existsSync(join(docsDir, 'degraded.json'))) {
  const d = JSON.parse(readFileSync(join(docsDir, 'degraded.json'), 'utf8'));
  degraded.push({ at: d.at, kind: 'docs-sync-failed-using-cache', detail: d.reason });
}
if (status.builtins !== 'appended') {
  degraded.push({ at: status.synced_at, kind: 'settings-builtins-not-appended', detail: `alr settings --builtins-doc: ${status.builtins}` });
}

const mdFiles: string[] = [];
const assets: string[] = [];
(function walk(rel: string) {
  for (const e of readdirSync(join(docDir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(r);
    else if (e.name.endsWith('.md')) mdFiles.push(r);
    else assets.push(r);
  }
})('');
const slugs = mdFiles.map((f) => f.replace(/\.md$/, ''));
if (slugs.includes('index')) fail("doc/index.md would collide with the /docs/ index page");
for (const s of INDEX_ORDER) if (!slugs.includes(s)) fail(`doc/${s}.md (a section of the legacy /docs/ page) is missing from ${status.branch}`);

const sources = new Map(slugs.map((s) => [s, readFileSync(join(docDir, `${s}.md`), 'utf8')]));
const ctx = { pages: new Set(slugs), assets: new Set(assets) };
const warnings: string[] = [];
let imagesReplaced = 0;

// index page: two passes (the second knows each section's first heading id for fragment-less links)
const indexSections = INDEX_ORDER.map((slug) => ({ slug, source: sources.get(slug)! }));
const pass1 = renderDocument(indexSections, ctx, { index: true });
const index = renderDocument(indexSections, ctx, { index: true, firstIds: firstIdsOf(pass1.headings) });
warnings.push(...index.warnings);
imagesReplaced += index.imagesReplaced;
const assetsUsed = new Set(index.assetsUsed);

const pages = slugs.map((slug) => {
  // AEPs: the page title comes from the Title:/AEP: header block, their own <h1>s (Abstract, Rationale...) are sections
  const src = sources.get(slug)!;
  const aep = slug.startsWith('AEPs/') ? aepTitle(src) : null;
  const r = renderDocument([{ slug, source: src }], ctx, { index: false, demote: aep !== null });
  warnings.push(...r.warnings);
  imagesReplaced += r.imagesReplaced;
  for (const a of r.assetsUsed) assetsUsed.add(a);
  const h1 = aep ? undefined : r.headings.find((h) => h.depth === 1);
  return { slug, title: aep ?? h1?.text ?? slug, has_h1: Boolean(h1), in_index: INDEX_ORDER.includes(slug), html: r.html, headings: r.headings.map(({ depth, id, text }) => ({ depth, id, text })), links: r.fragmentLinks };
});

// every internal link with a fragment must hit an existing id (reported, not fatal: the docs are upstream's)
const idsOf = new Map(pages.map((p) => [p.slug, new Set(p.headings.map((h) => h.id))]));
const indexIds = new Set(index.headings.map((h) => h.id));
for (const l of index.fragmentLinks) {
  if (!(INDEX_ORDER.includes(l.target) ? indexIds : idsOf.get(l.target)!).has(l.hash)) warnings.push(`/docs/ (${l.from}): link to ${l.target}#${l.hash} has no such heading`);
}
for (const p of pages) for (const l of p.links) {
  if (!idsOf.get(l.target)!.has(l.hash)) warnings.push(`${p.slug}: link to ${l.target}#${l.hash} has no such heading`);
}
const uniqWarnings = [...new Set(warnings)].sort();
for (const w of uniqWarnings) console.warn(`build-docs: WARNING ${w}`);
for (const d of degraded) console.warn(`build-docs: DEGRADED ${d.at} ${d.kind}: ${d.detail}`);

const out = {
  source: { branch: status.branch, commit: status.commit, synced_at: status.synced_at, builtins: status.builtins },
  degraded,
  warnings: uniqWarnings,
  off_origin_images_replaced: imagesReplaced,
  index: { html: index.html, headings: index.headings.map(({ depth, id, text }) => ({ depth, id, text })) },
  pages: pages.map(({ links: _l, ...p }) => p),
  assets: [...assetsUsed].sort(),
};
mkdirSync(join(root, 'src/generated'), { recursive: true });
writeFileSync(join(root, 'src/generated/docs.json'), toJson(out));

// Published files under /docs/ (public/docs): (1) non-md files a rendered page references (images), verbatim;
// (2) raw .md copies ONLY for URLs of tests/legacy-urls.txt (stable-URL invariant), with every e-mail address replaced.
// Every other raw .md is NOT published (the rendered .html pages carry the content).
const pub = join(root, 'public/docs');
rmSync(pub, { recursive: true, force: true });
const publish = (rel: string, write: (to: string) => void) => { mkdirSync(dirname(join(pub, rel)), { recursive: true }); write(join(pub, rel)); };
for (const a of assetsUsed) publish(a, (to) => copyFileSync(join(docDir, a), to));
const raw = rawDocsInInventory(readFileSync(join(root, 'tests/legacy-urls.txt'), 'utf8'));
for (const m of raw) {
  if (!mdFiles.includes(m)) { console.warn(`build-docs: WARNING legacy URL /docs/${m} has no source file in ${status.branch}`); continue; }
  publish(m, (to) => writeFileSync(to, hideEmailsInRaw(readFileSync(join(docDir, m), 'utf8'), `${m.replace(/\.md$/, '')}.html`)));
}
console.log(`build-docs: ${pages.length} pages + index, ${index.headings.length} index anchors, ${assetsUsed.size} assets + ${raw.length} raw md published, ${uniqWarnings.length} warnings, ${degraded.length} degradations, ${status.branch} @ ${status.commit.slice(0, 12)}`);
