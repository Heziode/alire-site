// THE e-mail detector, shared by the /docs/ renderer (scripts/lib/docs.mts) and the dist gate (tests/support/emails.mts).
// Owner rule: no address is ever published in plaintext; addresses are rot18+reverse+base64 click-to-reveal buttons.
// Forms detected: plain ASCII, internationalized (Unicode local part, IDN or punycode domain), HTML-entity masked
// (&#64; &#x40; &commat;, also double-escaped), percent-encoded (a%40b.com, UTF-8 escapes), and split by inline markup
// (per-block text with inline tags stripped). Reserved example domains (RFC 2606 / RFC 6761) are not personal data and
// are exempt everywhere (code samples stay readable).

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
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g, (m, dec, hex, name) => {
    if (dec !== undefined || hex !== undefined) {
      const cp = dec !== undefined ? Number(dec) : parseInt(hex, 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[name] ?? m;
  });
}
/** Lenient percent-decoding (never throws): each run of %XX escapes is decoded as UTF-8 (invalid bytes -> U+FFFD). */
export function decodePercent(s: string): string {
  return s.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => Buffer.from(run.replace(/%/g, ''), 'hex').toString('utf8'));
}
/** Entity + percent decoding, repeated until stable (bounded): &amp;#64; and %2540 are decoded too. */
export function decodeAll(s: string): string {
  let t = s;
  for (let i = 0; i < 4; i++) {
    const d = decodePercent(decodeEntities(t));
    if (d === t) break;
    t = d;
  }
  return t;
}

/** Inline (phrasing) elements: they do not separate words. Every other tag is a block boundary. */
export const INLINE_TAGS = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'i', 'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);
const INLINE_TAG_RE = new RegExp(`</?(?:${[...INLINE_TAGS].join('|')})(?:\\s[^<>]*)?>`, 'gi');
/** HTML -> per-block text: inline tags removed (so `alice<b>@</b>b.org` reads `alice@b.org`), other tags -> newline. */
export function blockText(html: string): string {
  return html.replace(INLINE_TAG_RE, '').replace(/<\/?[A-Za-z][^<>]*>/g, '\n');
}

// A "token": a maximal run of characters that can belong to an address in any of the masked forms above
// (atext, entity syntax & # ; , percent escapes, Markdown emphasis/code markers * ` ~ inside raw Markdown).
const TOKEN_RE = new RegExp(`[${CH}.!#$%&'*+/=?^_\`{|}~;@-]+`, 'gu');
export interface Span { start: number; end: number; addrs: string[] }
/**
 * Spans of `text` that carry a non-reserved address, in any form. A plain address is located precisely; an encoded or
 * Markdown-split one covers its whole token (the decoded addresses are returned). Used for text, raw files, headings.
 */
export function scanEmails(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const tok = m[0];
    if (!/[@%&]/.test(tok)) continue;
    const at = m.index!;
    const dec = decodeAll(tok);
    const direct = findEmails(tok);
    if (dec === tok && direct.length) {
      for (const f of direct) out.push({ start: at + f.index, end: at + f.index + f.length, addrs: [f.addr] });
      continue;
    }
    const hits = findEmails(dec.replace(/[*`~]/g, ''));
    if (hits.length) out.push({ start: at, end: at + tok.length, addrs: hits.map((h) => h.addr) });
  }
  return out;
}
/** Replaces every address span (any form) of `text` by `rep`. */
export function maskEmails(text: string, rep: string): string {
  let out = '', last = 0;
  for (const s of scanEmails(text)) { out += text.slice(last, s.start) + rep; last = s.end; }
  return out + text.slice(last);
}

/**
 * Gate: every non-reserved address in `text`, looked for in the raw text, in its per-block text (inline tags stripped)
 * and in both after entity + percent decoding (each decoding step is checked, up to a fixed point).
 */
export function emailHits(text: string): string[] {
  const hits = new Set<string>();
  for (const view of [text, blockText(text)]) {
    let t = view;
    for (const f of findEmails(t)) hits.add(f.addr);
    for (let i = 0; i < 4; i++) {
      const d = decodePercent(decodeEntities(t));
      if (d === t) break;
      t = d;
      for (const f of findEmails(t)) hits.add(f.addr);
    }
  }
  return [...hits];
}
