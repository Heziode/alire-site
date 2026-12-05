// Pagination helpers shared by the static pages (Astro) and the search island (Svelte). Erasable TS only.
export const PAGE_SIZE = 50;

export const totalPages = (count: number): number => Math.max(1, Math.ceil(count / PAGE_SIZE));

/** Any junk (NaN, <1, fractional) becomes 1; beyond the end clamps to the last page. */
export function clampPage(page: number, total: number): number {
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(Math.floor(page), total);
}

export type PageItem = { kind: 'page'; n: number } | { kind: 'gap' };

/** 1 … current-1 current current+1 … last  (always first and last; gaps only where pages are skipped). */
export function pageItems(current: number, total: number): PageItem[] {
  const keep = new Set<number>([1, total]);
  for (let n = current - 1; n <= current + 1; n++) if (n >= 1 && n <= total) keep.add(n);
  const out: PageItem[] = [];
  let prev = 0;
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - prev === 2) out.push({ kind: 'page', n: prev + 1 }); // a one-page hole is shown, not elided
    else if (n - prev > 2) out.push({ kind: 'gap' });
    out.push({ kind: 'page', n });
    prev = n;
  }
  return out;
}
