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

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const WITH_OFFSET = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})([+-])(?:[01]\d|2[0-3]):[0-5]\d$/;

/**
 * Tooltip (`title`) text of a <time datetime=v>: the absolute UTC instant, e.g. "2026-12-05 10:00:00 UTC" (seconds
 * instants), "2026-12-05 08:00:00 UTC" for the same instant written with an offset (2026-12-05T09:00:00+01:00, the form of the
 * index's git dates), or "2026-12-05 (UTC date)" for a bare day. Total: any other value gets no tooltip (null).
 * The one source of every date tooltip (components/Time.astro); deterministic, no clock, no locale.
 */
export function utcTitle(v: string | null | undefined): string | null {
  if (isIsoSeconds(v)) return `${v.slice(0, 10)} ${v.slice(11, 19)} UTC`;
  const m = typeof v === 'string' ? WITH_OFFSET.exec(v) : null;
  if (m && isIsoSeconds(`${m[1]}Z`)) return new Date(Date.parse(v)).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'; // local fields checked above: Date.parse alone would normalize 02-30
  if (typeof v === 'string' && DATE_ONLY.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v) return `${v} (UTC date)`;
  return null;
}

/** The <time> attributes shared by every date on the site (datetime + absolute tooltip). */
export function timeAttrs(iso: string): { datetime: string; title?: string } {
  const title = utcTitle(iso);
  return title === null ? { datetime: iso } : { datetime: iso, title };
}
