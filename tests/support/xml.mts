// Minimal STRICT XML 1.0 well-formedness checker + tree builder for the Atom feed tests (no XML parser is available as a
// dependency: parse5 is HTML-only). Accepts exactly what atom.mts emits: one XML declaration, elements, double-quoted
// attributes, text, and the five predefined entities. Anything else throws.
export interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const FORBIDDEN = /[^\t\n\r\x20-퟿-�\u{10000}-\u{10FFFF}]/u;
const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;

function unescape(s: string): string {
  if (/</.test(s)) throw new Error(`raw "<" in character data: ${s}`);
  return s.replace(/&([^;&\s]*);?/g, (m, e: string) => {
    if (!m.endsWith(';') || !(e in ENT)) throw new Error(`bad entity reference: ${m}`);
    return ENT[e]!;
  });
}

export function parseXml(doc: string): XmlNode {
  if (FORBIDDEN.test(doc)) throw new Error('character not allowed in XML 1.0');
  const decl = /^<\?xml version="1\.0" encoding="utf-8"\?>\n/.exec(doc);
  if (!decl) throw new Error('missing/odd XML declaration');
  let i = decl[0].length;
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const TOKEN = /<(\/?)([^\s<>/=]+)((?:\s+[^\s<>/=]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  TOKEN.lastIndex = i;
  while (i < doc.length) {
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(doc);
    if (!m) throw new Error(`not well-formed at offset ${i}: ${doc.slice(i, i + 40)}`);
    i = TOKEN.lastIndex;
    if (m[5] !== undefined) {
      const t = unescape(m[5]);
      if (stack.length === 0) { if (t.trim() !== '') throw new Error('text outside the root element'); continue; }
      stack.at(-1)!.text += t;
      continue;
    }
    const [, close, name, attrText, selfClose] = m;
    if (!NAME.test(name!)) throw new Error(`bad name ${name}`);
    if (close) {
      if (stack.length === 0 || stack.at(-1)!.name !== name) throw new Error(`mismatched </${name}>`);
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of attrText!.matchAll(/\s+([^\s=]+)="([^"]*)"/g)) {
      if (a[1]! in attrs) throw new Error(`duplicate attribute ${a[1]}`);
      attrs[a[1]!] = unescape(a[2]!);
    }
    const node: XmlNode = { name: name!, attrs, children: [], text: '' };
    if (stack.length) stack.at(-1)!.children.push(node);
    else if (root) throw new Error('second root element');
    else root = node;
    if (!selfClose) stack.push(node);
  }
  if (stack.length) throw new Error(`unclosed <${stack.at(-1)!.name}>`);
  if (!root) throw new Error('no root element');
  return root;
}
