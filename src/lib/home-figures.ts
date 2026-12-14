// Figures of the home page shared by its blocks (components/home/*.astro): the exact counts and the five figure tiles, read from
// src/generated/home.json (scripts/lib/home.mts). Pure: no clock, no I/O. Labels and hrefs are the socle's; a theme only chooses where
// they are shown (layout.home.sections, layout.home.hero).
import type { HomeFacts } from '../../scripts/lib/home.mts';
import { compactCount } from './format';

/** Exact counts (facet chips, tooltips, table): deterministic, locale-pinned (SPEC-DIGEST §7). */
export const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** The exact count is a tooltip only when the tile shows a rounded one (UX audit H1): "870" needs no title repeating "870 crates". */
export const exact = (n: number, what: string) => (compactCount(n) !== fmt(n) ? `${fmt(n)} ${what}` : undefined);

/** A link to /crates.html filtered by `s` (a query: `sort:new`, `#spark`, `is:embedded`…). `r` = root prefix. */
export const searchHref = (r: string, s: string) => `${r}crates.html?q=${encodeURIComponent(s)}`;

export interface FigureTile { stat: string; href: string; figure: string; title?: string; label: string }

/** The five tiles of the index figures (the stats block, and the figures panel of `layout.home.hero: 'split'`). */
export function figureTiles(home: HomeFacts, r: string): FigureTile[] {
  return [
    { stat: 'crates', href: `${r}crates.html`, figure: compactCount(home.crates), title: exact(home.crates, 'crates'), label: 'crates' },
    { stat: 'releases', href: searchHref(r, 'sort:new'), figure: compactCount(home.releases), title: exact(home.releases, 'releases'), label: 'releases' },
    { stat: 'spark', href: searchHref(r, '#spark'), figure: `${home.spark_pct.toFixed(1)}%`, label: `of crates tagged #spark (${fmt(home.spark)})` },
    { stat: 'embedded', href: searchHref(r, 'is:embedded'), figure: compactCount(home.embedded), title: exact(home.embedded, 'Embedded crates'), label: 'Embedded crates' },
    { stat: 'spark-embedded', href: `${r}crates.html?q=${encodeURIComponent('#spark #embedded')}`, figure: compactCount(home.spark_embedded), title: exact(home.spark_embedded, 'SPARK + Embedded crates'), label: 'SPARK + Embedded crates' },
  ];
}
