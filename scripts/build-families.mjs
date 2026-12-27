#!/usr/bin/env node
// Theme 20 · the production site of every family, one after the other (docs/themes.md, "Building one family site"). For each family:
// `npm run build` with ALIRE_THEME=20-daisy and ALIRE_FAMILY=<NN-slug> (its own incremental cache), under the heavy-job lock; the output is
// moved to <out>/<NN-slug>/, checked (below), then deleted unless --keep. The summary goes to stdout and to <out>/summary.txt.
//
// node scripts/build-families.mjs [--out <dir>] [--cache <dir>] [--only <NN-slug,...>] [--keep]
//   --out    where the summary and the kept outputs go (default /tmp/alire-family-dist)
//   --cache  the cache root of the builds; each family adds its own suffix (scripts/lib/astro-cache-dir.mjs) (default /tmp/alire-family-cache/astro)
//   --only   a subset of the families
//   --keep   keep each family's output in <out>/<NN-slug>/
// Checks per family: the build's exit code; the page count and the file count (Cloudflare Pages takes at most 20 000 files per deployment:
// FAIL above it, WARN above 19 000); the family's skin on index.html (data-skin, data-skin-light); no lab marker in any file name or file;
// no plaintext e-mail address in any page (emailHits, scripts/lib/emails.mts); no duplicate id on index.html, crates.html and crates/hal.html.
// Exit 0 only when every family built and passed. The worktree's baked.css is left as the default family's (the committed one).
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import { DEFAULT_FAMILY, familyIds } from './lib/theme-env.mjs';
import { emailHits } from './lib/emails.mts';
import { bakedCss } from '../src/themes/20-daisy/bake.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LOCK = '/tmp/alire-heavy.lockdir';
const FILE_WARN = 19000;
const FILE_LIMIT = 20000;
const LAB_MARKERS = ['LabMount', 'Lab.svelte', 'dz-lab', 'dzlab', 'ALIRE_LAB'];
const SAMPLE_PAGES = ['index.html', 'crates.html', 'crates/hal.html'];

function args(argv) {
  const o = { out: '/tmp/alire-family-dist', cache: '/tmp/alire-family-cache/astro', only: null, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--keep') o.keep = true;
    else if (a === '--out' || a === '--cache' || a === '--only') {
      const v = argv[++i];
      if (!v) throw new Error(`${a} needs a value`);
      if (a === '--only') o.only = v.split(',').map((s) => s.trim()).filter(Boolean);
      else o[a.slice(2)] = v;
    } else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The heavy-job lock: a directory, created by mkdir (the repo's protocol for builds that must not overlap). */
async function acquireLock() {
  for (;;) {
    try {
      mkdirSync(LOCK);
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      await sleep(20000);
    }
  }
}
const releaseLock = () => { try { rmdirSync(LOCK); } catch { /* not held */ } };
process.on('SIGINT', () => { releaseLock(); process.exit(130); });
process.on('SIGTERM', () => { releaseLock(); process.exit(143); });

function walk(dir, base = dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push({ path: p, rel: relative(base, p) });
  }
  return out;
}

const dirBytes = (files) => files.reduce((n, f) => n + statSync(f.path).size, 0);

/** The ids that occur more than once on a page (parse5: attributes of every element). */
function duplicateIds(html) {
  const seen = new Map();
  const visit = (node) => {
    for (const a of node.attrs ?? []) if (a.name === 'id') seen.set(a.value, (seen.get(a.value) ?? 0) + 1);
    for (const c of node.childNodes ?? []) visit(c);
    if (node.content) visit(node.content);
  };
  visit(parse(html));
  return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
}

/** The family's skin: the `skin` of its themes (alire/<NN>.ts). */
function skinOf(family) {
  const src = readFileSync(join(ROOT, 'src/themes/20-daisy/alire', `${family}.ts`), 'utf8');
  const m = src.match(/"skin":\s*"([^"]+)"/);
  if (!m) throw new Error(`no skin in alire/${family}.ts`);
  return m[1];
}

function check(family, outDir, exit) {
  const files = walk(outDir);
  const htmls = files.filter((f) => f.rel.endsWith('.html'));
  const problems = [];
  const index = existsSync(join(outDir, 'index.html')) ? readFileSync(join(outDir, 'index.html'), 'utf8') : '';
  const skin = skinOf(family);
  const skinOk = index.includes(`data-skin="${skin}"`) && index.includes(`data-skin-light="${skin}"`);
  if (!skinOk) problems.push(`skin ${skin} not on index.html`);
  const labFiles = new Set(files.filter((f) => LAB_MARKERS.some((m) => f.rel.includes(m))).map((f) => f.rel));
  for (const f of files) {
    if (labFiles.has(f.rel) || !/\.(html|js|css|json|txt|xml|svg|md)$/.test(f.rel)) continue;
    const text = readFileSync(f.path, 'utf8');
    if (LAB_MARKERS.some((m) => text.includes(m))) labFiles.add(f.rel);
  }
  if (labFiles.size) problems.push(`lab marker in ${labFiles.size} file(s)`);
  let emails = 0;
  for (const f of htmls) emails += emailHits(readFileSync(f.path, 'utf8')).length;
  if (emails) problems.push(`${emails} plaintext e-mail address(es)`);
  const dups = [];
  for (const p of SAMPLE_PAGES) {
    if (!existsSync(join(outDir, p))) { problems.push(`sample page ${p} missing`); continue; }
    for (const id of duplicateIds(readFileSync(join(outDir, p), 'utf8'))) dups.push(`${p}#${id}`);
  }
  if (dups.length) problems.push(`duplicate ids: ${dups.slice(0, 3).join(', ')}`);
  if (files.length > FILE_LIMIT) problems.push(`${files.length} files > ${FILE_LIMIT} (Cloudflare Pages)`);
  if (exit !== 0) problems.push(`build exit ${exit}`);
  return {
    pages: htmls.length,
    files: files.length,
    mb: dirBytes(files) / 1048576,
    fileFlag: files.length > FILE_LIMIT ? 'FAIL' : files.length > FILE_WARN ? 'WARN' : 'ok',
    skin,
    skinOk,
    labHits: labFiles.size,
    emails,
    dups: dups.length,
    problems,
  };
}

function table(rows) {
  const head = ['family', 'exit', 'secs', 'pages', 'files', 'MB', 'files<=19k', 'skin', 'lab', 'email', 'dupIds', 'verdict'];
  const lines = rows.map((r) => [
    r.family, String(r.exit), String(r.secs), r.pages ?? '-', r.files ?? '-', r.mb?.toFixed(0) ?? '-', r.fileFlag ?? '-',
    r.skinOk === undefined ? '-' : r.skinOk ? r.skin : `NO ${r.skin}`, r.labHits ?? '-', r.emails ?? '-', r.dups ?? '-', r.verdict,
  ]);
  const all = [head, ...lines];
  const w = head.map((_, i) => Math.max(...all.map((l) => String(l[i]).length)));
  return all.map((l) => l.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd()).join('\n');
}

async function main() {
  const o = args(process.argv.slice(2));
  const known = familyIds();
  const families = o.only ?? known;
  for (const f of families) if (!known.includes(f)) throw new Error(`--only: ${f} is not a family (${known.join(', ')})`);
  mkdirSync(o.out, { recursive: true });
  const rows = [];
  try {
    for (const family of families) {
      const outDir = join(o.out, family);
      const log = join(o.out, `${family}.build.log`);
      rmSync(outDir, { recursive: true, force: true });
      await acquireLock();
      const started = Date.now();
      let exit = 1;
      try {
        rmSync(join(ROOT, 'dist'), { recursive: true, force: true });
        const fd = openSync(log, 'w');
        const env = { ...process.env, ALIRE_THEME: '20-daisy', ALIRE_FAMILY: family, ALIRE_ASTRO_CACHE_DIR: o.cache };
        delete env.ALIRE_LAB;
        const r = spawnSync('npm', ['run', 'build'], { cwd: ROOT, env, stdio: ['ignore', fd, fd] });
        closeSync(fd);
        exit = r.status ?? 1;
      } finally {
        releaseLock();
      }
      const secs = Math.round((Date.now() - started) / 1000);
      const built = join(ROOT, 'dist');
      if (!existsSync(built)) {
        rows.push({ family, exit, secs, verdict: 'FAIL' });
        console.error(`[${family}] no dist (log: ${log})`);
        continue;
      }
      renameSync(built, outDir);
      const c = check(family, outDir, exit);
      rows.push({ family, exit, secs, ...c, verdict: c.problems.length === 0 ? 'OK' : 'FAIL' });
      if (c.problems.length) console.error(`[${family}] FAIL: ${c.problems.join('; ')}`);
      if (!o.keep) rmSync(outDir, { recursive: true, force: true });
    }
  } finally {
    // The worktree's baked.css is the default family's again (the committed content), whatever the last family was.
    writeFileSync(join(ROOT, 'src/themes/20-daisy/baked.css'), bakedCss(DEFAULT_FAMILY));
  }
  const okCount = rows.filter((r) => r.verdict === 'OK').length;
  const summary = `${table(rows)}\n\n${okCount}/${rows.length} families OK (ALIRE_THEME=20-daisy, production, no lab)${o.keep ? `; outputs kept in ${o.out}` : ''}`;
  writeFileSync(join(o.out, 'summary.txt'), `${summary}\n`);
  console.log(summary);
  process.exitCode = rows.length > 0 && okCount === rows.length ? 0 : 1;
}

main().catch((e) => {
  releaseLock();
  console.error(e.message ?? e);
  process.exitCode = 1;
});
