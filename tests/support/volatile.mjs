// D15: the only wall-clock values in HTML are the footer's <time data-volatile="synced|built">ISO</time> elements
// (no-JS absolute times, doc 11:235). normalizeVolatile() replaces each such element, attributes and text, with a
// fixed placeholder and returns how many it replaced. Strict: every "data-volatile" occurrence in the page must be
// part of a matched <time>...</time> element with plain-text content, otherwise it throws (no silent skipping).
const VOLATILE = /<time\b[^<>]*\bdata-volatile\b[^<>]*>[^<]*<\/time>/g;
export const PLACEHOLDER = '<time data-volatile></time>';

/** @param {string} html @returns {{ html: string, count: number }} */
export function normalizeVolatile(html) {
  let count = 0;
  const out = html.replace(VOLATILE, () => { count++; return PLACEHOLDER; });
  const mentions = (html.match(/data-volatile/g) ?? []).length;
  if (mentions !== count) throw new Error(`data-volatile: ${mentions} occurrence(s) but ${count} normalizable <time> element(s)`);
  return { html: out, count };
}

/** True when a and b are identical once their volatile <time> elements are normalized. Throws when the two pages
 * carry a different number of volatile elements (a build that drops or adds one is a difference, not noise). */
export function equalModuloVolatile(a, b) {
  const na = normalizeVolatile(a);
  const nb = normalizeVolatile(b);
  if (na.count !== nb.count) throw new Error(`volatile <time> count differs: ${na.count} vs ${nb.count}`);
  return na.html === nb.html;
}
