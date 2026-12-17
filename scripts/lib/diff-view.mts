// Display form of a ManifestDiff. EVERY text shown on a release page (key names, old/new values, dependency names and
// constraints, nested or raw values) goes through the shared e-mail detector (scripts/lib/emails.mts scanEmails, the one
// the /docs/ renderer and the dist gate use): an address becomes a click-to-reveal part (rot18+reverse+base64, as
// scripts/lib/obfuscate.mts). Exception: people lists (maintainers/authors) are passed as parsed records
// ({name, email_obf}); a NAME may still hold an address ("Contact a@b.org" parses as a name only), so every template
// renders a person's name through toParts (Parts.astro `text`) and puts only maskAttr(name) in screen-reader text.
//
// Lot F5: the view is grouped by kind of change, the way a reader scans it: the licence (put first), the pinned source (with a
// forge comparison link when one can be built), dependencies, list values (items added / removed), other values (before / after),
// keys that appear or disappear (with their value). Strings are shown as written; other values as canonical JSON.
import { maskEmails, scanEmails } from './emails.mts';
import { encodeEmail, type Maintainer } from './obfuscate.mts';
import { canonicalJson, constraintText, type ManifestDiff } from './manifest-diff.mts';
import { normalizeOrigin, type Dependency, type Origin } from './deps.mts';
import { safeUrl } from './url.mts';

/** Text, or an obfuscated e-mail address (rendered as a "Show email" button). */
export type Part = string | { email_obf: string };

/** Stand-in for an address where no button can go (attribute values, <title>, <meta>, screen-reader text, feed). */
export const EMAIL_HIDDEN = '[email hidden]';
/** `text` with every address (any form the shared detector knows) replaced by EMAIL_HIDDEN. */
export const maskAttr = (text: string): string => maskEmails(text, EMAIL_HIDDEN);
/** True when `text` holds an address in any form (then it must not become a URL or an attribute as is). */
export const hasEmail = (text: string): boolean => scanEmails(text).length > 0;

/** Splits `text` into plain text and obfuscated addresses (one part per address a span stands for). */
export function toParts(text: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const s of scanEmails(text)) {
    if (s.start > last) out.push(text.slice(last, s.start));
    // a span always stands for >= 1 address; if it somehow stands for none, it is still hidden, never printed
    if (s.addrs.length === 0) out.push(EMAIL_HIDDEN);
    s.addrs.forEach((a, i) => { if (i > 0) out.push(' '); out.push({ email_obf: encodeEmail(a) }); });
    last = s.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** A manifest key as shown: `label` (parts), `attr` the key as an HTML attribute value only when it holds no address (else null). */
export interface KeyView { label: Part[]; attr: string | null }

export interface ChangeView extends KeyView {
  /** maintainers/authors: people lists (names + obfuscated addresses); a name is rendered through toParts (see header). */
  people: { from: Maintainer[]; to: Maintainer[] } | null;
  /** The value before / after: a string as written, anything else as canonical JSON. Empty for people. */
  from: Part[];
  to: Part[];
  /** Length of the shown text (parts count as their obfuscated form: they are short), decides collapsing. */
  length: number;
}

/** A key present in one release only, with its value (string as written, else canonical JSON). */
export interface KeyValueView extends KeyView { value: Part[]; length: number }

/** A key whose value is a string or a list of strings in both releases (tags, executables, project-files, provides...). */
export interface ListChangeView extends KeyView {
  /** Items of the newer list absent from the older one, in the newer order. */
  added: Part[][];
  /** Items of the older list absent from the newer one, in the older order. */
  removed: Part[][];
  /** True when no item was added or removed: only the order (or a repeat) changed. */
  reordered: boolean;
}

/** One dependency: `name`, its constraint (empty when there is none), the case() condition it holds under (null: always). */
export interface DepView { name: Part[]; constraint: Part[]; when: Part[] | null }
/** Same dependency (name and condition) in both releases, another constraint. */
export interface DepChangeView { name: Part[]; when: Part[] | null; from: Part[]; to: Part[] }

/** Forges whose comparison page is known (`compare/<a>...<b>`); sr.ht has none, so it never gets a link. */
export type Forge = 'GitHub' | 'GitLab' | 'Codeberg';

export interface DiffView {
  /** The release compared with: the previous one in version order (pre-releases and withdrawn releases included). */
  against: { version: string; prerelease: boolean; withdrawn: boolean };
  /** Licence expression before -> after; null when unchanged. A side is null when the manifest has no `licenses`. */
  license: { from: Part[] | null; to: Part[] | null } | null;
  /**
   * Pinned source: a one-line summary before -> after (repository and commit, or archive URL; `changed` false when only other fields
   * moved), plus `details`: every other field of the origin table that changed (hashes, archive-name, binary...; a side null when the
   * field is absent; a list of strings joined with ", "). Null when unchanged or when the origin cannot be summed up (per-platform
   * origins: then it is in `changed` as JSON). `compare`: the forge's comparison page, only when both sides are commits of the same
   * repository on a known forge (forgeCompare); never built otherwise.
   */
  origin: {
    from: Part[]; to: Part[]; changed: boolean;
    details: (KeyView & { from: Part[] | null; to: Part[] | null })[];
    compare: { href: string; forge: Forge } | null;
  } | null;
  dependencies: { added: DepView[]; removed: DepView[]; changed: DepChangeView[] };
  lists: ListChangeView[];
  /** Other keys present in both with another value. */
  changed: ChangeView[];
  /** Keys present only in the newer / older release (licences aside: see `license`). */
  added: KeyValueView[];
  removed: KeyValueView[];
}

const condText = (c?: { on: string; is: string }[]) => (c && c.length ? c.map((x) => `${x.on} = ${x.is}`).join(' and ') : null);
const plainLen = (p: Part[]) => p.reduce((n, x) => n + (typeof x === 'string' ? x.length : 1), 0);
/** What a value reads as: a string as written, anything else (number, boolean, list, table) as canonical JSON. */
export const valueText = (v: unknown): string => (typeof v === 'string' ? v : canonicalJson(v));
const labelOf = (key: string): KeyView => { const label = toParts(key); return { label, attr: label.length === 1 && typeof label[0] === 'string' ? key : null }; };
const depView = (d: Dependency): DepView => {
  const w = condText(d.condition);
  return { name: toParts(d.name), constraint: toParts(constraintText(d)), when: w === null ? null : toParts(w) };
};
/** The licence expression as the facts show it (a list is joined with ", "), null when absent. */
const licenseText = (v: unknown): string | null => (v === undefined || v === null ? null : Array.isArray(v) ? v.map(String).join(', ') : String(v));
const isStrList = (v: unknown): v is string | string[] => typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
const asList = (v: string | string[]): string[] => (typeof v === 'string' ? [v] : v);
/** A list of strings joined with ", ", anything else as valueText. */
const listText = (v: unknown): string => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join(', ') : valueText(v));
/** Origin fields the one-line summary renders (originSummary). */
const ORIGIN_SUMMARY_KEYS = new Set(['url', 'commit', 'subdir']);

const FORGES: { host: string; forge: Forge; path: RegExp; compare: string }[] = [
  { host: 'github.com', forge: 'GitHub', path: /^\/[^/]+\/[^/]+$/, compare: '/compare/' },
  { host: 'codeberg.org', forge: 'Codeberg', path: /^\/[^/]+\/[^/]+$/, compare: '/compare/' },
  { host: 'gitlab.com', forge: 'GitLab', path: /^\/[^/]+(\/[^/]+)+$/, compare: '/-/compare/' },
];
const COMMIT = /^[0-9a-f]{7,64}$/i;

/**
 * The forge comparison page between two pinned origins, or null. Only when BOTH are git commits (hex ids, different) of the SAME
 * repository URL, served over https by a forge whose comparison URL is known (GitHub, GitLab, Codeberg), and no part holds an address.
 */
export function forgeCompare(a: Origin | null, b: Origin | null): { href: string; forge: Forge } | null {
  if (!a || !b || a.kind !== 'git' || b.kind !== 'git' || !a.commit || !b.commit || !a.repository) return null;
  if (a.repository !== b.repository || a.commit === b.commit || !COMMIT.test(a.commit) || !COMMIT.test(b.commit)) return null;
  if (!safeUrl(a.repository) || hasEmail(a.repository)) return null;
  let u: URL;
  try { u = new URL(a.repository); } catch { return null; }
  const f = FORGES.find((x) => x.host === u.host);
  if (!f || u.protocol !== 'https:' || u.search || u.hash || u.username || !f.path.test(u.pathname)) return null;
  return { href: safeUrl(`${u.origin}${u.pathname}${f.compare}${a.commit}...${b.commit}`)!, forge: f.forge };
}

/** One-line summary of a pinned origin (null when it has none: per-platform or unparsed). */
export function originSummary(o: Origin | null): string | null {
  if (!o) return null;
  const sub = o.subdir ? ` (subdirectory ${o.subdir})` : '';
  if (o.kind === 'git' || o.kind === 'hg' || o.kind === 'svn') {
    if (!o.repository) return null;
    return `${o.kind} ${o.repository}${o.commit ? ` at ${o.commit.slice(0, 12)}` : ''}${sub}`;
  }
  if (o.kind === 'archive' && o.url) return `archive ${o.url}${sub}`;
  return null;
}

export function toView(d: ManifestDiff, peopleKeys: readonly string[], against: DiffView['against']): DiffView {
  const v: DiffView = {
    against,
    license: null,
    origin: null,
    dependencies: {
      added: d.dependencies.added.map(depView),
      removed: d.dependencies.removed.map(depView),
      changed: d.dependencies.changed.map((x) => {
        const w = condText(x.condition);
        return { name: toParts(x.name), when: w === null ? null : toParts(w), from: toParts(x.from), to: toParts(x.to) };
      }),
    },
    lists: [],
    changed: [],
    added: [],
    removed: [],
  };
  // a people list that appears or disappears: the names (an address only ever behind the facts' click-to-reveal buttons)
  const shown = (k: string, val: unknown): string => (peopleKeys.includes(k) && Array.isArray(val)
    ? (val as Maintainer[]).map((m) => m.name ?? 'Anonymous').join(', ') : valueText(val));
  const keyValue = (k: string, val: unknown): KeyValueView => { const value = toParts(shown(k, val)); return { ...labelOf(k), value, length: plainLen(value) }; };
  for (const k of d.added) {
    if (k === 'licenses') v.license = { from: null, to: toParts(licenseText(d.values.to[k])!) };
    else v.added.push(keyValue(k, d.values.to[k]));
  }
  for (const k of d.removed) {
    if (k === 'licenses') v.license = { from: toParts(licenseText(d.values.from[k])!), to: null };
    else v.removed.push(keyValue(k, d.values.from[k]));
  }
  for (const c of d.changed) {
    if (c.key === 'licenses') {
      const from = licenseText(c.from), to = licenseText(c.to);
      // same text, another form (a one-element list for a string): falls through, reported as a value change
      if (from !== to) { v.license = { from: from === null ? null : toParts(from), to: to === null ? null : toParts(to) }; continue; }
    }
    if (c.key === 'origin') {
      const a = normalizeOrigin(c.from), b = normalizeOrigin(c.to);
      const sa = originSummary(a), sb = originSummary(b);
      if (sa !== null && sb !== null) {
        // review r1 F1: every other field of the origin table that changed (hashes, archive-name, binary...) is listed too. The fields the
        // summary renders (url, commit, subdir) are left out only when the summary itself changed (else their change would be invisible).
        const ra = (c.from ?? {}) as Record<string, unknown>, rb = (c.to ?? {}) as Record<string, unknown>;
        const skip = sa !== sb ? ORIGIN_SUMMARY_KEYS : new Set<string>();
        const keys = [...new Set([...Object.keys(ra), ...Object.keys(rb)])].filter((k) => !skip.has(k)).sort();
        const side = (x: Record<string, unknown>, k: string) => (k in x ? toParts(listText(x[k])) : null);
        const details = keys.filter((k) => canonicalJson(ra[k] ?? null) !== canonicalJson(rb[k] ?? null))
          .map((k) => ({ ...labelOf(k), from: side(ra, k), to: side(rb, k) }));
        v.origin = { from: toParts(sa), to: toParts(sb), changed: sa !== sb, details, compare: forgeCompare(a, b) };
        continue;
      }
      // a per-platform origin (no summary): falls through, shown as a value change (JSON)
    }
    if (peopleKeys.includes(c.key) && Array.isArray(c.from) && Array.isArray(c.to)) {
      v.changed.push({ ...labelOf(c.key), people: { from: c.from as Maintainer[], to: c.to as Maintainer[] }, from: [], to: [], length: 0 });
      continue;
    }
    if (isStrList(c.from) && isStrList(c.to) && (Array.isArray(c.from) || Array.isArray(c.to))) {
      const a = asList(c.from), b = asList(c.to);
      const added = b.filter((x) => !a.includes(x)), removed = a.filter((x) => !b.includes(x));
      v.lists.push({ ...labelOf(c.key), added: added.map(toParts), removed: removed.map(toParts), reordered: added.length + removed.length === 0 });
      continue;
    }
    const from = toParts(valueText(c.from)), to = toParts(valueText(c.to));
    v.changed.push({ ...labelOf(c.key), people: null, from, to, length: Math.max(plainLen(from), plainLen(to)) });
  }
  return v;
}

/** Number of reported changes besides the pinned source. */
const otherCount = (v: DiffView): number =>
  (v.license ? 1 : 0) + v.added.length + v.removed.length + v.changed.length + v.lists.length +
  v.dependencies.added.length + v.dependencies.removed.length + v.dependencies.changed.length;

/** True when nothing but the version differs. */
export const isEmptyView = (v: DiffView): boolean => otherCount(v) === 0 && v.origin === null;
/** True when the pinned source is the only change besides the version (the common "new commit, same manifest" release). */
export const isSourceOnlyView = (v: DiffView): boolean => otherCount(v) === 0 && v.origin !== null;
