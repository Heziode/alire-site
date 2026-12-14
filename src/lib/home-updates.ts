// CDC A8 / A15 (MAJ 2026-12-14): the home page splits the index's releases in two lists. A NEW crate is a crate whose first release
// is in the index; an UPDATE is any later release of a crate already there. Both are dated facts (the release date of releases.json),
// never a health or popularity signal. Pre-releases and unavailable releases are left out; releases without a valid date too.

export interface ReleaseLite {
  crate: string;
  version: string;
  date: string | null;
  prerelease?: boolean;
  available?: boolean;
}

export interface DatedRelease {
  name: string;
  version: string;
  date: string;
}

/** The newest first (by date), then by name, then by version: a deterministic order for the same input. */
const newestFirst = (a: DatedRelease, b: DatedRelease) =>
  Date.parse(b.date) - Date.parse(a.date) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.version < b.version ? -1 : a.version > b.version ? 1 : 0);

/** `limit` newest new crates (their first release) and `limit` newest updates (any later release of an existing crate). */
export function splitReleases(releases: readonly ReleaseLite[], limit = 8): { newCrates: DatedRelease[]; updates: DatedRelease[] } {
  const usable = releases.filter((r) => r.date && !r.prerelease && r.available !== false && Number.isFinite(Date.parse(r.date)));
  const first = new Map<string, ReleaseLite>();
  for (const r of usable) {
    const f = first.get(r.crate);
    if (!f || Date.parse(r.date!) < Date.parse(f.date!)) first.set(r.crate, r);
  }
  const dated = (r: ReleaseLite): DatedRelease => ({ name: r.crate, version: r.version, date: r.date! });
  const newCrates = [...first.values()].map(dated).sort(newestFirst).slice(0, limit);
  const updates = usable.filter((r) => first.get(r.crate) !== r).map(dated).sort(newestFirst).slice(0, limit);
  return { newCrates, updates };
}
