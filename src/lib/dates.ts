// Release-date presentation (SPEC-DIGEST section 1/2). Pure, deterministic (UTC date text, no locale, no "now").
// Erasable TS only: tested directly by node:test.

/** Releases first added before this day carry the 2019/2020 mass-import date, not a real publication date. */
export const MIGRATION_CUTOFF = '2020-09-01';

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
