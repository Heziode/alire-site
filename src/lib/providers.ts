// Virtual crate names and their providers (pure: no generated data imported, so plain node tests load it). Used by the crate
// Dependencies tab (src/lib/crate-view.ts depStatus): a dependency on a name such as "gnat" is satisfied by the crates that provide it.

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
