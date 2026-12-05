// Plaintext e-mail detection shared by the dist gate and its unit test. Entities are decoded BEFORE matching, so
// `a&#64;b.com`, `a&#x40;b.com` and `a&commat;b.com` count as plaintext addresses (and are never an accepted mask).
const NAMED: Record<string, string> = { commat: '@', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", period: '.', dot: '.', hyphen: '-', dash: '-' };
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g, (m, dec, hex, name) => {
    if (dec !== undefined || hex !== undefined) {
      const cp = dec !== undefined ? Number(dec) : parseInt(hex, 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[name] ?? m;
  });
}
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** Addresses found in the text or, after entity decoding (repeated until stable, for &amp;#64;), in its decoded form. */
export function emailHits(text: string): string[] {
  let t = text;
  const hits = new Set<string>(t.match(EMAIL) ?? []);
  for (let i = 0; i < 3; i++) {
    const d = decodeEntities(t);
    if (d === t) break;
    t = d;
    for (const m of t.match(EMAIL) ?? []) hits.add(m);
  }
  return [...hits];
}
