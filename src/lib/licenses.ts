// Lot F3: the declared-license trees of the pages (docs/themes.md, "Licenses déclarées (lot F3)"). The data step resolved every dependency
// once (scripts/lib/license-tree.mts, src/generated/license-graph.json); this module expands a release's tree (memoised: a tree is built
// once per build even though the page, its cacheKey and the README summary all read it) and adds what a page prints from other data: the
// link of each node (demo mode aware) and the masking of addresses in manifest text. Nothing here is rendered.
import graphJson from '../generated/license-graph.json';
import home from '../generated/home.json';
import crates from '../generated/crates.json';
import { dependencyLicenses, licenseTree, ownLicenseTerms, type LicenseGraph, type LicenseNode, type LicenseTree, type LicenseSummaryEntry } from '../../scripts/lib/license-tree.mts';
import { assessTree, indexOsadl, type NodeAssessment, type OsadlExport, type ReleaseAssessment, type TreeAssessment } from '../../scripts/lib/license-assess.mts';
import osadlMatrix from '../../data/osadl/matrix.json';
import osadlMeta from '../../data/osadl/meta.json';
import { maskAttr } from '../../scripts/lib/diff-view.mts';
import { crateHref, offDemo, releaseHref } from './demo';

const graph = graphJson as unknown as LicenseGraph;
const known = new Set((crates as { name: string }[]).map((c) => c.name));

/** The OSADL snapshot (lot L1, data/osadl/, refreshed by tools/fetch-osadl.mjs): read once, offline. */
const matrix = indexOsadl(osadlMatrix as unknown as OsadlExport);
export const OSADL_SOURCE = osadlMeta as { source: string; page: string; exportTimestamp: string; licence: string; licenceUrl: string; attribution: string; fetchedAt: string; sha256: string };

/** A node of the tree as a page shows it: `href` = its release page (a release), its crate page (an external crate with a page), else null. */
export interface LicenseNodeView extends Omit<LicenseNode, 'children'> {
  href: string | null;
  /** Demo mode: `href` leaves for the current site (the crate is not rendered); the link then ends with "→ current site". */
  offDemo: boolean;
  /** Lot L: the level 1 alert on this node and its OSADL verdict per distribution option (null: not in this tree). */
  assessment: NodeAssessment | null;
  children: LicenseNodeView[];
}

/** Lot L: the alerts of a release (level 1, no OSADL) and its OSADL synthesis (level 2), with the snapshot they come from. */
export interface OsadlPart {
  release: ReleaseAssessment;
  source: typeof OSADL_SOURCE;
}

/** The full tree of one release, with the texts every page must show above it (the notice and the resolution rule). */
export interface LicensesPart {
  crate: string;
  version: string;
  /** null only when the release is not in this build's graph (synthetic data): the section says so. */
  tree: (Omit<LicenseTree, 'root'> & { root: LicenseNodeView }) | null;
  /** The index the resolution reads: its date (YYYY-MM-DD) and commit (7 hex digits). */
  asOf: string;
  indexCommit: string;
  /** The warning: declared, not verified; not legal advice. Shown above the tree. */
  notice: string;
  /** How the tree was resolved ("Indicative resolution…"), with the index date. Shown above the tree. */
  resolution: string;
  /** The Licenses tab of the crate (its latest release's tree). */
  tabHref: string;
  /** Lot L: the alerts and the OSADL synthesis of this release (null when the release is not in the graph). */
  osadl: OsadlPart | null;
}

/** The compact summary of the README page: counts and the link to the Licenses tab (never the tree: budget of the README page). */
export interface LicenseSummary {
  version: string;
  /** The whole tree's distinct licenses, root included (as on the Licenses tab). */
  licenses: LicenseSummaryEntry[];
  toVerify: number;
  nodes: number;
  tabHref: string;
  /** Lot T2: what the README line shows, the dependencies' licenses (root release excluded: the crate's own license is printed once, in
   * the header); `hasDependencies` false = the release has no dependency (the line then names no license). */
  crate: string;
  hasDependencies: boolean;
  dependencies: LicenseSummaryEntry[];
  /** The crate's own license when it is ONE term (`BSD-3-Clause`): a dependency with that very license is said "the same license as
   * <crate>" instead of repeating the term; null for a compound expression or none. */
  sameAsOwn: string | null;
}

export const LICENSE_NOTICE =
  'Licenses as declared in the manifests of the Alire index, not checked against the files of each project. This is not legal advice: ' +
  'check the versions you actually resolve, the files you distribute, their notices and their exceptions.';

const AS_OF: string = (home as { as_of: string }).as_of;
const COMMIT: string = String((home as { index_commit: string }).index_commit).slice(0, 7);
export const LICENSE_RESOLUTION =
  `Indicative resolution of the index as of ${AS_OF}: for each dependency, the newest release that satisfies its constraint. ` +
  'alr resolves all dependencies together, for your platform and toolchain, so your build may use other versions. Conditional ' +
  'dependencies (case) are all listed with their condition; a virtual crate (gnat) lists the crates that provide it.';

const memo = new Map<string, LicenseTree>();
const assessed = new Map<string, TreeAssessment>();
/** Lot L: the level 1 / level 2 assessment of a release tree (memoised like treeOf); null when the release is not in the graph. */
export function assessmentOf(crate: string, version: string): TreeAssessment | null {
  const key = `${crate}@${version}`;
  const t = treeOf(crate, version);
  if (t === null) return null;
  let a = assessed.get(key);
  if (!a) { a = assessTree(t, matrix); assessed.set(key, a); }
  return a;
}
/**
 * The expanded tree of a release (anchors `lic-1`, `lic-2`…), or null when the release is not in the generated graph. A build never meets
 * that case (the graph and the release pages come from the same manifests); a page rendered from synthetic data (unit tests) does, and its
 * Licenses section then SAYS the tree is not in this build's data (LicensesView.astro), never an empty section.
 */
export function treeOf(crate: string, version: string): LicenseTree | null {
  const key = `${crate}@${version}`;
  if (!graph.releases[key]) return null;
  let t = memo.get(key);
  if (!t) { t = licenseTree(graph, crate, version); memo.set(key, t); }
  return t;
}

const m = (s: string | null): string | null => (s === null ? null : maskAttr(s));

function view(n: LicenseNode, r: string, nodes: Map<string, NodeAssessment>): LicenseNodeView {
  const href = n.version !== null ? releaseHref(r, n.crate, n.version) : n.status === 'external' && known.has(n.crate) ? crateHref(r, n.crate) : null;
  return {
    ...n,
    constraint: m(n.constraint),
    condition: m(n.condition),
    reason: m(n.reason),
    licenses: n.licenses.map((l) => (l.spdx === null ? { ...l, text: maskAttr(l.text) } : l)),
    href,
    offDemo: href !== null && offDemo(n.crate),
    assessment: nodes.get(n.id) ?? null,
    children: n.children.map((c) => view(c, r, nodes)),
  };
}

const tabHrefOf = (r: string, crate: string) => `${r}crates/${encodeURIComponent(crate)}/licenses.html`;
const maskSummary = (ls: LicenseSummaryEntry[]) => ls.map((l) => (l.status === 'to-verify' ? { ...l, license: maskAttr(l.license) } : l));

/** The full tree of a release for a page whose root prefix is `r`. */
export function licensesPart(crate: string, version: string, r: string): LicensesPart {
  const t = treeOf(crate, version);
  const a = assessmentOf(crate, version);
  return {
    crate,
    version,
    tree: t && { ...t, root: view(t.root, r, a?.nodes ?? new Map()), licenses: maskSummary(t.licenses) },
    asOf: AS_OF,
    indexCommit: COMMIT,
    notice: LICENSE_NOTICE,
    resolution: LICENSE_RESOLUTION,
    tabHref: tabHrefOf(r, crate),
    osadl: a && { release: a.release, source: OSADL_SOURCE },
  };
}

/** The README summary of a release; null when the release is not in the graph (see treeOf): the README page then has no summary line. */
export function licenseSummary(crate: string, version: string, r: string): LicenseSummary | null {
  const t = treeOf(crate, version);
  if (t === null) return null;
  const own = ownLicenseTerms(t.root);
  return {
    version, licenses: maskSummary(t.licenses), toVerify: t.toVerify, nodes: t.nodes, tabHref: tabHrefOf(r, crate),
    crate, hasDependencies: t.root.children.length > 0, dependencies: maskSummary(dependencyLicenses(t)),
    sameAsOwn: own.length === 1 ? own[0]! : null,
  };
}
