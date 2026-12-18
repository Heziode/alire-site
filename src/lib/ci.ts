// Crate-CI signals (results branch of alire-project/alire-crates-ci): status vocabulary, staleness and the matrix model.
// Pure and deterministic: every age is a difference between a cell's own date and the SNAPSHOT date of the data (the commit
// date of the results branch), never the build clock or "now" (D15). Erasable TS only: tested directly by node:test.
import { isIsoSeconds } from './dates.ts';

/** The `status:` values crate-CI writes (observed on the branch, docs/data-model.md "Crate-CI results"). Anything else is skipped at parse time. */
export type CiStatus = 'success' | 'failing' | 'missing-dependencies' | 'unavailable' | 'untested' | 'alr-error' | 'internal-ci-error';
export type CiGroup = 'pass' | 'fail' | 'unsupported' | 'error' | 'untested';

/** label = the text always shown; glyph = decorative (aria-hidden), so status never rests on colour alone. */
export const CI_STATUS: Record<CiStatus, { label: string; glyph: string; group: CiGroup }> = {
  success: { label: 'Pass', glyph: '✓', group: 'pass' },
  failing: { label: 'Fail', glyph: '✗', group: 'fail' },
  'missing-dependencies': { label: 'Missing dependencies', glyph: '◇', group: 'unsupported' },
  unavailable: { label: 'Unavailable on this platform', glyph: '◇', group: 'unsupported' },
  'alr-error': { label: 'alr error', glyph: '!', group: 'error' },
  'internal-ci-error': { label: 'CI error', glyph: '!', group: 'error' },
  untested: { label: 'Not tested', glyph: '○', group: 'untested' },
};
export const isCiStatus = (v: unknown): v is CiStatus => typeof v === 'string' && Object.hasOwn(CI_STATUS, v);

/** A result older than this many days BEFORE THE SNAPSHOT DATE is "no recent data". Exactly 90 days old still counts as recent. */
export const STALE_AFTER_DAYS = 90;
const DAY = 86_400_000;

/** [gnat, os (platform), distro, status, tested-at RFC 3339 UTC seconds | null] (null only for `untested`). The compact form of generated/ci.json. */
/** H-B: the 6th element is the run URL of the result (option b), present only when the data carries one (ci-links.ts validRunUrl). */
export type CiCell = [gnat: string, os: string, distro: string, status: CiStatus, at: string | null, runUrl?: string];

/** True when the cell holds a real result (not "untested") dated more than STALE_AFTER_DAYS before the snapshot. Total: an invalid date is stale. */
export function isStale(at: string | null, snapshotAt: string): boolean {
  if (at === null) return false;
  if (!isIsoSeconds(at) || !isIsoSeconds(snapshotAt)) return true;
  return Date.parse(snapshotAt) - Date.parse(at) > STALE_AFTER_DAYS * DAY;
}

/** A recent result: tested, dated, and not stale. */
export const isFresh = (c: CiCell, snapshotAt: string): boolean => c[3] !== 'untested' && c[4] !== null && !isStale(c[4], snapshotAt);

/** Dotted-number order ("10.3.2" < "13.1.0" < "14.2.1"); non-numeric parts sort after numbers, then by code point. Never locale dependent. */
export function compareDotted(a: string, b: string): number {
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) { const d = Number(x) - Number(y); if (d !== 0) return d < 0 ? -1 : 1; continue; }
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface MatrixRow { os: string; distro: string; cells: (CiCell | null)[] }
export interface Matrix { gnats: string[]; rows: MatrixRow[] }

/** Columns = GNAT versions (ascending), rows = (OS, distro) sorted by OS then distro; a missing combination is null. Only combinations that have data appear. */
export function buildMatrix(cells: readonly CiCell[]): Matrix {
  const gnats = [...new Set(cells.map((c) => c[0]))].sort(compareDotted);
  const col = new Map(gnats.map((g, i) => [g, i]));
  const rows = new Map<string, MatrixRow>();
  for (const c of cells) {
    const key = `${c[1]}\u0000${c[2]}`;
    let row = rows.get(key);
    if (!row) { row = { os: c[1], distro: c[2], cells: gnats.map(() => null) }; rows.set(key, row); }
    row.cells[col.get(c[0])!] ??= c;
  }
  return { gnats, rows: [...rows.values()].sort((a, b) => cmp(a.os, b.os) || cmp(a.distro, b.distro)) };
}

export interface CiSummary {
  /** recent results by group */
  pass: number; fail: number; unsupported: number; error: number;
  /** tested, but older than STALE_AFTER_DAYS before the snapshot */
  stale: number;
  untested: number;
  /** recent results: pass + fail + unsupported + error */
  recent: number;
}

export function summarize(cells: readonly CiCell[], snapshotAt: string): CiSummary {
  const s: CiSummary = { pass: 0, fail: 0, unsupported: 0, error: 0, stale: 0, untested: 0, recent: 0 };
  for (const c of cells) {
    if (c[3] === 'untested') { s.untested++; continue; }
    if (!isFresh(c, snapshotAt)) { s.stale++; continue; }
    const g = CI_STATUS[c[3]].group as 'pass' | 'fail' | 'unsupported' | 'error';
    s[g]++;
    s.recent++;
  }
  return s;
}

/**
 * Why a release has no recent data, as a sentence tail (leading space) or '' when it has no result at all. Callers only use it when
 * there is no recent result: dated results older than the threshold and "never tested" entries are different facts.
 */
export function noRecentDetail(s: CiSummary | null, detail: 'below' | 'link'): string {
  if (s === null || s.stale + s.untested === 0) return '';
  const end = detail === 'below' ? ' (shown below for reference).' : ';';
  if (s.stale > 0 && s.untested > 0) return ` Its dated results are older than ${STALE_AFTER_DAYS} days before the snapshot, and its other entries are "${CI_STATUS.untested.label}" (crate-CI has not run them yet)${end}`;
  if (s.stale > 0) return ` Its results are older than ${STALE_AFTER_DAYS} days before the snapshot${end}`;
  return ` It has only "${CI_STATUS.untested.label}" entries (crate-CI has not run it yet)${end}`;
}

/** One sentence for the crate page; callers only call it when `recent > 0`. */
export function summaryText(s: CiSummary): string {
  const parts = [`${s.pass} pass`, `${s.fail} fail`];
  if (s.unsupported > 0) parts.push(`${s.unsupported} missing dependencies or unavailable`);
  if (s.error > 0) parts.push(`${s.error} CI or alr error${s.error === 1 ? '' : 's'}`);
  const tail = s.stale > 0 ? `; ${s.stale} older than ${STALE_AFTER_DAYS} days (no recent data)` : '';
  return `${parts.join(', ')} across ${s.recent} recent result${s.recent === 1 ? '' : 's'}${tail}`;
}

/** Shown with every matrix and summary, and as `notice` in the JSON (T4-4). */
export const CI_MENTION = 'Results are unsigned, published by crate-CI (github.com/alire-project/alire-crates-ci); this site copies them as they are and does not verify them.';
export const CI_CAVEAT = 'A failing cell can be an environment problem (runner, network, distribution package) and not a defect of the crate: read it as a hint, not a verdict.';
