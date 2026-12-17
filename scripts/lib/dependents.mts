// "Used by": direct and transitive dependents over the latest-release dependency graph.
// Definition (also stated on the crate page and in docs/data-model.md, keep the three in step):
//  - only the LATEST release of each crate is read (`CrateRecord.dependencies`); older releases are ignored;
//  - a dependency counts whatever its version constraint and whatever case() branch declares it (conditional = counted);
//  - direct(Y)     = crates X != Y whose latest release declares Y;
//  - transitive(Y) = closure of direct over that graph, i.e. every X != Y reaching Y through any chain; includes direct(Y);
//  - a crate is never its own dependent (self-dependency and cycles through Y do not list Y under Y);
//  - only live crates are nodes: names that are not in the index (removed crates, virtual crates such as `gnat`)
//    get no entry, and a dependency on them links nothing.
import type { CrateRecord } from './model.mts';
import { satisfies } from './semver.mts';

export interface Dependents {
  /** Sorted by name (code point order), never contains the crate itself. */
  direct: string[];
  /** Sorted by name; superset of `direct`, never contains the crate itself. */
  transitive: string[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** `deps` maps every live crate to the names its latest release depends on (unknown names allowed). */
export function computeDependents(deps: Map<string, string[]>): Map<string, Dependents> {
  const rev = new Map<string, Set<string>>();
  for (const name of deps.keys()) rev.set(name, new Set());
  for (const [name, ds] of deps) {
    for (const d of ds) if (d !== name) rev.get(d)?.add(name); // unknown d: no node, no edge
  }
  const out = new Map<string, Dependents>();
  for (const name of [...deps.keys()].sort(cmp)) {
    const direct = [...rev.get(name)!].sort(cmp);
    const seen = new Set<string>(direct);
    const stack = [...direct];
    while (stack.length > 0) {
      for (const n of rev.get(stack.pop()!)!) {
        if (n !== name && !seen.has(n)) { seen.add(n); stack.push(n); }
      }
    }
    out.set(name, { direct, transitive: [...seen].sort(cmp) });
  }
  return out;
}

export function buildDependents(crates: Pick<CrateRecord, 'name' | 'dependencies'>[]): Map<string, Dependents> {
  return computeDependents(new Map(crates.map((c) => [c.name, c.dependencies.map((d) => d.name)])));
}

/** Lot F6: the crates that depend on one name N the crate provides (`provides`), grouped by N. */
export interface ViaProvidesGroup {
  /** The provided name (gnat, florist, a0b_timer_platform...). */
  name: string;
  /** Versions of `name` the crate's releases declare, newest first; [] = none declared (gnat_external): constraints are not checked. */
  versions: string[];
  /** Crates whose latest release depends on `name` and whose constraint is met by a provided version or cannot be checked.
   *  Sorted, never the crate itself, never a direct dependent of the crate (listed once, under Direct). */
  dependents: string[];
  /** The subset of `dependents` whose constraint could not be checked (no declared version, unparsable constraint), sorted. */
  unchecked: string[];
  /** Crates depending on `name` with a constraint that NO provided version meets: listed apart, never counted. Sorted by name. */
  unmet: { name: string; constraint: string }[];
}
export interface ViaProvides {
  /** One group per provided name, sorted by name (a name nobody depends on has a group with empty lists). */
  groups: ViaProvidesGroup[];
  /** Distinct crates over every group's `dependents` (a crate depending on two provided names counts once). */
  total: number;
}

type ProvCrate = Pick<CrateRecord, 'name' | 'dependencies' | 'provided'>;

/**
 * Dependents via provides (lot F6), over the same latest-release graph as computeDependents. For a crate P and each name N it
 * provides (CrateRecord.provided, N != P): the crates X != P whose latest release declares N, in any case() branch, that are not
 * already direct dependents of P. X's constraint on N is met when some version of N that P declares satisfies it (semver.mts
 * satisfies); with several declarations of N in X (case() branches), one met declaration is enough. Checked only when P declares
 * versions of N and the constraint parses; otherwise X is listed and marked unchecked. A constraint no declared version meets
 * moves X to `unmet` (shown apart, not counted). Only crates that provide something get an entry.
 */
export function buildViaProvides(crates: ProvCrate[], direct: Map<string, Dependents>): Map<string, ViaProvides> {
  const consumers = new Map<string, Map<string, (string | null)[]>>(); // N -> X -> declared constraints on N
  for (const x of crates) {
    for (const d of x.dependencies) {
      const byX = consumers.get(d.name) ?? consumers.set(d.name, new Map()).get(d.name)!;
      (byX.get(x.name) ?? byX.set(x.name, []).get(x.name)!).push(d.version);
    }
  }
  const out = new Map<string, ViaProvides>();
  for (const p of [...crates].sort((a, b) => cmp(a.name, b.name))) {
    if (p.provided.length === 0) continue;
    const isDirect = new Set(direct.get(p.name)?.direct ?? []);
    const groups: ViaProvidesGroup[] = [];
    for (const { name, versions } of p.provided) {
      if (name === p.name) continue;
      const g: ViaProvidesGroup = { name, versions, dependents: [], unchecked: [], unmet: [] };
      for (const [x, cs] of [...(consumers.get(name) ?? [])].sort((a, b) => cmp(a[0], b[0]))) {
        if (x === p.name || isDirect.has(x)) continue;
        const r = cs.map((c) => (c === null || versions.length === 0 ? null : versions.some((v) => satisfies(v, c) === true) ? true
          : versions.every((v) => satisfies(v, c) === false) ? false : null));
        if (r.includes(true)) g.dependents.push(x);
        else if (r.every((v) => v === false)) {
          const uniq = [...new Set(cs as string[])];
          g.unmet.push({ name: x, constraint: uniq.length === 1 ? uniq[0]! : uniq.map((c) => `(${c})`).join(' | ') });
        } else { g.dependents.push(x); g.unchecked.push(x); }
      }
      groups.push(g);
    }
    out.set(p.name, { groups, total: new Set(groups.flatMap((g) => g.dependents)).size });
  }
  return out;
}

/** Plain-words rule of the "Via provides" section (dependents.json `via_provides_method`, shown above the section). */
export const VIA_PROVIDES_METHOD =
  'Dependents via provides: crates whose latest release depends on a name this crate provides (its provides field, e.g. ' +
  'gnat=13.2.1), in any case() branch, when a version this crate declares for that name meets their constraint. They are ' +
  'listed per provided name, apart from the direct dependents and not counted in them; a crate that is already a direct ' +
  'dependent is not repeated. When this crate declares no version for the name, constraints are not checked and the crates ' +
  'are marked so. Crates whose constraint no provided version meets are listed separately and not counted.';

/** Plain-words method, emitted in dependents.json and shown on every crate page (src/components/crate/UsedBy.astro). */
export const DEPENDENTS_METHOD =
  'Direct dependents of the latest release: crates whose latest release declares a dependency on this crate, ' +
  'whatever the version constraint, and including conditional dependencies (every case() branch counts). Older releases are ignored. ' +
  'Transitive dependents: crates that reach this crate through any chain of such dependencies, direct ones included. ' +
  'A crate is never listed as its own dependent. Removed crates and virtual crates (such as gnat) are not in the index and link nothing.';
