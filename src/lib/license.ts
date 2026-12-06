// Build-time SPDX license rendering (crates.io style; port of the prototype's SpdxLicenseDisplay.vue). Server side only:
// spdx-expression-parse (D-J35) is imported by Astro frontmatter and never reaches browser JS. Total: never throws.
import parse from 'spdx-expression-parse';

export type LicenseToken =
  | { kind: 'license'; text: string; href: string | null }
  | { kind: 'exception'; text: string; href: string }
  | { kind: 'op'; text: string }
  | { kind: 'paren'; text: '(' | ')' };

// Licenses with a choosealicense.com page (crates.io app/utils/license.js, copied by the prototype). Lowercase ids.
const CAL = new Set([
  '0bsd', 'afl-3.0', 'agpl-3.0', 'apache-2.0', 'artistic-2.0', 'bsd-2-clause', 'bsd-2-clause-patent',
  'bsd-3-clause-clear', 'bsd-3-clause', 'bsd-4-clause', 'bsl-1.0', 'blueoak-1.0.0', 'cc-by-4.0',
  'cc-by-sa-4.0', 'cc0-1.0', 'cecill-2.1', 'cern-ohl-p-2.0', 'cern-ohl-s-2.0',
  'cern-ohl-w-2.0', 'ecl-2.0', 'epl-1.0', 'epl-2.0', 'eupl-1.1', 'eupl-1.2',
  'gpl-2.0', 'gpl-3.0', 'isc', 'lgpl-2.1', 'lgpl-3.0', 'lppl-1.3c', 'mit',
  'mit-0', 'mpl-2.0', 'ms-pl', 'ms-rl', 'mulanpsl-2.0', 'ncsa', 'odbl-1.0',
  'ofl-1.1', 'osl-3.0', 'postgresql', 'unlicense', 'upl-1.0', 'vim', 'wtfpl', 'zlib',
]);

/** Link of one license id: choosealicense.com when it has a page, else spdx.org; none for LicenseRef-/DocumentRef- (user-defined). */
export function licenseHref(id: string): string | null {
  if (/^(DocumentRef-[^:]+:)?LicenseRef-/.test(id)) return null;
  const lower = id.toLowerCase();
  return CAL.has(lower) ? `https://choosealicense.com/licenses/${lower}` : `https://spdx.org/licenses/${id}.html`;
}

/**
 * Tokens of a valid SPDX expression, in source order (parentheses and operators as written; an id's "+" is kept in the text
 * and dropped from the link). Anything the parser rejects (legacy "GPL 3.0", "custom-x", dangling operator, empty, missing)
 * gives null: the caller shows plain text, never a link built from a guess.
 */
export function licenseTokens(expr: string | null | undefined): LicenseToken[] | null {
  if (typeof expr !== 'string' || expr.trim() === '') return null;
  try {
    parse(expr);
  } catch {
    return null; // not SPDX: documented fallback (plain text), not an error
  }
  const out: LicenseToken[] = [];
  let afterWith = false;
  for (const raw of expr.match(/[()]|[^\s()]+/g) ?? []) {
    if (raw === '(' || raw === ')') { out.push({ kind: 'paren', text: raw }); continue; }
    if (/^(AND|OR|WITH)$/i.test(raw)) { out.push({ kind: 'op', text: raw }); afterWith = raw.toUpperCase() === 'WITH'; continue; }
    if (afterWith) out.push({ kind: 'exception', text: raw, href: `https://spdx.org/licenses/${raw}.html` });
    else out.push({ kind: 'license', text: raw, href: licenseHref(raw.replace(/\+$/, '')) });
    afterWith = false;
  }
  return out;
}

/**
 * The entries of a manifest `licenses` value, boundaries as in the manifest: a TOML list gives one entry per element, a scalar
 * string is ONE entry (so "MIT, Apache-2.0", invalid SPDX, stays one invalid entry and is shown as plain text, never split).
 */
export function licenseList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  return raw.map((v) => String(v)).filter((s) => s.trim() !== '');
}
