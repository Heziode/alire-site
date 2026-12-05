// Release-date presentation (SPEC-DIGEST section 1/2). Pure, deterministic (UTC date text, no locale, no "now").
// Erasable TS only: tested directly by node:test.

/** Releases first added before this day carry the 2019/2020 mass-import date, not a real publication date. */
export const MIGRATION_CUTOFF = '2020-09-01';

const ISO_SECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/**
 * Total (never throws): a real RFC 3339 UTC instant with seconds (YYYY-MM-DDTHH:MM:SSZ), i.e. it matches the pattern,
 * parses AND round-trips to the same text. Date.parse alone normalizes impossible dates (2026-02-30 -> March 2), so the
 * round trip is what rejects 2026-02-30, 2025-02-29, 25:00 or 99-99. The one shared check for every such date.
 */
export function isIsoSeconds(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO_SECONDS.test(v)) return false;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).toISOString().replace('.000Z', 'Z') === v;
}

export type ReleaseDate =
  | { kind: 'unknown'; text: string; iso: null }
  | { kind: 'migration'; text: string; iso: string }
  | { kind: 'date'; text: string; iso: string };

export function releaseDate(addedOn: string | null): ReleaseDate {
  if (addedOn === null) return { kind: 'unknown', text: 'date unknown (before indexed history)', iso: null };
  const day = addedOn.slice(0, 10);
  if (day < MIGRATION_CUTOFF) return { kind: 'migration', text: 'before Sep 2020 (index migration)', iso: addedOn };
  return { kind: 'date', text: day, iso: addedOn };
}
