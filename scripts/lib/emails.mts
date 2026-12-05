// THE e-mail detector, shared by the /docs/ renderer (scripts/lib/docs.mts) and the dist gate (tests/support/emails.mts).
// Owner rule: no address is ever published in plaintext; addresses are rot18+reverse+base64 click-to-reveal buttons.
// Forms detected: plain ASCII, internationalized (Unicode local part, IDN or punycode domain), HTML-entity masked
// (&#64; &#x40; &commat;, also double-escaped), percent-encoded (a%40b.com, UTF-8 escapes), and split by inline markup
// (per-block text with inline tags stripped). The raw text is searched before any decoded view of it (scanEmails).
// Reserved example domains (RFC 2606 / RFC 6761) are not personal data and are exempt everywhere (code samples stay
// readable).

const CH = '\\p{L}\\p{M}\\p{N}';
// Local part: RFC 5322 dot-atom (atext = letters, digits and ! # $ % & ' * + - / = ? ^ _ ` { | } ~, dot-separated; no
// leading, trailing or doubled dot), letters/marks/digits of any script (RFC 6531). At most 64 code units (RFC 5321).
const LOCAL_CHAR = new RegExp(`^[${CH}!#$%&'*+/=?^_\`{|}~.-]$`, 'u');
// Domain: labels of letters/marks/digits/- (IDN or punycode), TLD >= 2 letters or an xn-- label. At most 253 code units.
const DOMAIN_CHAR = new RegExp(`^[${CH}.-]$`, 'u');
const DOMAIN = new RegExp(`^(?:[${CH}-]+\\.)+(?:xn--[A-Za-z0-9-]+|\\p{L}[\\p{L}\\p{M}]+)`, 'u');
const MAX_LOCAL = 64, MAX_DOMAIN = 253;

/** RFC 2606 (example.com/.net/.org and their subdomains; .example, .test, .invalid, .localhost) + RFC 6761 (localhost). */
export function isReservedDomain(domain: string): boolean {
  const d = domain.toLowerCase().replace(/\.$/, '');
  return /(^|\.)example\.(com|net|org)$/.test(d) || /(^|\.)(example|test|invalid|localhost)$/.test(d);
}

export interface Found { index: number; length: number; addr: string }
/** code point ending just before `i` (surrogate pairs kept whole) / starting at `i` */
function before(t: string, i: number): string {
  const lo = t.charCodeAt(i - 1);
  return lo >= 0xdc00 && lo <= 0xdfff && i >= 2 && t.charCodeAt(i - 2) >= 0xd800 && t.charCodeAt(i - 2) <= 0xdbff ? t.slice(i - 2, i) : t.slice(i - 1, i);
}
const at = (t: string, i: number) => String.fromCodePoint(t.codePointAt(i)!);

/**
 * Non-reserved addresses in already-decoded text. Linear time: only the '@' positions are visited, and from each one
 * a bounded scan goes left (local part, <= 64) and right (domain, <= 253); no regex runs over the unbounded text.
 */
export function findEmails(text: string): Found[] {
  const out: Found[] = [];
  let floor = 0; // end of the previous match: a local part never reaches back into it
  for (let p = text.indexOf('@'); p !== -1; p = text.indexOf('@', p + 1)) {
    let a = p;
    while (a > floor && p - a < MAX_LOCAL) { const c = before(text, a); if (!LOCAL_CHAR.test(c)) break; a -= c.length; }
    let b = p + 1;
    while (b < text.length && b - p - 1 < MAX_DOMAIN) { const c = at(text, b); if (!DOMAIN_CHAR.test(c)) break; b += c.length; }
    let local = text.slice(a, p);
    const dd = local.lastIndexOf('..');
    if (dd !== -1) local = local.slice(dd + 2);
    local = local.replace(/^\.+/, '');
    if (local === '' || local.endsWith('.')) continue;
    const dm = DOMAIN.exec(text.slice(p + 1, b));
    if (!dm) continue;
    const domain = dm[0];
    const end = p + 1 + domain.length;
    // a quoted address ('a@b.org', `a@b.org`): the opening quote is not part of it
    while (/^['`]/.test(local) && text[end] === local[0]) local = local.slice(1);
    if (local === '') continue;
    floor = end;
    if (!isReservedDomain(domain)) out.push({ index: p - local.length, length: local.length + 1 + domain.length, addr: `${local}@${domain}` });
  }
  return out;
}

const NAMED: Record<string, string> = { commat: '@', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", period: '.', dot: '.', hyphen: '-', dash: '-', percnt: '%', nbsp: ' ' };
const ENTITY_RE = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g;
/** the character an entity stands for, or null (unknown name, out of range): the entity then stays as written */
function entityChar(dec: string | undefined, hex: string | undefined, name: string | undefined): string | null {
  if (dec !== undefined || hex !== undefined) {
    const cp = dec !== undefined ? Number(dec) : parseInt(hex!, 16);
    return cp <= 0x10ffff ? String.fromCodePoint(cp) : null;
  }
  return NAMED[name!] ?? null;
}
export function decodeEntities(s: string): string {
  return s.replace(ENTITY_RE, (m, dec, hex, name) => entityChar(dec, hex, name) ?? m);
}
const PERCENT_RE = /(?:%[0-9A-Fa-f]{2})+/g;
/** A run of %XX escapes, UTF-8 sequence by sequence: [decoded text, source length] (invalid bytes -> U+FFFD). */
function percentPieces(run: string): [string, number][] {
  const bytes = Buffer.from(run.replace(/%/g, ''), 'hex');
  const out: [string, number][] = [];
  for (let k = 0; k < bytes.length;) {
    const b = bytes[k]!, want = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
    let n = 1;
    while (n < want && k + n < bytes.length && (bytes[k + n]! & 0xc0) === 0x80) n++;
    out.push([bytes.subarray(k, k + n).toString('utf8'), 3 * n]);
    k += n;
  }
  return out;
}
/** Lenient percent-decoding (never throws): each run of %XX escapes is decoded as UTF-8 (invalid bytes -> U+FFFD). */
export function decodePercent(s: string): string {
  return s.replace(PERCENT_RE, (run) => percentPieces(run).map((p) => p[0]).join(''));
}
// Decoding levels: entities, then percent escapes, alternately, until two steps in a row change nothing (bounded).
// Each level is one view of the text; an address may show at any of them (a%2540%40b.org is a%40@b.org one level down).
const MAX_STEPS = 8;
/** `visit` is called with each decoding level of `s` that differs from the previous one (not with `s` itself). */
function decodeLevels(s: string, visit: (t: string) => void): string {
  let t = s;
  for (let i = 0, idle = 0; i < MAX_STEPS && idle < 2; i++) {
    const d = i % 2 === 0 ? decodeEntities(t) : decodePercent(t);
    if (d === t) { idle++; continue; }
    idle = 0;
    visit(t = d);
  }
  return t;
}
/** Entity + percent decoding, repeated until stable (bounded): &amp;#64; and %2540 are decoded too. */
export function decodeAll(s: string): string {
  return decodeLevels(s, () => {});
}

/** Inline (phrasing) elements: they do not separate words. Every other tag is a block boundary. */
export const INLINE_TAGS = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'i', 'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);
const INLINE_TAG_RE = new RegExp(`</?(?:${[...INLINE_TAGS].join('|')})(?:\\s[^<>]*)?>`, 'gi');
/** HTML -> per-block text: inline tags removed (so `alice<b>@</b>b.org` reads `alice@b.org`), other tags -> newline. */
export function blockText(html: string): string {
  return html.replace(INLINE_TAG_RE, '').replace(/<\/?[A-Za-z][^<>]*>/g, '\n');
}

export interface Span { start: number; end: number; addrs: string[] }
/** A decoded view of a raw text with its index map: the code unit v[k] was produced by raw[s[k], e[k]). */
interface View { v: string; s: Int32Array; e: Int32Array }
/**
 * Rewrites a view, index map kept: each match of `re` is replaced by the pieces `dec` gives for it ([text, length
 * consumed in the view]; null = left as written). The same view is returned when nothing changed.
 */
function rewrite(w: View, re: RegExp, dec: (m: RegExpMatchArray) => [string, number][] | null): View {
  const parts: string[] = [], S: number[] = [], E: number[] = [];
  const keep = (a: number, b: number) => {
    if (b <= a) return;
    parts.push(w.v.slice(a, b));
    for (let k = a; k < b; k++) { S.push(w.s[k]!); E.push(w.e[k]!); }
  };
  let last = 0, changed = false;
  for (const m of w.v.matchAll(re)) {
    const pieces = dec(m);
    if (!pieces) continue;
    keep(last, m.index!);
    let o = m.index!;
    for (const [t, len] of pieces) {
      parts.push(t);
      for (let k = 0; k < t.length; k++) { S.push(w.s[o]!); E.push(w.e[o + len - 1]!); }
      o += len;
    }
    last = o;
    changed = true;
  }
  if (!changed) return w;
  keep(last, w.v.length);
  return { v: parts.join(''), s: Int32Array.from(S), e: Int32Array.from(E) };
}
const MARKERS = /[*`~]+/g;
const isMarker = (c: string | undefined) => c === '*' || c === '`' || c === '~';

/**
 * Spans of `text` that carry a non-reserved address, in any form, each with the exact address it stands for.
 * Used for text, raw files, headings, attribute values, mailto: links, file names.
 *  1. The RAW text is searched first: a plain address is taken as written, '%' and '&' included (a%40@corp.org).
 *  2. Then each decoding level (entities, percent escapes, alternately) of the REMAINING text: every address found so
 *     far is cut out (it is one line break in the view: never decoded, never part of another match); the rest is
 *     decoded with an index map back to the raw text, so a match is its exact raw span and its address is the decoded
 *     text, character for character (a*b%40corp.org -> a*b@corp.org).
 *  3. Last, the remaining text without the Markdown markers * ` ~ (alice**@**corp.org in raw Markdown; the span takes
 *     the markers around it): only strings that hold an address at no level above get here.
 * Spans are disjoint and sorted.
 */
export function scanEmails(text: string): Span[] {
  if (!/[@%&]/.test(text)) return [];
  const n = text.length;
  let w: View = { v: text, s: new Int32Array(n), e: new Int32Array(n) };
  for (let k = 0; k < n; k++) { w.s[k] = k; w.e[k] = k + 1; }
  const out: Span[] = [];
  const taken = new Uint8Array(n + 1); // raw characters of the spans found so far
  const collect = (markers = false) => {
    const found = findEmails(w.v);
    if (found.length === 0) return;
    const parts: string[] = [], S: number[] = [], E: number[] = [];
    let last = 0;
    for (const f of found) {
      const end = f.index + f.length;
      let start = w.s[f.index]!, stop = w.e[end - 1]!;
      if (markers) {
        while (start > 0 && isMarker(text[start - 1]) && !taken[start - 1]) start--;
        while (isMarker(text[stop]) && !taken[stop]) stop++;
      }
      taken.fill(1, start, stop);
      out.push({ start, end: stop, addrs: [f.addr] });
      parts.push(w.v.slice(last, f.index), '\n');
      for (let k = last; k < f.index; k++) { S.push(w.s[k]!); E.push(w.e[k]!); }
      S.push(w.s[f.index]!); E.push(w.e[end - 1]!);
      last = end;
    }
    parts.push(w.v.slice(last));
    for (let k = last; k < w.v.length; k++) { S.push(w.s[k]!); E.push(w.e[k]!); }
    w = { v: parts.join(''), s: Int32Array.from(S), e: Int32Array.from(E) };
  };
  collect();
  for (let i = 0, idle = 0; i < MAX_STEPS && idle < 2; i++) {
    const d = i % 2 === 0
      ? rewrite(w, ENTITY_RE, (m) => { const c = entityChar(m[1], m[2], m[3]); return c === null ? null : [[c, m[0].length]]; })
      : rewrite(w, PERCENT_RE, (m) => percentPieces(m[0]));
    if (d === w) { idle++; continue; }
    idle = 0;
    w = d;
    collect();
  }
  const md = rewrite(w, MARKERS, (m) => [['', m[0].length]]);
  if (md !== w) { w = md; collect(true); }
  return out.sort((a, b) => a.start - b.start);
}
/** Replaces every address span (any form) of `text` by `rep`. */
export function maskEmails(text: string, rep: string): string {
  let out = '', last = 0;
  for (const s of scanEmails(text)) { out += text.slice(last, s.start) + rep; last = s.end; }
  return out + text.slice(last);
}

/**
 * Gate: every non-reserved address in `text`, looked for in the raw text, in its per-block text (inline tags stripped)
 * and in each decoding level of both (entities, percent escapes, alternately, up to a fixed point).
 */
export function emailHits(text: string): string[] {
  const hits = new Set<string>();
  const look = (t: string) => { for (const f of findEmails(t)) hits.add(f.addr); };
  for (const view of [text, blockText(text)]) {
    look(view);
    decodeLevels(view, look);
  }
  return [...hits];
}
