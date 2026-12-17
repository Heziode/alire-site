// Lot F3: the tree of DECLARED licenses of a release and of its transitive dependencies (docs/themes.md, "Licenses déclarées (lot F3)").
//
// Two steps, both pure and deterministic (no clock, no network, no `alr`):
//   1. Data step (scripts/build-data.mts): `buildLicenseGraph` resolves every dependency of every release of the frozen index ONCE into a
//      graph edge (src/generated/license-graph.json). Rule: for each dependency, the newest release of the index that satisfies its
//      constraint (Alire constraint semantics, `parseConstraint`), pre-releases included (as alr does), withdrawn releases
//      (`available = false`) never. This is NOT alr's joint resolution: every dependency is resolved on its own ("indicative resolution").
//      `case()` dependencies are kept as branches labelled by their condition (no platform is chosen); a name that no release satisfies
//      but that other crates `provide` (gnat) is a virtual node whose alternatives are its providers; a crate known only by an
//      `[[external]]` definition is an external node; anything else is an unresolved node with its reason.
//   2. Page step (src/lib/theme-data.ts): `licenseTree` expands the graph from one release, depth first, children in manifest order; a
//      release already shown in the tree is a reference to its first occurrence (`ref`, an anchor), never expanded twice (this also stops
//      cycles, flagged `cycle`).
//
// Licenses: each manifest entry is analysed as SPDX (spdx-expression-parse: parentheses, OR, AND, WITH kept with its license,
// -only / -or-later / + kept as written). "To verify" = no license, free text that is not SPDX, a LicenseRef- / DocumentRef- (no reviewed
// rule), an unknown exception, or a branch the resolver could not complete. No compatibility verdict is computed (OSADL is out of scope):
// `LicenseTree.assessment` is reserved for it and is always absent today.
import parse from 'spdx-expression-parse';
import type { Manifest } from './manifest.mts';
import { normalizeDependencies } from './deps.mts';
import { compareCore, compareVersions, parseVersion } from './semver.mts';
import { licenseList, licenseTokens, type LicenseToken } from '../../src/lib/license.ts';

// ---------------------------------------------------------------- constraints

/** A parsed Alire version constraint (Semantic_Versioning "extended version set"). */
export type Constraint =
  | { op: 'any' }
  | { op: '=' | '/=' | '>' | '>=' | '<' | '<=' | '^' | '~'; version: string }
  | { op: '&' | '|'; parts: Constraint[] };

const UNICODE: Record<string, string> = { '≥': '>=', '≤': '<=', '≠': '/=' };
const OPS = ['=', '/=', '>', '>=', '<', '<=', '^', '~'];

/**
 * Parse a constraint string: `*` / `any`, a bare version (= exact), the relationals `= /= > >= < <=` (and `≥ ≤ ≠`), caret `^` (same major,
 * not lower) and tilde `~` (same major and minor, not lower) with NO special case for 0.x (catalog-format-spec), `&` and `|` with
 * parentheses. `&` binds tighter than `|` when both appear at one level (Ada forbids the mix; the index has none). Null when not understood.
 */
export function parseConstraint(text: string): Constraint | null {
  const src = text.replace(/[≥≤≠]/g, (c) => UNICODE[c]!);
  const toks = src.match(/\s*(\(|\)|&|\||\/=|>=|<=|=|>|<|\^|~|[^\s()&|=<>^~]+)/g)?.map((t) => t.trim()) ?? [];
  if (toks.length === 0 || toks.join('') !== src.replace(/\s+/g, '')) return null; // empty, or something was skipped
  let i = 0;
  const peek = () => toks[i];
  const atom = (): Constraint | null => {
    const t = toks[i++];
    if (t === undefined) return null;
    if (t === '(') {
      const e = orExpr();
      if (!e || toks[i++] !== ')') return null;
      return e;
    }
    if (t === '*' || t.toLowerCase() === 'any') return { op: 'any' };
    let op = '=';
    let v = t;
    if (OPS.includes(t)) {
      op = t;
      v = toks[i++] ?? '';
    }
    if (parseVersion(v) === null) return null;
    return { op: op as '=', version: v };
  };
  const andExpr = (): Constraint | null => {
    const parts: Constraint[] = [];
    for (;;) {
      const a = atom();
      if (!a) return null;
      parts.push(a);
      if (peek() !== '&') break;
      i++;
    }
    return parts.length === 1 ? parts[0]! : { op: '&', parts };
  };
  function orExpr(): Constraint | null {
    const parts: Constraint[] = [];
    for (;;) {
      const a = andExpr();
      if (!a) return null;
      parts.push(a);
      if (peek() !== '|') break;
      i++;
    }
    return parts.length === 1 ? parts[0]! : { op: '|', parts };
  }
  const e = orExpr();
  return e && i === toks.length ? e : null;
}

/** True when `version` satisfies the constraint (semantic comparison: "1" = "1.0.0", build metadata ignored). */
export function satisfies(c: Constraint, version: string): boolean {
  if (c.op === 'any') return true;
  if (c.op === '&') return c.parts.every((p) => satisfies(p, version));
  if (c.op === '|') return c.parts.some((p) => satisfies(p, version));
  const v = parseVersion(version);
  const ref = parseVersion(c.version);
  if (!v || !ref) return false;
  const d = compareCore(version, c.version);
  switch (c.op) {
    case '=': return d === 0;
    case '/=': return d !== 0;
    case '>': return d > 0;
    case '>=': return d >= 0;
    case '<': return d < 0;
    case '<=': return d <= 0;
    case '^': return d >= 0 && v.nums[0] === ref.nums[0];
    case '~': return d >= 0 && v.nums[0] === ref.nums[0] && v.nums[1] === ref.nums[1];
  }
}

// ---------------------------------------------------------------- graph (data step)

export type Unresolved = 'bad-constraint' | 'no-match' | 'unknown-crate' | 'removed';
export type ProviderTarget = { kind: 'release'; crate: string; version: string } | { kind: 'external'; crate: string };
/** Where one dependency of a release leads. */
export type EdgeTarget =
  | { kind: 'release'; crate: string; version: string }
  | { kind: 'external'; crate: string }
  /** No release of that name satisfies the constraint, but crates provide it: each provider is an alternative (sorted by name). */
  | { kind: 'virtual'; providers: ProviderTarget[] }
  | { kind: 'unresolved'; reason: Unresolved };

export interface GraphEdge {
  name: string;
  /** The constraint as written in the manifest ("*" when absent). */
  constraint: string;
  /** AND-chain of case() branches; [] when unconditional. */
  condition: { on: string; is: string }[];
  target: EdgeTarget;
}

export interface LicenseGraph {
  /** `<crate>@<version>` -> the manifest's license entries and its resolved dependencies (manifest order). Withdrawn releases included. */
  releases: Record<string, { licenses: string[]; deps: GraphEdge[] }>;
  /** Crates with an `[[external]]` definition (the index declares no license for them). */
  externals: string[];
}

interface Rel { crate: string; version: string; provides: { name: string; version: string | null }[] }

/** Names a release `provides` ("gnat=13.1.0" -> gnat 13.1.0; "foo" -> foo at the provider's own version). */
function provided(v: unknown, own: string | null): { name: string; version: string | null }[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
  return list.filter((x): x is string => typeof x === 'string').map((p) => {
    const m = /^\s*([A-Za-z0-9_]+)\s*(?:=\s*(\S+))?\s*$/.exec(p);
    return m ? { name: m[1]!.toLowerCase(), version: m[2] ?? own } : { name: p.trim().toLowerCase(), version: null };
  });
}

/** Newest satisfying release, pre-releases included (as alr 2.1 does: it solves `gnat>=13` with gnat_native 16.2.0-pre0, tools/alr-oracle.mts). */
function pick(rels: Rel[], ok: (r: Rel) => boolean): Rel | null {
  return rels.filter(ok).reduce<Rel | null>((best, r) => (best === null || compareVersions(r.version, best.version) > 0 ? r : best), null);
}

const byName = (a: { crate: string }, b: { crate: string }) => (a.crate < b.crate ? -1 : a.crate > b.crate ? 1 : 0);

/**
 * Resolve every dependency of every release of the index once. `removed` = names of crates removed from the index (tombstones), for the
 * reason of an unresolved edge. Deterministic: releases in key order, edges in manifest order, providers by name.
 */
export function buildLicenseGraph(manifests: Manifest[], removed: Set<string> = new Set()): LicenseGraph {
  const byCrate = new Map<string, Rel[]>();
  const externals = new Map<string, string[]>(); // crate -> names its external definitions provide
  const all = new Map<string, Manifest>();
  for (const m of manifests) {
    if (m.external) {
      const ps = (Array.isArray(m.data.external) ? m.data.external : []).flatMap((e: any) => provided(e?.provides, null).map((p) => p.name));
      externals.set(m.crate, ps);
      continue;
    }
    all.set(`${m.crate}@${m.version}`, m);
    if (m.data.available === false) continue; // withdrawn: never selected (its own page still has its tree)
    const r: Rel = { crate: m.crate, version: m.version!, provides: provided(m.data.provides, m.version!) };
    (byCrate.get(m.crate) ?? byCrate.set(m.crate, []).get(m.crate)!).push(r);
  }
  const providers = new Map<string, Set<string>>(); // virtual name -> crates whose releases provide it
  for (const [crate, rels] of byCrate) for (const r of rels) for (const p of r.provides) if (p.name !== crate) (providers.get(p.name) ?? providers.set(p.name, new Set()).get(p.name)!).add(crate);
  const extProviders = new Map<string, string[]>();
  for (const [crate, ps] of externals) for (const p of ps) if (p !== crate) (extProviders.get(p) ?? extProviders.set(p, []).get(p)!).push(crate);

  const crateNames = new Set([...all.values()].map((m) => m.crate)); // withdrawn-only crates included: "no release satisfies"
  const memo = new Map<string, EdgeTarget>();
  const resolve = (written: string, constraint: string): EdgeTarget => {
    // crate names are case-insensitive for alr ("unixODBC" in simple_components resolves to the crate unixodbc; tools/alr-oracle.mts)
    const name = written.toLowerCase();
    const key = `${name}\u0000${constraint}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const c = parseConstraint(constraint);
    let t: EdgeTarget;
    if (c === null) t = { kind: 'unresolved', reason: 'bad-constraint' };
    else {
      const own = pick(byCrate.get(name) ?? [], (r) => satisfies(c, r.version));
      if (own) t = { kind: 'release', crate: own.crate, version: own.version };
      else {
        const alts: ProviderTarget[] = [];
        for (const p of providers.get(name) ?? []) {
          const r = pick(byCrate.get(p)!, (x) => x.provides.some((q) => q.name === name && q.version !== null && satisfies(c, q.version)));
          if (r) alts.push({ kind: 'release', crate: r.crate, version: r.version });
        }
        // an external provider has no version in the index: it is an alternative whatever the constraint (alr checks it on the system)
        for (const e of extProviders.get(name) ?? []) alts.push({ kind: 'external', crate: e });
        alts.sort(byName);
        if (alts.length > 0) t = { kind: 'virtual', providers: alts };
        else if (externals.has(name)) t = { kind: 'external', crate: name };
        else if (crateNames.has(name)) t = { kind: 'unresolved', reason: 'no-match' };
        else t = { kind: 'unresolved', reason: removed.has(name) ? 'removed' : 'unknown-crate' };
      }
    }
    memo.set(key, t);
    return t;
  };

  const releases: LicenseGraph['releases'] = {};
  for (const key of [...all.keys()].sort()) {
    const m = all.get(key)!;
    releases[key] = {
      licenses: licenseList(m.data.licenses),
      deps: normalizeDependencies(m.data['depends-on']).map((d): GraphEdge => {
        const nonString = d.version === null && d.raw !== undefined;
        const constraint = d.version ?? (nonString ? JSON.stringify(d.raw) : '*');
        return { name: d.name, constraint, condition: d.condition ?? [], target: nonString ? { kind: 'unresolved', reason: 'bad-constraint' } : resolve(d.name, constraint) };
      }),
    };
  }
  return { releases, externals: [...externals.keys()].sort() };
}

// ---------------------------------------------------------------- licenses

/** The parsed SPDX expression (spdx-expression-parse's tree). */
export type SpdxNode = { license: string; plus?: true; exception?: string } | { left: SpdxNode; conjunction: 'and' | 'or'; right: SpdxNode };

export interface LicenseEntry {
  /** The manifest entry as written. */
  text: string;
  /** Its parsed SPDX expression, or null when it is not SPDX. */
  spdx: SpdxNode | null;
  /** Display tokens with their links (src/lib/license.ts), null when not SPDX. */
  tokens: LicenseToken[] | null;
  /** The license terms of the expression: an id (with its `+`), or `<id> WITH <exception>` (indivisible); [] when not SPDX. */
  terms: string[];
  status: 'declared' | 'to-verify';
  /** Why it must be verified; null when declared. */
  reason: string | null;
}

const termsOf = (n: SpdxNode): string[] =>
  'license' in n ? [`${n.license}${n.plus ? '+' : ''}${n.exception ? ` WITH ${n.exception}` : ''}`] : [...termsOf(n.left), ...termsOf(n.right)];
const CUSTOM = /^(DocumentRef-[^:]+:)?LicenseRef-/;

/** Analyse one manifest license entry (point 3 of the study). */
export function analyseLicense(text: string): LicenseEntry {
  let spdx: SpdxNode | null = null;
  try { spdx = parse(text) as SpdxNode; } catch { spdx = null; }
  if (spdx === null) {
    // An expression that parses once its WITH clauses are removed is SPDX with an exception the list does not know.
    let unknownException = false;
    if (/\sWITH\s/i.test(text)) {
      try { parse(text.replace(/\s+WITH\s+[^\s()]+/gi, '')); unknownException = true; } catch { /* free text */ }
    }
    return {
      text, spdx: null, tokens: null, terms: [], status: 'to-verify',
      reason: unknownException ? 'Unknown license exception (not in the SPDX list)' : 'Not an SPDX expression (free text)',
    };
  }
  const t = termsOf(spdx);
  const ref = t.find((x) => CUSTOM.test(x));
  return {
    text, spdx, tokens: licenseTokens(text), terms: t,
    status: ref ? 'to-verify' : 'declared',
    reason: ref ? `Custom license reference ${ref} (no reviewed rule)` : null,
  };
}

// ---------------------------------------------------------------- tree (page step)

export type NodeStatus = 'declared' | 'to-verify' | 'unresolved' | 'external' | 'virtual';

export interface LicenseNode {
  /** Anchor id, unique in the tree (`<prefix>1`, `<prefix>2`… in depth-first order). */
  id: string;
  /** The crate (a virtual node: the virtual name; an unresolved node: the dependency name). */
  crate: string;
  /** The resolved version; null for virtual, external and unresolved nodes. */
  version: string | null;
  /** The constraint of the edge that leads here (null for the root and for a provider alternative). */
  constraint: string | null;
  /** The case() condition of that edge, as text ("os = linux and distribution = debian"); null when unconditional. */
  condition: string | null;
  /** The manifest's license entries, analysed; [] for virtual, external and unresolved nodes. */
  licenses: LicenseEntry[];
  status: NodeStatus;
  /** Why the node is not simply `declared`; null otherwise. */
  reason: string | null;
  /** Id of the first occurrence when this release (or external, or virtual node with the same providers) is already in the tree: the node
   * is then not expanded; null otherwise. */
  ref: string | null;
  /** True when that first occurrence is an ancestor (a dependency cycle). */
  cycle: boolean;
  children: LicenseNode[];
}

export interface LicenseSummaryEntry {
  /** A license term (`MIT`, `GPL-3.0-or-later WITH GCC-exception-3.1`), a non-SPDX text as written, or NO_LICENSE. */
  license: string;
  /** Number of distinct releases of the tree that declare it (references counted once). */
  count: number;
  status: 'declared' | 'to-verify';
}

export interface LicenseTree {
  root: LicenseNode;
  /** Distinct licenses of the distinct releases of the tree (alternatives and case() branches included), most frequent first, then A-Z. */
  licenses: LicenseSummaryEntry[];
  /** Distinct nodes to verify: releases whose license is to verify, external and unresolved nodes (references counted once). */
  toVerify: number;
  /** Distinct releases, external and unresolved nodes (references and virtual nodes excluded). */
  nodes: number;
  /** Longest chain of dependencies below the root (0 = no dependency). */
  depth: number;
  /** True when at least one node lies under a case() branch. */
  conditional: boolean;
  /**
   * Reserved for a future compatibility assessment (OSADL matrix, pending an agreement): ALWAYS absent today. When added it will carry
   * the scenario (license of distribution), the verdict per node with its justification (matrix cell, date) and the conditions.
   */
  assessment?: never;
}

export const NO_LICENSE = 'No license declared';

const REASON: Record<Unresolved, (name: string, c: string) => string> = {
  'bad-constraint': (_n, c) => `Constraint not understood: ${c}`,
  'no-match': (n, c) => `No release of ${n} in the index satisfies ${c}`,
  'unknown-crate': (n) => `${n} is not a crate of the index`,
  removed: (n) => `${n} was removed from the index`,
};

/**
 * Expand the graph from `<crate>@<version>`. Throws when that release is not in the graph (the data step and the page disagree).
 * `idPrefix` makes the anchors unique when two trees share a page.
 */
export function licenseTree(graph: LicenseGraph, crate: string, version: string, idPrefix = 'lic-'): LicenseTree {
  const rootKey = `${crate}@${version}`;
  if (!graph.releases[rootKey]) throw new Error(`license-graph.json has no release ${rootKey}: the data step and the page disagree`);
  let n = 0;
  const first = new Map<string, string>(); // release key or ext:<name> -> id of its first node
  const counted = new Map<string, LicenseNode>(); // distinct nodes, for the aggregate
  let depth = 0;
  let conditional = false;
  const condText = (c: { on: string; is: string }[]) => (c.length ? c.map((x) => `${x.on} = ${x.is}`).join(' and ') : null);

  function releaseNode(key: string, rcrate: string, rversion: string, constraint: string | null, condition: string | null, path: Set<string>, level: number): LicenseNode {
    const id = `${idPrefix}${++n}`;
    const rec = graph.releases[key];
    const licenses = (rec?.licenses ?? []).map(analyseLicense);
    const bad = licenses.find((l) => l.status === 'to-verify');
    const node: LicenseNode = {
      id, crate: rcrate, version: rversion, constraint, condition, licenses,
      status: licenses.length === 0 || bad ? 'to-verify' : 'declared',
      reason: licenses.length === 0 ? 'No license in the manifest' : bad ? bad.reason : null,
      ref: null, cycle: false, children: [],
    };
    const seen = first.get(key);
    if (seen) { node.ref = seen; node.cycle = path.has(key); return node; }
    first.set(key, id);
    counted.set(key, node);
    depth = Math.max(depth, level);
    if (!rec) return node;
    const inner = new Set(path).add(key);
    for (const e of rec.deps) node.children.push(edgeNode(e, inner, level + 1));
    return node;
  }

  function externalNode(name: string, constraint: string | null, condition: string | null, level: number): LicenseNode {
    const node: LicenseNode = {
      id: `${idPrefix}${++n}`, crate: name, version: null, constraint, condition, licenses: [], status: 'external',
      reason: 'Found on the system (external definition): the index declares no license for it', ref: null, cycle: false, children: [],
    };
    const key = `ext:${name}`;
    const seen = first.get(key);
    if (seen) { node.ref = seen; return node; }
    first.set(key, node.id);
    counted.set(key, node);
    depth = Math.max(depth, level);
    return node;
  }

  function edgeNode(e: GraphEdge, path: Set<string>, level: number): LicenseNode {
    const condition = condText(e.condition);
    if (condition) conditional = true;
    const t = e.target;
    if (t.kind === 'release') return releaseNode(`${t.crate}@${t.version}`, t.crate, t.version, e.constraint, condition, path, level);
    if (t.kind === 'external') return externalNode(t.crate, e.constraint, condition, level);
    if (t.kind === 'virtual') {
      const node: LicenseNode = {
        id: `${idPrefix}${++n}`, crate: e.name, version: null, constraint: e.constraint, condition, licenses: [], status: 'virtual',
        reason: `Virtual crate: provided by any one of ${t.providers.length} crate${t.providers.length === 1 ? '' : 's'} (alternatives below)`,
        ref: null, cycle: false, children: [],
      };
      depth = Math.max(depth, level);
      // the same alternatives already listed (another constraint on gnat that selects the same providers): a reference, not 8 more lines
      const vkey = `virtual:${e.name}:${t.providers.map((p) => (p.kind === 'release' ? `${p.crate}@${p.version}` : `ext:${p.crate}`)).join(',')}`;
      const seen = first.get(vkey);
      if (seen) {
        node.ref = seen;
        node.reason = `Virtual crate: the same ${t.providers.length} provider${t.providers.length === 1 ? '' : 's'} as above`;
        return node;
      }
      first.set(vkey, node.id);
      for (const p of t.providers) {
        node.children.push(p.kind === 'release'
          ? releaseNode(`${p.crate}@${p.version}`, p.crate, p.version, null, null, path, level + 1)
          : externalNode(p.crate, null, null, level + 1));
      }
      return node;
    }
    const node: LicenseNode = {
      id: `${idPrefix}${++n}`, crate: e.name, version: null, constraint: e.constraint, condition, licenses: [], status: 'unresolved',
      reason: REASON[t.reason](e.name, e.constraint), ref: null, cycle: false, children: [],
    };
    counted.set(`unresolved:${node.id}`, node);
    depth = Math.max(depth, level);
    return node;
  }

  const root = releaseNode(rootKey, crate, version, null, null, new Set(), 0);

  const tally = new Map<string, LicenseSummaryEntry>();
  const add = (license: string, status: LicenseSummaryEntry['status']) => {
    const x = tally.get(license) ?? tally.set(license, { license, count: 0, status }).get(license)!;
    x.count++;
    if (status === 'to-verify') x.status = 'to-verify';
  };
  let toVerify = 0;
  for (const node of counted.values()) {
    if (node.status !== 'declared') toVerify++;
    if (node.version === null) continue; // external, unresolved: no manifest license
    if (node.licenses.length === 0) { add(NO_LICENSE, 'to-verify'); continue; }
    const mine = new Map<string, LicenseSummaryEntry['status']>();
    for (const l of node.licenses) {
      if (l.spdx === null) mine.set(l.text, 'to-verify');
      else for (const t of l.terms) mine.set(t, CUSTOM.test(t) ? 'to-verify' : mine.get(t) ?? 'declared');
    }
    for (const [lic, st] of mine) add(lic, st);
  }
  const licenses = [...tally.values()].sort((a, b) => b.count - a.count || (a.license < b.license ? -1 : a.license > b.license ? 1 : 0));
  return { root, licenses, toVerify, nodes: counted.size, depth, conditional };
}

/** The license terms a release node adds to the tree's tally (same rule as licenseTree): its SPDX terms, its free text, or NO_LICENSE. */
export function ownLicenseTerms(n: LicenseNode): string[] {
  if (n.licenses.length === 0) return [NO_LICENSE];
  return [...new Set(n.licenses.flatMap((l) => (l.spdx === null ? [l.text] : l.terms)))];
}

/** Lot T2 (each fact once on the README page): the licenses of the DEPENDENCIES only = the tree's tally without the root release's own
 * contribution (the root release is one distinct release of the tally: one less for each of its terms; an entry left at 0 is dropped).
 * Order and statuses are the tally's. The Licenses tab keeps the whole tally. */
export function dependencyLicenses(t: LicenseTree): LicenseSummaryEntry[] {
  const own = new Set(ownLicenseTerms(t.root));
  return t.licenses.map((l) => (own.has(l.license) ? { ...l, count: l.count - 1 } : l)).filter((l) => l.count > 0);
}
