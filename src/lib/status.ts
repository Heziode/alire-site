// Presentation of /status.html. Pure and deterministic: every figure is a difference between two INPUT timestamps of the
// build (a snapshot's own time, the instant the build attempted the fetch), never the build clock or "now" (D15, D-J9).
// Erasable TS only: tested directly by node:test.
import { humanUtc } from './pending.ts';

export type PendingSourceName = 'api' | 'cache' | 'previous' | 'none';

/** Where the pending-submissions snapshot of this build came from (scripts/lib/pending.mts PendingSource). */
export const PENDING_SOURCE_TEXT: Record<PendingSourceName, string> = {
  api: 'Live: fetched from the GitHub API during this build',
  cache: 'Last good snapshot kept from an earlier build (the GitHub API was unavailable)',
  previous: 'Snapshot of the previous deployment (the GitHub API was unavailable)',
  none: 'Unavailable: no usable snapshot',
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * Whole-unit age between two RFC 3339 UTC instants, `from` <= `to`: "less than 1 min", "N min" (< 1 h), "N h" (< 48 h),
 * "N d". Floors, so an age is never overstated. Throws RangeError on an invalid instant or when `from` is after `to`
 * (a source dated in the future of the fetch is a data bug; the validators upstream reject it, this never hides it).
 */
export function ageBetween(from: string, to: string): string {
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new RangeError(`invalid timestamps ${JSON.stringify([from, to])}`);
  const ms = b - a;
  if (ms < 0) throw new RangeError(`timestamp ${JSON.stringify(from)} is after ${JSON.stringify(to)}`);
  if (ms < MIN) return 'less than 1 min';
  if (ms < HOUR) return `${Math.floor(ms / MIN)} min`;
  if (ms < 2 * DAY) return `${Math.floor(ms / HOUR)} h`;
  return `${Math.floor(ms / DAY)} d`;
}

export interface SourceRow {
  name: string;
  /** one plain-language sentence */
  state: string;
  /** the data's own date (RFC 3339 UTC or null when none) */
  dataAt: string | null;
  /** age of the data at the moment of the fetch, null when not applicable */
  age: string | null;
}

export interface PendingInput {
  snapshot: { snapshot_at: string } | null;
  status: { ok: boolean; source: PendingSourceName };
  checked_at: string;
}
export interface InstallInput {
  status: 'ok' | 'cached' | 'unavailable';
  as_of: string | null;
}

/** Pending snapshot: its own time, and how old it already was when this build attempted the fetch. */
export function pendingRow(p: PendingInput): SourceRow {
  const name = 'Pending submissions';
  const state = PENDING_SOURCE_TEXT[p.status.source];
  if (!p.snapshot) return { name, state, dataAt: null, age: null };
  return { name, state, dataAt: p.snapshot.snapshot_at, age: ageBetween(p.snapshot.snapshot_at, p.checked_at) };
}

/**
 * alr releases: "ok" = fetched live by this build (data date = the fetch instant `checked_at`, the same instant as the
 * pending fetch); "cached" = last good copy dated `as_of`; "unavailable" = none
 * (`as_of` is then only a DATE, the day of the attempt, so no age is derived).
 */
export function installRow(i: InstallInput, checkedAt: string): SourceRow {
  const name = 'alr releases';
  if (i.status === 'unavailable') return { name, state: 'Unavailable: the GitHub releases API could not be read and no earlier copy exists', dataAt: null, age: null };
  if (i.status === 'cached') {
    if (i.as_of === null) throw new RangeError('cached install data without as_of');
    return { name, state: 'Last good copy kept from an earlier build (the GitHub API was unavailable)', dataAt: i.as_of, age: ageBetween(i.as_of, checkedAt) };
  }
  return { name, state: 'Live: fetched from the GitHub API during this build', dataAt: checkedAt, age: ageBetween(checkedAt, checkedAt) };
}

export const dateText = (iso: string | null) => (iso === null ? 'none' : humanUtc(iso));
