// Pure manifest diff between two consecutive releases of one crate. Input: the parsed manifest tables
// (Manifest.data). Output is plain JSON (stored in src/generated/releases.json, rendered by the release page).
import { normalizeDependencies, type Dependency } from './deps.mts';

/** Keys never reported as "changed": `version` differs by definition; `depends-on` has its own structured diff. */
const SKIP = new Set(['version', 'depends-on']);

export interface KeyChange { key: string; from: unknown; to: unknown }
export interface DependencyChange {
  name: string;
  condition: { on: string; is: string }[];
  /** Constraint text: the version string, or the canonical JSON of a non-string (raw) constraint. */
  from: string;
  to: string;
}
export interface ManifestDiff {
  /** Manifest keys present only in the newer release (sorted, code-point order). */
  added: string[];
  /** Manifest keys present only in the older release. */
  removed: string[];
  /** Keys present in both with a different value (deep comparison). */
  changed: KeyChange[];
  /** The values of the `added` keys (`to`) and of the `removed` keys (`from`), so that a page can show them. */
  values: { from: Record<string, unknown>; to: Record<string, unknown> };
  dependencies: {
    added: Dependency[];
    removed: Dependency[];
    /** Same (name, condition) in both, different constraint. */
    changed: DependencyChange[];
  };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** JSON with object keys sorted at every level: equal values give equal text, whatever the key order. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort(cmp).map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** What a dependency constraint reads as: its string, or the canonical (sorted-key) JSON of a non-string value. */
export const constraintText = (d: Dependency): string => (d.raw !== undefined ? canonicalJson(d.raw) : d.version ?? '');
const depId = (d: Dependency) => canonicalJson([d.name, d.condition ?? []]);
// A constraint is its string, or the raw non-string value (normalizeDependencies keeps it in `raw`).
const depConstraint = (d: Dependency) => canonicalJson(d.raw !== undefined ? { raw: d.raw } : { version: d.version });

export function diffDependencies(prev: unknown, cur: unknown): ManifestDiff['dependencies'] {
  const index = (raw: unknown) => {
    const m = new Map<string, Dependency>();
    for (const d of normalizeDependencies(raw)) m.set(depId(d), d); // a duplicate (name, condition) keeps the last, as TOML would
    return m;
  };
  const a = index(prev), b = index(cur);
  const order = (x: Dependency, y: Dependency) => cmp(x.name, y.name) || cmp(canonicalJson(x.condition ?? []), canonicalJson(y.condition ?? []));
  const added = [...b].filter(([k]) => !a.has(k)).map(([, d]) => d).sort(order);
  const removed = [...a].filter(([k]) => !b.has(k)).map(([, d]) => d).sort(order);
  const changed: (DependencyChange & { _k: Dependency })[] = [];
  for (const [k, d] of b) {
    const o = a.get(k);
    if (o && depConstraint(o) !== depConstraint(d)) changed.push({ name: d.name, condition: d.condition ?? [], from: constraintText(o), to: constraintText(d), _k: d });
  }
  changed.sort((x, y) => order(x._k, y._k));
  return { added, removed, changed: changed.map(({ _k, ...c }) => c) };
}

export function diffManifests(prev: Record<string, unknown>, cur: Record<string, unknown>): ManifestDiff {
  const keys = (o: Record<string, unknown>) => Object.keys(o).filter((k) => !SKIP.has(k));
  const pk = new Set(keys(prev)), ck = new Set(keys(cur));
  const changed: KeyChange[] = [];
  for (const k of [...ck].filter((x) => pk.has(x)).sort(cmp)) {
    if (canonicalJson(prev[k]) !== canonicalJson(cur[k])) changed.push({ key: k, from: prev[k], to: cur[k] });
  }
  const added = [...ck].filter((k) => !pk.has(k)).sort(cmp), removed = [...pk].filter((k) => !ck.has(k)).sort(cmp);
  return {
    added,
    removed,
    changed,
    values: { from: Object.fromEntries(removed.map((k) => [k, prev[k]])), to: Object.fromEntries(added.map((k) => [k, cur[k]])) },
    dependencies: diffDependencies(prev['depends-on'], cur['depends-on']),
  };
}

export const isEmptyDiff = (d: ManifestDiff): boolean =>
  d.added.length + d.removed.length + d.changed.length + d.dependencies.added.length + d.dependencies.removed.length + d.dependencies.changed.length === 0;
