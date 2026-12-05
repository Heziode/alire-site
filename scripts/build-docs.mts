// /docs/ data step (runs after build-data.mts, which wipes src/generated):
//   ALIRE_DOCS_DIR (default ../.cache/alire-docs, filled by scripts/sync-docs.sh)
//   -> src/generated/docs.json (rendered HTML + TOC + provenance + degradation) and public/docs/** (verbatim copy of
//      doc/, like legacy `cp -R doc/. docs/`: images, PDFs, the raw .md files).
// Fails loudly (exit 1) when the cache is missing or a section of the legacy index page is absent.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMAIL_PLACEHOLDER, INDEX_ORDER, aepTitle, firstIdsOf, hideEmailsInRaw, rawDocsInInventory, renderDocument } from './lib/docs.mts';
import { emailHits, maskEmails, scanEmails } from './lib/emails.mts';
import { toJson } from './lib/emit.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = resolve(root, process.env.ALIRE_DOCS_DIR ?? '../.cache/alire-docs');
const docDir = join(docsDir, 'doc');
// outputs (src/generated/docs.json, public/docs/**) go under DOCS_OUT_DIR (default: the site root; tests use a scratch dir)
const outRoot = resolve(root, process.env.DOCS_OUT_DIR ?? '.');

// E-mail choke point (owner rule: no plaintext address in any output). Every log line goes through say(); every string
// read from the docs cache (status.json, degraded.json) goes through scrub() on entry, before it can reach a log line,
// docs.json or degraded.json. Rendered content is masked by the renderer and re-checked with the gate below.
const scrub = <T,>(v: T): T => (typeof v === 'string' ? maskEmails(v, EMAIL_PLACEHOLDER) as T
  : Array.isArray(v) ? v.map(scrub) as T
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)])) as T : v);
function say(level: 'log' | 'warn' | 'error', msg: string) {
  console[level](`build-docs: ${maskEmails(msg, EMAIL_PLACEHOLDER)}`);
}
function fail(msg: string): never {
  say('error', msg);
  process.exit(1);
}
if (!existsSync(docDir) || !existsSync(join(docsDir, 'status.json'))) {
  fail(`no docs cache in ${docsDir} (expected doc/ and status.json): run scripts/sync-docs.sh ${docsDir}`);
}

const status = scrub(JSON.parse(readFileSync(join(docsDir, 'status.json'), 'utf8')));
// Same shape as build-data's src/generated/degraded.json entries ({feature, reason, since}); merged into that file below.
const degraded: { feature: 'docs'; reason: string; since: string }[] = [];
if (existsSync(join(docsDir, 'degraded.json'))) { // written by sync-docs.sh when the refresh failed: {at, reason}
  const d = scrub(JSON.parse(readFileSync(join(docsDir, 'degraded.json'), 'utf8')));
  degraded.push({ feature: 'docs', reason: `the documentation could not be refreshed (${d.reason}); showing the last cached copy`, since: d.at });
}
if (status.builtins !== 'appended') {
  degraded.push({ feature: 'docs', reason: `the settings reference lacks the built-in settings (alr settings --builtins-doc: ${status.builtins})`, since: status.synced_at });
}

const mdFiles: string[] = [];
const assets: string[] = [];
const warnings: string[] = [];
// a file or directory NAME holding an e-mail address would publish it in a URL: such files are not published (reported;
// links to them then report as links to an unknown page)
const publishable = (r: string) => {
  if (scanEmails(r).length === 0) return true;
  warnings.push(`doc/${maskEmails(r, EMAIL_PLACEHOLDER)}: file name holds an e-mail address: not published`);
  return false;
};
(function walk(rel: string) {
  for (const e of readdirSync(join(docDir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(r);
    else if (!publishable(r)) continue;
    else if (e.name.endsWith('.md')) mdFiles.push(r);
    else assets.push(r);
  }
})('');
const slugs = mdFiles.map((f) => f.replace(/\.md$/, ''));
if (slugs.includes('index')) fail("doc/index.md would collide with the /docs/ index page");
for (const s of INDEX_ORDER) if (!slugs.includes(s)) fail(`doc/${s}.md (a section of the legacy /docs/ page) is missing from ${status.branch}`);

const sources = new Map(slugs.map((s) => [s, readFileSync(join(docDir, `${s}.md`), 'utf8')]));
const ctx = { pages: new Set(slugs), assets: new Set(assets) };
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
// warnings quote upstream URLs/fragments: addresses masked before they reach the log or docs.json
const uniqWarnings = [...new Set(warnings.map((w) => maskEmails(w, EMAIL_PLACEHOLDER)))].sort();
for (const w of uniqWarnings) say('warn', `WARNING ${w}`);
for (const d of degraded) say('warn', `DEGRADED ${d.feature}: ${d.reason} (since ${d.since})`);

const out = {
  source: { branch: status.branch, commit: status.commit, synced_at: status.synced_at, builtins: status.builtins },
  degraded,
  warnings: uniqWarnings,
  off_origin_images_replaced: imagesReplaced,
  index: { html: index.html, headings: index.headings.map(({ depth, id, text }) => ({ depth, id, text })) },
  pages: pages.map(({ links: _l, ...p }) => p),
  assets: [...assetsUsed].sort(),
};
// Last line of defence: the dist gate's detector on everything this step writes; any hit fails the build (address not printed)
const json = toJson(out);
if (emailHits(json).length) fail(`${emailHits(json).length} plaintext e-mail address(es) in docs.json (html, titles, TOC or warnings)`);
mkdirSync(join(outRoot, 'src/generated'), { recursive: true });
writeFileSync(join(outRoot, 'src/generated/docs.json'), json);
// ops alert file of build-data (runs first): the docs degradations join the same list, same shape
const degradedFile = join(outRoot, 'src/generated/degraded.json');
const ops = existsSync(degradedFile) ? JSON.parse(readFileSync(degradedFile, 'utf8')) : { degraded: [] };
const opsJson = toJson({ ...ops, degraded: [...ops.degraded.filter((d: { feature: string }) => d.feature !== 'docs'), ...degraded] });
if (emailHits(opsJson).length) fail(`${emailHits(opsJson).length} plaintext e-mail address(es) in degraded.json`);
writeFileSync(degradedFile, opsJson);
// meta.json (written by build-data) carries the same merged list, so the public status and the ops alert never disagree
const metaFile = join(outRoot, 'public/api/v1/meta.json');
if (existsSync(metaFile)) writeFileSync(metaFile, toJson({ ...JSON.parse(readFileSync(metaFile, 'utf8')), degraded: JSON.parse(opsJson).degraded }));

// Published files under /docs/ (public/docs): (1) non-md files a rendered page references (images), verbatim;
// (2) raw .md copies ONLY for URLs of tests/legacy-urls.txt (stable-URL invariant), with every e-mail address replaced.
// Every other raw .md is NOT published (the rendered .html pages carry the content).
const pub = join(outRoot, 'public/docs');
rmSync(pub, { recursive: true, force: true });
const publish = (rel: string, write: (to: string) => void) => { mkdirSync(dirname(join(pub, rel)), { recursive: true }); write(join(pub, rel)); };
for (const a of assetsUsed) publish(a, (to) => copyFileSync(join(docDir, a), to));
const raw = rawDocsInInventory(readFileSync(resolve(root, process.env.DOCS_INVENTORY ?? 'tests/legacy-urls.txt'), 'utf8')); // override: tests only
for (const m of raw) {
  if (!mdFiles.includes(m)) { say('warn', `WARNING legacy URL /docs/${m} has no source file in ${status.branch}`); continue; }
  const text = hideEmailsInRaw(readFileSync(join(docDir, m), 'utf8'), `${m.replace(/\.md$/, '')}.html`);
  if (emailHits(text).length) fail(`/docs/${m}: ${emailHits(text).length} plaintext e-mail address(es) left in the raw copy`);
  publish(m, (to) => writeFileSync(to, text));
}
say('log', `${pages.length} pages + index, ${index.headings.length} index anchors, ${assetsUsed.size} assets + ${raw.length} raw md published, ${uniqWarnings.length} warnings, ${degraded.length} degradations, ${status.branch} @ ${status.commit.slice(0, 12)}`);
