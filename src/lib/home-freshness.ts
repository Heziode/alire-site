// B3-3: the freshness of the data in the split hero's figures panel (components/home/HomeAside.astro): the index sync, the copy of the
// CI results and the site build, each with its status. Pure functions, unit-tested (tests/unit/home-freshness.test.mts).
// Inputs (build time, read-only): built_at and index_synced_at from src/generated/freshness.json, the CI snapshot and its source from
// src/generated/ci-meta.json (scripts/lib/crate-ci.mts: CiSource = 'sync' | 'cache' | 'none').

export type CiSource = 'sync' | 'cache' | 'none';

export interface Freshness {
  /** When this site was built (RFC 3339 UTC). */
  builtAt: string;
  /** When the index was synchronised, or null when it was not. */
  indexSyncedAt: string | null;
  /** When the CI results were copied (their snapshot), or null when there are none. */
  ciSnapshotAt: string | null;
  /** Where the CI results come from: a fresh copy, the last copy kept, or none. */
  ciSource: CiSource;
}

export type FreshnessStatus = 'synced' | 'unsynced' | 'copied' | 'kept copy' | 'no data' | 'built';

export interface FreshnessRow {
  label: string;
  at: string | null;
  status: FreshnessStatus;
}

/** What each status means, in the panel's legend. Only the statuses present in the rows are listed. */
export const STATUS_TEXT: Record<FreshnessStatus, string> = {
  synced: 'index synchronised',
  unsynced: 'index not synchronised',
  copied: 'CI results copied from the last run',
  'kept copy': 'CI results: the last copy is kept',
  'no data': 'no CI results',
  built: 'site built at this time',
};

/** The three rows of the panel, in reading order. */
export function freshnessRows(f: Freshness): FreshnessRow[] {
  const ci: FreshnessStatus = f.ciSource === 'sync' ? 'copied' : f.ciSource === 'cache' ? 'kept copy' : 'no data';
  return [
    { label: 'Index synchronised', at: f.indexSyncedAt, status: f.indexSyncedAt ? 'synced' : 'unsynced' },
    { label: 'CI results copied', at: f.ciSnapshotAt, status: ci },
    { label: 'Site built', at: f.builtAt, status: 'built' },
  ];
}

/** The legend: one entry per status that a row has, in the order of first appearance, without repeats. */
export function presentStatuses(rows: FreshnessRow[]): { status: FreshnessStatus; text: string }[] {
  const seen = new Set<FreshnessStatus>();
  const out: { status: FreshnessStatus; text: string }[] = [];
  for (const r of rows) {
    if (seen.has(r.status)) continue;
    seen.add(r.status);
    out.push({ status: r.status, text: STATUS_TEXT[r.status] });
  }
  return out;
}
