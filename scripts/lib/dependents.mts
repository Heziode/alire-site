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

/** Plain-words method, emitted in dependents.json and shown on every crate page (src/components/crate/UsedBy.astro). */
export const DEPENDENTS_METHOD =
  'Direct dependents of the latest release: crates whose latest release declares a dependency on this crate, ' +
  'whatever the version constraint, and including conditional dependencies (every case() branch counts). Older releases are ignored. ' +
  'Transitive dependents: crates that reach this crate through any chain of such dependencies, direct ones included. ' +
  'A crate is never listed as its own dependent. Removed crates and virtual crates (such as gnat) are not in the index and link nothing.';
