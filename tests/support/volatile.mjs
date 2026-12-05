// D15: the only wall-clock values in HTML are the site footer's two no-JS absolute times (src/layouts/Base.astro,
// doc 11:235), rendered EXACTLY as
//   <time datetime="ISO" data-volatile="synced">ISO</time>   (at most one; absent => "Index sync time unknown")
//   <time datetime="ISO" data-volatile="built">ISO</time>    (exactly one)
// with ISO = YYYY-MM-DDTHH:MM:SSZ (a real UTC instant) and the text equal to the datetime attribute.
// normalizeVolatile() replaces only those elements, only inside the page's single <footer>, with a placeholder that
// keeps the kind, and THROWS on anything else: a data-volatile marker outside the footer, a second footer, an
// unknown kind, an extra/reordered attribute, markup or non-ISO text, a text that differs from datetime, zero or
// two "built", two "synced", or a missing "Index sync time unknown" when there is no "synced".
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ELEMENT = /<time datetime="([^"<>]*)" data-volatile="([^"<>]*)">([^<]*)<\/time>/g;
const KINDS = new Set(['synced', 'built']);
export const UNKNOWN_SYNC = 'Index sync time unknown';
export const placeholder = (kind) => `<time data-volatile="${kind}"></time>`;

/** A real UTC instant written as YYYY-MM-DDTHH:MM:SSZ (rejects 2026-13-45T25:61:61Z, fractions, offsets). */
export function isIsoUtc(s) {
  if (!ISO.test(s)) return false;
  const t = Date.parse(s);
  return Number.isFinite(t) && new Date(t).toISOString().replace(/\.000Z$/, 'Z') === s;
}

const snippet = (s, i) => JSON.stringify(s.slice(Math.max(0, i - 40), i + 80));

/** @param {string} html @returns {{ html: string, count: number, built: number, synced: number, footer: boolean }} */
export function normalizeVolatile(html) {
  const starts = [...html.matchAll(/<footer\b/g)].map((m) => m.index);
  if (starts.length === 0) {
    const i = html.indexOf('data-volatile');
    if (i >= 0) throw new Error(`data-volatile outside <footer> (page has no footer): ${snippet(html, i)}`);
    return { html, count: 0, built: 0, synced: 0, footer: false };
  }
  if (starts.length > 1) throw new Error(`${starts.length} <footer> elements (expected one)`);
  const from = starts[0];
  const close = html.indexOf('</footer>', from);
  if (close < 0) throw new Error('unterminated <footer>');
  const to = close + '</footer>'.length;
  const before = html.slice(0, from);
  const after = html.slice(to);
  for (const [part, offset] of [[before, 0], [after, to]]) {
    const i = part.indexOf('data-volatile');
    if (i >= 0) throw new Error(`data-volatile outside <footer>: ${snippet(html, offset + i)}`);
  }
  const counts = { synced: 0, built: 0 };
  const footer = html.slice(from, to).replace(ELEMENT, (whole, datetime, kind, text) => {
    if (!KINDS.has(kind)) throw new Error(`unknown data-volatile kind ${JSON.stringify(kind)}: ${JSON.stringify(whole)}`);
    if (!isIsoUtc(datetime)) throw new Error(`data-volatile="${kind}": datetime is not an ISO-8601 UTC instant: ${JSON.stringify(whole)}`);
    if (text !== datetime) throw new Error(`data-volatile="${kind}": text ${JSON.stringify(text)} differs from datetime ${JSON.stringify(datetime)}`);
    counts[kind]++;
    return placeholder(kind);
  });
  // whatever still carries the marker did not have the exact expected shape (extra/reordered attribute, markup...)
  const rest = footer.replace(/<time data-volatile="(?:synced|built)"><\/time>/g, '');
  const stray = rest.indexOf('data-volatile');
  if (stray >= 0) throw new Error(`malformed data-volatile element in <footer>: ${snippet(rest, stray)}`);
  if (counts.built !== 1) throw new Error(`expected exactly one data-volatile="built" in <footer>, found ${counts.built}`);
  if (counts.synced > 1) throw new Error(`expected at most one data-volatile="synced" in <footer>, found ${counts.synced}`);
  if (counts.synced === 0 && !footer.includes(UNKNOWN_SYNC)) throw new Error(`no data-volatile="synced" and no "${UNKNOWN_SYNC}" in <footer>`);
  return { html: before + footer + after, count: counts.built + counts.synced, built: counts.built, synced: counts.synced, footer: true };
}

/** True when a and b are identical once their footer volatile <time> elements are normalized (the placeholder keeps
 * the kind, so a page that gains or loses its "synced" element differs). Throws when either page is malformed. */
export function equalModuloVolatile(a, b) {
  return normalizeVolatile(a).html === normalizeVolatile(b).html;
}
