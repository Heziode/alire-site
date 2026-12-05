// Presentation of /status.html. Pure and deterministic: every figure is a difference between two INPUT timestamps of the
// build (a snapshot's own time, the instant the build attempted the fetch), never the build clock or "now" (D15, D-J9).
// Erasable TS only: tested directly by node:test.
import { humanUtc } from './pending.ts';
import { isIsoSeconds } from './dates.ts';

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
 * "N d". Floors, so an age is never overstated. Throws RangeError on an invalid instant (not a real YYYY-MM-DDTHH:MM:SSZ
 * calendar instant: isIsoSeconds, so 2026-02-30 is rejected, never normalized to March 2) or when `from` is after `to`
 * (a source dated in the future of the fetch is a data bug; the validators upstream reject it, this never hides it).
 */
export function ageBetween(from: string, to: string): string {
  if (!isIsoSeconds(from) || !isIsoSeconds(to)) throw new RangeError(`invalid timestamps ${JSON.stringify([from, to])}`);
  const a = Date.parse(from);
  const b = Date.parse(to);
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

export const AGE_UNAVAILABLE = 'unavailable (date invalid or in the future)';

/**
 * A data source row never throws: a bad date is a property of that source, shown as such, and must not fail the build.
 * An invalid `dataAt` (not a real calendar instant, e.g. 2026-02-30T00:00:00Z) is not displayed (null) and has age
 * AGE_UNAVAILABLE; a valid one in the future of `fetchedAt`, or an invalid `fetchedAt`, keeps its date with age
 * AGE_UNAVAILABLE (ageBetween's RangeError).
 */
function dated(name: string, state: string, dataAt: string | null, fetchedAt: string): SourceRow {
  if (dataAt === null) return { name, state, dataAt: null, age: null };
  if (!isIsoSeconds(dataAt)) return { name, state, dataAt: null, age: AGE_UNAVAILABLE };
  try { return { name, state, dataAt, age: ageBetween(dataAt, fetchedAt) }; } catch (e) {
    if (e instanceof RangeError) return { name, state, dataAt, age: AGE_UNAVAILABLE };
    throw e;
  }
}

/** Alire index: the head commit's date and how old it was when this build fetched (the instant of the external fetches). */
export function indexRow(branch: string, headCommitAt: string, fetchedAt: string): SourceRow {
  return dated('Alire index', `Branch ${branch}; the sync time is in the footer of this page`, headCommitAt, fetchedAt);
}

/** Pending snapshot: its own time, and how old it already was when this build attempted the fetch. */
export function pendingRow(p: PendingInput): SourceRow {
  return dated('Pending submissions', PENDING_SOURCE_TEXT[p.status.source], p.snapshot ? p.snapshot.snapshot_at : null, p.checked_at);
}

/**
 * alr releases: "ok" = fetched live by this build (data date = the fetch instant `checked_at`, the same instant as the
 * pending fetch); "cached" = last good copy dated `as_of` (a missing or bad date shows as unavailable); "unavailable" =
 * none (`as_of` is then only a DATE, the day of the attempt, so no age is derived).
 */
export function installRow(i: InstallInput, checkedAt: string): SourceRow {
  const name = 'alr releases';
  if (i.status === 'unavailable') return { name, state: 'Unavailable: the GitHub releases API could not be read and no earlier copy exists', dataAt: null, age: null };
  if (i.status === 'cached') return i.as_of === null
    ? { name, state: 'Last good copy kept from an earlier build (the GitHub API was unavailable)', dataAt: null, age: AGE_UNAVAILABLE }
    : dated(name, 'Last good copy kept from an earlier build (the GitHub API was unavailable)', i.as_of, checkedAt);
  return dated(name, 'Live: fetched from the GitHub API during this build', checkedAt, checkedAt);
}

export const dateText = (iso: string | null) => (iso === null ? 'none' : humanUtc(iso));

export interface CrateCiInput {
  snapshot_at: string | null;
  source: 'sync' | 'cache' | 'none';
}

/**
 * Crate-CI results: the snapshot date is the commit date of the results branch head (its own time), age = how old that
 * snapshot was when this build fetched. "cache" = last good copy of an earlier build; "none" = no data at all.
 */
export function crateCiRow(c: CrateCiInput, checkedAt: string): SourceRow {
  const name = 'Crate CI results';
  if (c.source === 'none' || c.snapshot_at === null) return { name, state: 'Unavailable: this build has no successful sync of the results branch of alire-crates-ci and no earlier copy exists; pages show no CI data', dataAt: null, age: null };
  if (c.source === 'cache') return dated(name, 'Last good copy kept from an earlier build (this build has no successful sync of the results branch)', c.snapshot_at, checkedAt);
  return dated(name, 'Results branch of alire-crates-ci as of the sync of this build (unsigned, published by crate-CI)', c.snapshot_at, checkedAt);
}
