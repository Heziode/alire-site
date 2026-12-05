// Presentation of the pending snapshot (port of the P4 template's case tables). Pure; unit-tested.
export const STALE_AFTER_MS = 6 * 60 * 60 * 1000;
export const KIND_TEXT: Record<string, string> = { 'new-crate': 'New crate', 'new-version': 'New version', modification: 'Modification' };
export const STATE_TEXT: Record<string, string> = {
  draft: 'Draft — mark it ready for review',
  running: 'Index CI is building it on Linux, macOS and Windows',
  cooling: 'Eligible for auto-merge; merges about 1 h after the last change',
  'auto-merge-pending': 'Auto-merge pending',
  review: 'Waiting for a reviewer',
  'changes-requested': 'Vetoed / changes requested',
};
export const UNKNOWN_STATE_TEXT = 'State not recognised — see the PR';
/** state text without the failed-state suffix; "failed" is composed in the page from platforms + job link. */
export const stateText = (state: string) => (Object.hasOwn(STATE_TEXT, state) ? STATE_TEXT[state]! : UNKNOWN_STATE_TEXT);
/**
 * Server-side staleness (P4 template: site.time − snapshot_at > 6 h). `checkedAt` is the instant the build attempted
 * the fetch, an input like snapshot_at: equal to it for a live snapshot (never stale), later for a cached/deployed
 * fallback (stale once that snapshot is more than 6 h older than the attempt). Strict ">" as in P4.
 */
export const staleAt = (snapshotAt: string, checkedAt: string) => {
  const age = Date.parse(checkedAt) - Date.parse(snapshotAt);
  if (!Number.isFinite(age)) throw new RangeError(`invalid timestamps ${JSON.stringify([snapshotAt, checkedAt])}`);
  return age > STALE_AFTER_MS;
};
/** "2026-12-04 12:00 UTC" from an RFC 3339 UTC second timestamp. */
export const humanUtc = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
