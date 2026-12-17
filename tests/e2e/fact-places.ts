// Lot T2 (CDC C6 amended 2026-12-17: each fact once on the README page, placement free): where a README page prints each fact.
// `factPlaces` runs IN the page (page.evaluate): self-contained, no import, no closure. Author text ([data-user-content],
// [data-author-content]: the README, the description) and hidden elements are left out; sr-only text counts (a screen reader reads it).
// - version, date: each printed occurrence in a text node (the version as a whole token, the day YYYY-MM-DD of the latest release);
// - license: the links to choosealicense.com or spdx.org whose text starts with each SPDX identifier (C7: every identifier is a link);
// - counts (dependencies, direct dependents, via provides): the smallest visible elements holding the number as a whole number, either a
//   link to the crate's tab (dependencies.html, dependents.html without #via-provides) or with the number within 24 non-digit characters
//   of the words of that fact ("Dependencies 3", "Used by (30)", "30 dependents", "+ 115 via provides"). A direct-dependents place never
//   says "via provides" (that is the other fact).
// Used by tests/e2e/theme-contract.spec.ts ("T2 each fact once"); erasable TypeScript only, so node can load it too.

export interface FactQuery {
  name: string;
  version: string;
  date: string;
  /** SPDX identifiers of the crate's expression with their number of occurrences in it (gnat_native: GPL-3.0-or-later twice). */
  licenses: { id: string; n: number }[];
  /** licensePattern(the crate's expression); '' when the crate declares none. */
  licenseText: string;
  /** wholeNumberPattern('#'): the page replaces '#' with each count. */
  wholeTemplate: string;
  deps: number;
  direct: number;
  via: number;
}

/** Review r1 F1: the crate's licence EXPRESSION written as plain text, as a RegExp source. The expression is normalised (spaces collapsed,
 * any run of white space allowed between its tokens) and matched whole: not inside a longer identifier or word ("MIT" is not found in
 * "MIT-0", "SMIT", "MIT+", "Apache-2.0" not in "Apache-2.0.1"); a sentence's final dot after it is allowed ("under MIT."). */
export function licensePattern(expression: string): string {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  const tokens = expression.trim().split(/\s+/).filter(Boolean).map(esc);
  return `(?<![\\w.+-])${tokens.join('\\s+')}(?![\\w+-]|\\.\\w)`;
}

/** Review r2 F2: a count printed as a whole number, as a RegExp source. Not counted: a piece of a version or an identifier (a digit or a
 * hyphen glued to it, "BSD-3-Clause"; a dot between digits, "3.0.3"; the tail of a pre-release suffix, "16.2.0-pre0", "1.0rc1"). Counted:
 * a sentence's punctuation around it ("Used by: 1.", "Dependencies: 0.", "(1)", "1,"): a dot after the number is a version only when a
 * digit follows it. `n` may be '#' (a template the page fills in). */
export function wholeNumberPattern(n: number | string): string {
  return `(?<![\\d-])(?<!\\d\\.)(?<![\\d.][-+]?[A-Za-z]+)${n}(?![\\d-]|\\.\\d)`;
}

/** The expected facts of a crate, from the generated data (crates.json record, dependents.json), never from the page. */
export function factQuery(crate: any, dependents: any): FactQuery {
  const latest = crate.versions[0];
  const expression = String(crate.licenses ?? '').trim();
  const ids = expression.split(/\s+(?:OR|AND|WITH)\s+|[()]/).map((s: string) => s.trim()).filter(Boolean);
  const licenses = [...new Set(ids)].map((id) => ({ id, n: ids.filter((x) => x === id).length }));
  return {
    name: crate.name, version: latest.version, date: String(latest.added_on).slice(0, 10), licenses,
    licenseText: expression ? licensePattern(expression) : '', wholeTemplate: wholeNumberPattern('#'),
    deps: crate.dependencies.length, direct: dependents.crates[crate.name].direct.length, via: dependents.via_provides?.[crate.name]?.total ?? 0,
  };
}

export interface FactPlaces { version: string[]; date: string[]; licenses: Record<string, string[]>; licenseText: string[]; deps: string[]; direct: string[]; via: string[] }

export function factPlaces(q: FactQuery): FactPlaces {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  const skip = (e: Element | null) => !e || !!e.closest('[data-user-content], [data-author-content], script, style, template, noscript');
  const shown = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const clip = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 80);
  const LICENSE_LINK = 'a[href*="choosealicense.com/licenses/"], a[href*="spdx.org/licenses/"]';
  const textHits = (re: RegExp, also?: string): string[] => {
    const out: string[] = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const p = n.parentElement;
      if (skip(p) || !shown(p!) || (also && p!.closest(also))) continue;
      const m = (n.textContent ?? '').match(new RegExp(re.source, 'g'));
      for (let i = 0; m && i < m.length; i++) out.push(clip((p!.closest('a, li, p, dd, h1, h2, h3, span') as HTMLElement | null)?.innerText ?? n.textContent ?? ''));
    }
    return out;
  };
  const all = [...document.body.querySelectorAll('*')].filter((e) => !skip(e) && shown(e));
  const text = new Map(all.map((e) => [e, (e as HTMLElement).innerText ?? '']));
  const places = (pred: (e: Element, t: string) => boolean): string[] => {
    const hit = all.filter((e) => pred(e, text.get(e)!));
    return hit.filter((e) => !hit.some((o) => o !== e && e.contains(o))).map((e) => clip(text.get(e)!));
  };
  // a whole number (wholeNumberPattern, built in node and unit-tested; '#' stands for the number)
  const whole = (n: number) => q.wholeTemplate.split('#').join(String(n));
  const near = (words: string, n: number) => new RegExp(`(${words})[^\\d]{0,24}${whole(n)}|${whole(n)}[^\\d]{0,24}(${words})`, 'i');
  const toTab = (e: Element, tab: string) => {
    if (!(e instanceof HTMLAnchorElement) || !e.href) return false;
    const u = new URL(e.href, location.href);
    return u.pathname.endsWith(`/crates/${encodeURIComponent(q.name)}/${tab}.html`) && u.hash !== '#via-provides';
  };
  const licenses: Record<string, string[]> = {};
  const licenseLinks = all.filter((e) => e instanceof HTMLAnchorElement && /choosealicense\.com\/licenses\/|spdx\.org\/licenses\//.test(e.href));
  for (const { id } of q.licenses) {
    licenses[id] = licenseLinks.filter((a) => new RegExp(`^${esc(id)}(\\s|$)`).test(text.get(a)!.trim())).map((a) => clip(text.get(a)!));
  }
  return {
    version: textHits(new RegExp(`(?<![\\w.+-])${esc(q.version)}(?![\\w.+-])`)),
    date: textHits(new RegExp(`(?<!\\d)${esc(q.date)}(?!\\d)`)),
    licenses,
    // the expression as plain text, outside the licence links (counted above) and the navigation (tabs, breadcrumb, menus)
    licenseText: q.licenseText ? textHits(new RegExp(q.licenseText), `${LICENSE_LINK}, nav`) : [],
    deps: places((e, t) => new RegExp(whole(q.deps)).test(t) && (toTab(e, 'dependencies') || near('dependencies|depends on', q.deps).test(t))),
    direct: places((e, t) => !/via provides/i.test(t) && new RegExp(whole(q.direct)).test(t) && (toTab(e, 'dependents') || near('used by|dependents?\\b', q.direct).test(t))),
    via: q.via > 0 ? places((_e, t) => near('via provides', q.via).test(t)) : [],
  };
}
