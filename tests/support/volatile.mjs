// D15 (D-J45): the only wall-clock values in HTML are the two build-time values of /status.html (src/pages/status.astro),
// inside its single <section data-freshness>, rendered EXACTLY as
//   <time datetime="ISO" data-volatile="built">ISO</time>    (exactly one)
//   <time datetime="ISO" data-volatile="synced">ISO</time>   (at most one; absent => the section carries UNKNOWN_SYNC)
// with ISO = YYYY-MM-DDTHH:MM:SSZ (a real UTC instant) and the text equal to the datetime attribute. Every other page carries
// none: no data-volatile marker at all, so it is byte-identical across builds with the same inputs.
// normalizeVolatile(html, { status }) replaces only those elements, only in that section of the status page, with a placeholder
// that keeps the kind, and THROWS on anything else: a data-volatile marker on another page or outside the section, a second
// section, an unknown kind, an extra/reordered attribute, markup or non-ISO text, a text that differs from datetime, zero or
// two "built", two "synced", or a missing UNKNOWN_SYNC marker when there is no "synced".
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ELEMENT = /<time datetime="([^"<>]*)" data-volatile="([^"<>]*)">([^<]*)<\/time>/g;
const KINDS = new Set(['synced', 'built']);
/** The one page allowed to carry the volatile elements (path relative to dist/). */
export const STATUS_PAGE = 'status.html';
/** Attribute of the element the status page shows instead of the sync time when it is unknown (index_synced_at null). */
export const UNKNOWN_SYNC = 'data-sync-unknown';
/** The exact element status.astro renders when the index sync time is unknown. */
export const UNKNOWN_SYNC_ELEMENT = `<span ${UNKNOWN_SYNC}>unknown</span>`;
const SECTION = '<section data-freshness';
export const placeholder = (kind) => `<time data-volatile="${kind}"></time>`;

/** A real UTC instant written as YYYY-MM-DDTHH:MM:SSZ (rejects 2026-13-45T25:61:61Z, fractions, offsets). */
export function isIsoUtc(s) {
  if (!ISO.test(s)) return false;
  const t = Date.parse(s);
  return Number.isFinite(t) && new Date(t).toISOString().replace(/\.000Z$/, 'Z') === s;
}

const snippet = (s, i) => JSON.stringify(s.slice(Math.max(0, i - 40), i + 80));

/**
 * `status`: the page is STATUS_PAGE (the caller knows the path).
 * @param {string} html @param {{ status?: boolean }} [opts]
 * @returns {{ html: string, count: number, built: number, synced: number }}
 */
export function normalizeVolatile(html, { status = false } = {}) {
  if (!status) {
    const i = html.indexOf('data-volatile');
    if (i >= 0) throw new Error(`data-volatile outside ${STATUS_PAGE} (every other page must be free of wall-clock values): ${snippet(html, i)}`);
    return { html, count: 0, built: 0, synced: 0 };
  }
  const starts = [...html.matchAll(/<section data-freshness\b/g)].map((m) => m.index);
  if (starts.length !== 1) throw new Error(`${STATUS_PAGE}: ${starts.length} ${SECTION}> elements (expected one)`);
  const from = starts[0];
  const close = html.indexOf('</section>', from);
  if (close < 0) throw new Error(`${STATUS_PAGE}: unterminated ${SECTION}>`);
  const to = close + '</section>'.length;
  const before = html.slice(0, from);
  const after = html.slice(to);
  for (const [part, offset] of [[before, 0], [after, to]]) {
    const i = part.indexOf('data-volatile');
    if (i >= 0) throw new Error(`data-volatile outside ${SECTION}> of ${STATUS_PAGE}: ${snippet(html, offset + i)}`);
  }
  const counts = { synced: 0, built: 0 };
  const section = html.slice(from, to).replace(ELEMENT, (whole, datetime, kind, text) => {
    if (!KINDS.has(kind)) throw new Error(`unknown data-volatile kind ${JSON.stringify(kind)}: ${JSON.stringify(whole)}`);
    if (!isIsoUtc(datetime)) throw new Error(`data-volatile="${kind}": datetime is not an ISO-8601 UTC instant: ${JSON.stringify(whole)}`);
    if (text !== datetime) throw new Error(`data-volatile="${kind}": text ${JSON.stringify(text)} differs from datetime ${JSON.stringify(datetime)}`);
    counts[kind]++;
    return placeholder(kind);
  });
  // whatever still carries the marker did not have the exact expected shape (extra/reordered attribute, markup...)
  const rest = section.replace(/<time data-volatile="(?:synced|built)"><\/time>/g, '');
  const stray = rest.indexOf('data-volatile');
  if (stray >= 0) throw new Error(`malformed data-volatile element in ${SECTION}>: ${snippet(rest, stray)}`);
  if (counts.built !== 1) throw new Error(`expected exactly one data-volatile="built" in ${SECTION}>, found ${counts.built}`);
  if (counts.synced > 1) throw new Error(`expected at most one data-volatile="synced" in ${SECTION}>, found ${counts.synced}`);
  // the unknown-sync marker counts only as the exact visible element, exactly once (a comment or an empty span is not "unknown")
  const markers = section.split(UNKNOWN_SYNC).length - 1;
  const elements = section.split(UNKNOWN_SYNC_ELEMENT).length - 1;
  if (counts.synced === 0 && markers === 0) throw new Error(`no data-volatile="synced" and no ${UNKNOWN_SYNC} element in ${SECTION}>`);
  if (counts.synced === 1 && markers > 0) throw new Error(`both a data-volatile="synced" and a ${UNKNOWN_SYNC} element in ${SECTION}>`);
  if (counts.synced === 0 && (markers !== 1 || elements !== 1)) {
    throw new Error(`expected exactly one ${UNKNOWN_SYNC_ELEMENT} and no other ${UNKNOWN_SYNC} in ${SECTION}>, found ${elements} element(s) and ${markers} marker(s)`);
  }
  return { html: before + section + after, count: counts.built + counts.synced, built: counts.built, synced: counts.synced };
}

/** True when a and b are identical once the volatile <time> elements of the status page are normalized (the placeholder
 * keeps the kind, so a page that gains or loses its "synced" element differs). Throws when either page is malformed. */
export function equalModuloVolatile(a, b, opts) {
  return normalizeVolatile(a, opts).html === normalizeVolatile(b, opts).html;
}
