// Lot L: alerts on the declared-license tree of a release (docs/themes.md, "Alertes de licences (lot L)"). Pure and deterministic: no clock,
// no network. Input: a LicenseTree (scripts/lib/license-tree.mts) and the OSADL export read from data/osadl/ (tools/fetch-osadl.mjs).
//
// Level 1 (no OSADL): when the ROOT license is permissive (PERMISSIVE_LICENSES below, or BSD-*) and an INCORPORATED component carries a
// strong copyleft license (GPL-*, AGPL-*, without a WITH exception), the release gets an alert with the path root -> ... -> component.
// Weak copyleft (LGPL, MPL, EPL, CDDL, EUPL, OSL) and any `WITH` exception are listed as "conditions", not alerts.
// SPDX logic: OR = a choice (an alert needs every branch to be strong copyleft), AND = all (one strong term is enough), WITH = an
// indivisible pair (a WITH exception is never a strong alert).
//
// Level 2 (OSADL): the distribution license is each alternative of the ROOT expression (its OR leaves); a root that is an AND, or is
// not a single SPDX identifier, has no distribution option. For a distribution D, each incorporated node gets a verdict from the
// matrix row D: yes (Yes or Same), no (No), conditional (Check dependency), unknown (anything else, a missing cell, a LicenseRef, a
// non-SPDX or absent license, an external or unresolved node). A node's entries are AND-ed; OR inside an expression takes the best
// branch. Release verdict: `compatible` when some D makes EVERY incorporated node yes (a complete solution); `incompatible` when EVERY D
// has at least one node that is `no` (refusal for each possible choice); otherwise `check`.
//
// Excluded from both levels: toolchain and build tools (TOOL_CRATES: the compiler's virtual crate gnat and its providers, gprbuild and
// the other GNAT tools). A tool is not incorporated in the program. The GCC Runtime Library Exception is not an alert (its help text says so).
import type { LicenseEntry, LicenseNode, LicenseTree, SpdxNode } from './license-tree.mts';

export type Verdict = 'yes' | 'no' | 'conditional' | 'unknown';
const RANK: Record<Verdict, number> = { no: 0, unknown: 1, conditional: 2, yes: 3 };
const worst = (a: Verdict, b: Verdict): Verdict => (RANK[a] <= RANK[b] ? a : b);
const best = (a: Verdict, b: Verdict): Verdict => (RANK[a] >= RANK[b] ? a : b);

/**
 * Crates that are tools, not incorporated in the program: the compiler's virtual crate `gnat`, the GNAT toolchains (`gnat_native`,
 * `gnat_external`, cross toolchains `gnat_<target>_elf`), and the GNAT and build tools `gnatprove`, `gnatcov`, `gprbuild`, `alr`. A closed
 * rule, reviewed by hand: `gnatcoll*`, `libgpr`… are libraries and stay judged. A new tool crate must be added here, with a test.
 */
const TOOL_NAMES: ReadonlySet<string> = new Set(['gnat', 'gnat_native', 'gnat_external', 'gprbuild', 'gnatprove', 'gnatcov', 'alr']);
export const isToolCrate = (name: string): boolean => TOOL_NAMES.has(name) || /^gnat_[a-z0-9_]+_elf$/.test(name);

/** Licenses that are permissive for a root release (no exception). BSD-* is added by prefix. */
export const PERMISSIVE_LICENSES: ReadonlySet<string> = new Set([
  '0BSD', 'Apache-2.0', 'BSL-1.0', 'BlueOak-1.0.0', 'CC0-1.0', 'ISC', 'MIT', 'MIT-0', 'NCSA', 'PostgreSQL', 'Python-2.0', 'Unicode-3.0',
  'Unlicense', 'WTFPL', 'X11', 'Zlib', 'curl', 'Libpng', 'TCL',
]);
const STRONG = /^A?GPL-/; // GPL-*, AGPL-* (the network clause included); LGPL-* does not match
const WEAK = /^(L?GPL-|MPL-|EPL-|CDDL-|EUPL-|OSL-)/;
const CUSTOM = /^(DocumentRef-[^:]+:)?LicenseRef-/;

export interface OsadlCell { compatibility: string; explanation: string }
/** The OSADL export as read from data/osadl/matrix.json (the explained export). */
export interface OsadlExport { timestamp: string; licenses: { name: string; compatibilities: { name: string; compatibility: string; explanation: string }[] }[] }
/** Row = distribution license, column = incoming license (OSADL's convention: `[MIT][GPL-3.0-or-later] = No`). */
export interface OsadlMatrix { exportDate: string; rows: Map<string, Map<string, OsadlCell>> }

export function indexOsadl(x: OsadlExport): OsadlMatrix {
  const rows = new Map<string, Map<string, OsadlCell>>();
  for (const r of x.licenses) {
    const row = new Map<string, OsadlCell>();
    for (const c of r.compatibilities) row.set(c.name, { compatibility: c.compatibility, explanation: c.explanation });
    rows.set(r.name, row);
  }
  return { exportDate: x.timestamp.slice(0, 10), rows };
}

const verdictOf = (compatibility: string): Verdict => {
  if (compatibility === 'Yes' || compatibility === 'Same') return 'yes';
  if (compatibility === 'No') return 'no';
  if (compatibility === 'Check dependency') return 'conditional';
  return 'unknown'; // 'Unknown' and anything else
};

export const termOf = (n: { license: string; plus?: true; exception?: string }): string =>
  `${n.license}${n.plus ? '+' : ''}${n.exception ? ` WITH ${n.exception}` : ''}`;

const permissiveLeaf = (n: { license: string; exception?: string }) =>
  !n.exception && (PERMISSIVE_LICENSES.has(n.license) || /^BSD-/.test(n.license));
const strongLeaf = (n: { license: string; exception?: string }) => !n.exception && STRONG.test(n.license);
const weakLeaf = (n: { license: string; exception?: string }) => Boolean(n.exception) || WEAK.test(n.license);

/** Level 1 predicates over the SPDX tree. */
export function permissiveSpdx(n: SpdxNode): boolean {
  if ('license' in n) return permissiveLeaf(n);
  return n.conjunction === 'or' ? permissiveSpdx(n.left) || permissiveSpdx(n.right) : permissiveSpdx(n.left) && permissiveSpdx(n.right);
}
export function strongSpdx(n: SpdxNode): boolean {
  if ('license' in n) return strongLeaf(n);
  return n.conjunction === 'or' ? strongSpdx(n.left) && strongSpdx(n.right) : strongSpdx(n.left) || strongSpdx(n.right);
}
function weakSpdx(n: SpdxNode): boolean {
  if ('license' in n) return weakLeaf(n);
  return n.conjunction === 'or' ? weakSpdx(n.left) && weakSpdx(n.right) : weakSpdx(n.left) || weakSpdx(n.right);
}

/** The distribution options of a root expression: its OR leaves; null when an AND makes it a combined license. */
function optionsOf(n: SpdxNode): string[] | null {
  if ('license' in n) return [termOf(n)];
  if (n.conjunction !== 'or') return null;
  const l = optionsOf(n.left);
  const r = optionsOf(n.right);
  return l && r ? [...l, ...r] : null;
}

/** The verdict of one SPDX expression for distribution `d`. */
function exprVerdict(m: OsadlMatrix, d: string, n: SpdxNode): Verdict {
  if ('license' in n) {
    if (CUSTOM.test(n.license)) return 'unknown';
    const cell = m.rows.get(d)?.get(termOf(n));
    return cell ? verdictOf(cell.compatibility) : 'unknown';
  }
  const l = exprVerdict(m, d, n.left);
  const r = exprVerdict(m, d, n.right);
  return n.conjunction === 'and' ? worst(l, r) : best(l, r);
}

/** The verdict of a release node for distribution `d`: its manifest entries are all incorporated (AND). */
// F1: the expression is judged branch by branch; only a LicenseRef or unknown-exception leaf (or free text) is unknown, so an OR with
// one compatible branch is still a yes.
function entryVerdict(m: OsadlMatrix, d: string, e: LicenseEntry): Verdict {
  if (e.spdx === null) return 'unknown';
  return exprVerdict(m, d, e.spdx);
}
/** The verdict of a node's own licenses (its manifest entries, AND). */
function ownVerdict(m: OsadlMatrix, d: string, n: LicenseNode): Verdict {
  if (n.version === null || n.licenses.length === 0) return 'unknown'; // external, unresolved, no license declared
  return n.licenses.reduce<Verdict>((acc, e) => worst(acc, entryVerdict(m, d, e)), 'yes');
}

/** Context of one assessment: the matrix and the tree's nodes by id (a `ref` is resolved to its first occurrence). */
interface Ctx { m: OsadlMatrix; byId: Map<string, LicenseNode> }
/**
 * F2: the verdict of a node's INCORPORATED subtree for distribution `d`: its own licenses AND every transitive dependency (tools are
 * excluded: neutral). A virtual node is the best of its alternatives, each judged with its own subtree. A ref is judged as its first
 * occurrence; a cycle is neutral (it is already counted on its first path).
 */
function subtreeVerdict(c: Ctx, d: string, n: LicenseNode, path: Set<string>): Verdict {
  if (isToolCrate(n.crate)) return 'yes';
  if (n.ref !== null) {
    const target = c.byId.get(n.ref);
    if (!target || path.has(target.id)) return 'yes';
    return subtreeVerdict(c, d, target, path);
  }
  if (path.has(n.id)) return 'yes';
  const inner = new Set(path).add(n.id);
  if (n.status === 'virtual') return n.children.reduce<Verdict>((acc, x) => best(acc, subtreeVerdict(c, d, x, inner)), 'no');
  if (n.version === null) return 'unknown'; // external, unresolved
  return n.children.reduce<Verdict>((acc, x) => worst(acc, subtreeVerdict(c, d, x, inner)), ownVerdict(c.m, d, n));
}
/** The verdict shown on a node: a virtual node is the best of its alternatives' subtrees; a release node is its own licenses. */
export function nodeVerdict(c: Ctx, d: string, n: LicenseNode): Verdict {
  if (n.status === 'virtual') return n.children.reduce<Verdict>((acc, x) => best(acc, subtreeVerdict(c, d, x, new Set([n.id]))), 'no');
  return ownVerdict(c.m, d, n);
}

export interface NodeCell { term: string; compatibility: string; explanation: string | null }
/** The OSADL cell behind each leaf term of a node, for distribution `d` (the justification shown with a verdict). */
function cellsOf(m: OsadlMatrix, d: string, n: LicenseNode): NodeCell[] {
  const out: NodeCell[] = [];
  for (const e of n.licenses) {
    if (e.spdx === null) { out.push({ term: e.text, compatibility: 'unknown', explanation: null }); continue; }
    const leaves: string[] = [];
    const walk = (x: SpdxNode): void => { if ('license' in x) leaves.push(termOf(x)); else { walk(x.left); walk(x.right); } };
    walk(e.spdx);
    for (const t of leaves) {
      const cell = CUSTOM.test(t) ? undefined : m.rows.get(d)?.get(t);
      out.push({ term: t, compatibility: cell ? cell.compatibility : 'unknown', explanation: cell ? cell.explanation : null });
    }
  }
  return out;
}

export interface NodeAssessment {
  /** Level 1 on this node: `alert` (strong copyleft under a permissive root), `conditions` (weak copyleft or exception), null. */
  level1: 'alert' | 'conditions' | null;
  /** Level 2: one entry per distribution option of the root (none when the root has no option). */
  byDistribution: { distribution: string; verdict: Verdict; cells: NodeCell[] }[];
}
export interface Hop { crate: string; version: string | null }
export interface Level1Item { crate: string; version: string; terms: string[]; path: Hop[] }
export interface ReleaseAssessment {
  exportDate: string;
  distributions: string[];
  level1: { status: 'alert' | 'conditions' | 'none' | 'not-applicable' | 'unknown'; reason: string; alerts: Level1Item[]; conditions: Level1Item[] };
  level2: { verdict: 'compatible' | 'incompatible' | 'check'; reason: string; refusals: { distribution: string; crate: string; version: string | null; terms: string[] }[] };
  /** Tool crates met in the tree and left out of both levels. */
  tools: string[];
}
export interface TreeAssessment { release: ReleaseAssessment; nodes: Map<string, NodeAssessment> }

const hopOf = (n: LicenseNode): Hop => ({ crate: n.crate, version: n.version });
const termsOfNode = (n: LicenseNode) => n.licenses.flatMap((e) => (e.spdx === null ? [e.text] : e.terms));

/** Level 1: every incorporated release node (refs skipped: the first occurrence is scanned) with its path from the root. */
function scanAlerts(n: LicenseNode, path: Hop[], out: { alerts: Level1Item[]; conditions: Level1Item[] }, tools: Set<string>): void {
  if (isToolCrate(n.crate)) { tools.add(n.crate); return; }
  if (n.ref !== null) return;
  if (n.status === 'virtual') { for (const c of n.children) scanAlerts(c, path, out, tools); return; } // any alternative alerts (conservative)
  if (n.version === null) return;
  const here = [...path, hopOf(n)];
  const item: Level1Item = { crate: n.crate, version: n.version, terms: termsOfNode(n), path: here };
  if (n.licenses.some((e) => e.spdx !== null && strongSpdx(e.spdx))) out.alerts.push(item);
  else if (n.licenses.some((e) => e.spdx !== null && weakSpdx(e.spdx))) out.conditions.push(item);
  for (const c of n.children) scanAlerts(c, here, out, tools);
}

/** Level 1 + level 2 for one release tree, and the per-node results. Pure: the same tree and matrix give the same result. */
export function assessTree(tree: LicenseTree, matrix: OsadlMatrix): TreeAssessment {
  const root = tree.root;
  const tools = new Set<string>();
  const nodes = new Map<string, NodeAssessment>();
  const byId = new Map<string, LicenseNode>();
  const index = (n: LicenseNode): void => { byId.set(n.id, n); for (const c of n.children) index(c); };
  index(root);
  const ctx: Ctx = { m: matrix, byId };

  // Root: distribution options and permissive check.
  const rootEntries = root.licenses;
  const rootSpdx = rootEntries.length === 1 && rootEntries[0]!.spdx !== null && rootEntries[0]!.status === 'declared' ? rootEntries[0]!.spdx : null;
  const distributions = rootSpdx ? optionsOf(rootSpdx) ?? [] : [];
  const rootPermissive = rootSpdx !== null && permissiveSpdx(rootSpdx);

  // Level 1.
  const scan = { alerts: [] as Level1Item[], conditions: [] as Level1Item[] };
  for (const c of root.children) scanAlerts(c, [hopOf(root)], scan, tools);
  const uniq = (xs: Level1Item[]) => [...new Map(xs.map((x) => [`${x.crate}@${x.version}`, x])).values()];
  const alerts = uniq(scan.alerts);
  const conditions = uniq(scan.conditions);
  let l1: ReleaseAssessment['level1'];
  if (rootSpdx === null) l1 = { status: 'unknown', reason: 'The root license is absent or not a single SPDX expression: no level 1 check.', alerts: [], conditions: [] };
  else if (!rootPermissive) l1 = { status: 'not-applicable', reason: 'The root license is not in the permissive list: the level 1 alert does not apply.', alerts: [], conditions: [] };
  else if (alerts.length > 0) l1 = { status: 'alert', reason: 'Permissive root with a strong copyleft component.', alerts, conditions };
  else if (conditions.length > 0) l1 = { status: 'conditions', reason: 'No strong copyleft component; weak copyleft or exception components listed.', alerts, conditions };
  else l1 = { status: 'none', reason: 'No strong copyleft component under the permissive root.', alerts, conditions };

  // Level 2: per distribution option, every incorporated node (distinct, refs skipped, tools skipped; a virtual node is one node whose
  // verdict is the best of its alternatives).
  const seen = new Map<string, LicenseNode>();
  const collect = (n: LicenseNode): void => {
    if (isToolCrate(n.crate)) { tools.add(n.crate); return; }
    if (n.ref !== null) return;
    seen.set(n.id, n);
    if (n.status !== 'virtual') for (const c of n.children) collect(c);
  };
  for (const c of root.children) collect(c);
  const byDist = distributions.map((d) => ({ d, bad: [] as { node: LicenseNode; verdict: Verdict }[], ok: true }));
  for (const x of byDist) {
    for (const n of seen.values()) {
      const v = nodeVerdict(ctx, x.d, n);
      if (v !== 'yes') x.ok = false;
      if (v === 'no') x.bad.push({ node: n, verdict: v });
    }
  }
  const refusals = byDist.flatMap((x) => x.bad.map((b) => ({ distribution: x.d, crate: b.node.crate, version: b.node.version, terms: termsOfNode(b.node) })));
  let l2: ReleaseAssessment['level2'];
  if (distributions.length === 0) l2 = { verdict: 'check', reason: 'The root license is not a single SPDX identifier or an OR of them: no distribution option.', refusals: [] };
  else if (byDist.some((x) => x.ok)) l2 = { verdict: 'compatible', reason: 'Some distribution license makes every incorporated component yes (OSADL matrix).', refusals: [] };
  else if (byDist.every((x) => x.bad.length > 0)) l2 = { verdict: 'incompatible', reason: 'Every distribution option has a component the OSADL matrix marks no.', refusals };
  else l2 = { verdict: 'check', reason: 'Some component is unknown or conditional for the distribution options (OSADL matrix).', refusals };

  // Per-node results: every node of the tree (refs too: a ref shows the verdict of its first occurrence, same release).
  const alertKeys = new Set(alerts.map((a) => `${a.crate}@${a.version}`));
  const condKeys = new Set(conditions.map((a) => `${a.crate}@${a.version}`));
  const perNode = (n: LicenseNode): void => {
    if (isToolCrate(n.crate)) return;
    const key = `${n.crate}@${n.version}`;
    nodes.set(n.id, {
      level1: n.version === null ? null : alertKeys.has(key) ? 'alert' : condKeys.has(key) ? 'conditions' : null,
      // the root is the distribution itself: its own verdict against itself is not shown (no byDistribution on the root)
      byDistribution: n === root ? [] : distributions.map((d) => ({ distribution: d, verdict: nodeVerdict(ctx, d, n), cells: cellsOf(matrix, d, n) })),
    });
    for (const c of n.children) perNode(c);
  };
  perNode(root);

  return {
    release: { exportDate: matrix.exportDate, distributions, level1: l1, level2: l2, tools: [...tools].sort() },
    nodes,
  };
}
