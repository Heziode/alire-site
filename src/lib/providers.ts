// Virtual crate names and their providers (pure: no generated data imported, so plain node tests load it). Used by the crate
// Dependencies tab (src/lib/crate-view.ts depStatus): a dependency on a name such as "gnat" is satisfied by the crates that provide it.

/** Lot F6 (pure part of crate-view.ts viaProvidesOf): the via-provides entry of crate `c` in dependents.json `via_provides`. A crate that
 * provides no name other than its own has none (groups [], total 0); one that provides a name and has no entry means the data step and
 * the page disagree: an error, never an empty section. */
export function viaProvidesFrom<V>(viaProvides: Record<string, V> | undefined, c: { name: string; provided?: { name: string }[] }): V | { groups: []; total: 0 } {
  const v = viaProvides?.[c.name];
  if (v) return v;
  if ((c.provided ?? []).every((p) => p.name === c.name)) return { groups: [], total: 0 };
  throw new Error(`dependents.json has no via_provides entry for "${c.name}", which provides a name: the data step and the page disagree`);
}

/** Virtual crate names (a `provides` of a release, a toolchain's `provides`, e.g. "gnat") -> the live crates that provide them, sorted. */
export function providersOf(all: any[]): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  const add = (n: string, by: string) => { if (n) (out.get(n) ?? out.set(n, new Set()).get(n)!).add(by); };
  for (const c of all) {
    for (const p of Array.isArray(c.provides) ? c.provides : []) if (typeof p === 'string') add(p.split(/[=<>^~\s]/)[0]!, c.name);
    for (const p of c.toolchain?.provides ?? []) if (typeof p === 'string') add(p, c.name);
  }
  return new Map([...out].map(([k, v]) => [k, [...v].sort()]));
}
