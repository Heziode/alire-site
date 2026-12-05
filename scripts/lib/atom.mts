// Hand-written Atom 1.0 (RFC 4287). No dependency: the only dynamic parts are text nodes and attribute values,
// both escaped by xmlEscape().

/**
 * Escapes & < > " ' and replaces every code point XML 1.0 forbids (C0 controls except TAB/LF/CR, lone surrogates,
 * U+FFFE/U+FFFF) with U+FFFD. The replacement is lossy by necessity: such characters cannot be written in XML at all.
 */
export function xmlEscape(s: string): string {
  return s
    .replace(/[^\t\n\r\x20-퟿-�\u{10000}-\u{10FFFF}]/gu, '�')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export interface AtomEntry {
  /** Absolute IRI, stable across builds and hosts (we use tag: URIs). */
  id: string;
  title: string;
  /** RFC 3339 date-time. */
  updated: string;
  /** URI reference of the HTML page, relative to the feed document (resolved by the reader against the feed URL). */
  href: string;
  summary: string | null;
  categories: string[];
}

export interface AtomFeed {
  id: string;
  title: string;
  subtitle: string;
  /** Relative URI reference of the feed itself (rel="self"). */
  selfHref: string;
  /** Relative URI reference of the HTML page the feed describes (rel="alternate"). */
  alternateHref: string;
  authorName: string;
  /** RFC 3339; the caller derives it from data (newest entry), never from the clock. */
  updated: string;
  entries: AtomEntry[];
}

export function atomXml(f: AtomFeed): string {
  const e = xmlEscape;
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <id>${e(f.id)}</id>`,
    `  <title>${e(f.title)}</title>`,
    `  <subtitle>${e(f.subtitle)}</subtitle>`,
    `  <updated>${e(f.updated)}</updated>`,
    `  <author><name>${e(f.authorName)}</name></author>`,
    `  <link rel="self" type="application/atom+xml" href="${e(f.selfHref)}"/>`,
    `  <link rel="alternate" type="text/html" href="${e(f.alternateHref)}"/>`,
  ];
  for (const x of f.entries) {
    lines.push(
      '  <entry>',
      `    <id>${e(x.id)}</id>`,
      `    <title>${e(x.title)}</title>`,
      `    <updated>${e(x.updated)}</updated>`,
      `    <link rel="alternate" type="text/html" href="${e(x.href)}"/>`,
      ...x.categories.map((c) => `    <category term="${e(c)}"/>`),
      ...(x.summary ? [`    <summary type="text">${e(x.summary)}</summary>`] : []),
      '  </entry>',
    );
  }
  lines.push('</feed>', '');
  return lines.join('\n');
}
