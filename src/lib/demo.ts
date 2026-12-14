// Demo mode of the theme vote sub-sites (ALIRE_DEMO=1, docs/themes.md, CDC G15). Off (production, every normal build): every helper
// below returns exactly what the pages printed before themes existed, and DEMO_NAMES is null.
// On: only the crates of data/demo-crates.toml get pages; the data step is unchanged (counts, lists, Used by and the search index stay
// those of the whole registry), and a link to any other crate goes to the current site, marked "→ current site" (DemoMark.astro).
import crates from '../generated/crates.json';
import { demoEnabled } from '../../scripts/lib/theme-env.mjs';
import { currentSiteUrl, readDemoSet, DEMO_SET_FILE } from '../../scripts/lib/demo-set.mjs';

export const DEMO: boolean = demoEnabled();
const set: Set<string> | null = DEMO ? readDemoSet() : null;
if (set) {
  const live = new Set((crates as { name: string }[]).map((c) => c.name));
  const missing = [...set].filter((n) => !live.has(n));
  if (missing.length > 0) throw new Error(`[demo] ${DEMO_SET_FILE}: not live crates of this index: ${missing.join(', ')}`);
}
/** The current site's URL (https, trailing slash); '' when the demo is off. */
export const CURRENT_SITE: string = DEMO ? currentSiteUrl() : '';
/** The demo crate names (for the search island), or null when the demo is off. */
export const DEMO_NAMES: string[] | null = set ? [...set] : null;

/** True when this build renders the crate's pages (always, when the demo is off). */
export const inDemo = (name: string): boolean => !set || set.has(name);
/** True when a link to this crate leaves for the current site (demo on, crate outside the set). */
export const offDemo = (name: string): boolean => !inDemo(name);
/** The routes of a crate-keyed getStaticPaths, restricted to the demo set when the demo is on. */
export const demoPaths = <T>(paths: T[], name: (p: T) => string): T[] => (set ? paths.filter((p) => set.has(name(p))) : paths);

const enc = encodeURIComponent;
/** The README page of a crate: relative (root prefix `r`) when this build renders it, else on the current site. */
export const crateHref = (r: string, name: string): string => `${inDemo(name) ? r : CURRENT_SITE}crates/${enc(name)}.html`;
/** A release page, same rule (CDC C8: every version link has a destination). */
export const releaseHref = (r: string, name: string, version: string): string => `${inDemo(name) ? r : CURRENT_SITE}crates/${enc(name)}/${version}.html`;
