// CDC A8 / A15 (MAJ 2026-12-14): the home page splits the index's releases in two lists. A NEW crate is a crate whose first release
// is in the index; an UPDATE is any later release of a crate already there. Both are dated facts (the release date of releases.json),
// never a health or popularity signal.
// B1b-3: "first" is decided from the COMPLETE history of a crate (prerelease and unavailable releases included), and only then are the
// candidates filtered for display (a stable, available, dated release). A crate with an undated release in its history cannot be
// dated as new, so none of its releases is listed as a new crate: its displayable releases are updates.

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

const isDated = (r: ReleaseLite) => !!r.date && Number.isFinite(Date.parse(r.date));
/** What the home page may show: a stable, available release with a valid date. */
const displayable = (r: ReleaseLite) => isDated(r) && !r.prerelease && r.available !== false;
const dated = (r: ReleaseLite): DatedRelease => ({ name: r.crate, version: r.version, date: r.date! });

/** The newest first (by date), then by name, then by version: a deterministic order for the same input. */
const newestFirst = (a: DatedRelease, b: DatedRelease) =>
  Date.parse(b.date) - Date.parse(a.date) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.version < b.version ? -1 : a.version > b.version ? 1 : 0);

/** The earlier of two dated releases (a tie: the smaller version string, so the result does not depend on the input order). */
const earlier = (a: ReleaseLite, b: ReleaseLite) => {
  const d = Date.parse(a.date!) - Date.parse(b.date!);
  return d < 0 || (d === 0 && a.version <= b.version) ? a : b;
};

/** `limit` newest new crates (their first release, when it is displayable) and `limit` newest updates (any other displayable release). */
export function splitReleases(releases: readonly ReleaseLite[], limit = 8): { newCrates: DatedRelease[]; updates: DatedRelease[] } {
  const history = new Map<string, ReleaseLite[]>();
  for (const r of releases) {
    const h = history.get(r.crate);
    if (h) h.push(r);
    else history.set(r.crate, [r]);
  }
  const newCrates: DatedRelease[] = [];
  const updates: DatedRelease[] = [];
  for (const rs of history.values()) {
    // the first release of the complete history; none when a release of the crate is undated (it may be the earlier one)
    const first = rs.every(isDated) ? rs.reduce(earlier) : null;
    if (first && displayable(first)) newCrates.push(dated(first));
    for (const r of rs) if (r !== first && displayable(r)) updates.push(dated(r));
  }
  return { newCrates: newCrates.sort(newestFirst).slice(0, limit), updates: updates.sort(newestFirst).slice(0, limit) };
}
