// Demo mode (ALIRE_DEMO=1, docs/themes.md): the crate set of data/demo-crates.toml and the URL of the current site that every other
// crate links to. Read by src/lib/demo.ts (pages) and src/integrations/theme-demo.mjs (post-build pruning).
import { readFileSync } from 'node:fs';
import { parse } from 'smol-toml';

export const DEMO_SET_FILE = 'data/demo-crates.toml';
// 25 since lot B5-7 (the shared capture crate `tzif` joined the set; the other 24 cases are unchanged).
export const DEMO_SIZE = 25;
// The current site (not the demo's own URL: SITE_URL keeps its meaning). Default: the project's GitHub Pages site (RUNBOOK 7b).
export const DEFAULT_CURRENT_SITE_URL = 'https://heziode.github.io/alire-site/';

/** The demo crate names, in file order. Throws on a malformed file, a duplicate or a count other than DEMO_SIZE. */
export function readDemoSet(file = DEMO_SET_FILE) {
  const doc = parse(readFileSync(file, 'utf8'));
  const names = [];
  for (const [role, list] of Object.entries(doc)) {
    if (!Array.isArray(list) || !list.every((n) => typeof n === 'string')) throw new Error(`[demo] ${file}: "${role}" must be an array of crate names`);
    names.push(...list);
  }
  const set = new Set(names);
  if (set.size !== names.length) throw new Error(`[demo] ${file}: a crate is listed twice`);
  if (set.size !== DEMO_SIZE) throw new Error(`[demo] ${file}: ${set.size} crates, expected ${DEMO_SIZE}`);
  return set;
}

/** ALIRE_DEMO_CURRENT_URL (https, trailing slash), else DEFAULT_CURRENT_SITE_URL. */
export function currentSiteUrl(env = process.env) {
  const v = env.ALIRE_DEMO_CURRENT_URL || DEFAULT_CURRENT_SITE_URL;
  if (!/^https:\/\/[^\s?#]+\/$/.test(v)) throw new Error(`[demo] ALIRE_DEMO_CURRENT_URL=${JSON.stringify(v)}: an https URL ending with "/" is required`);
  return v;
}
