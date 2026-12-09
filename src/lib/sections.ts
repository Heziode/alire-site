// "Sections" jump menu of the crate README tab (D-UX2, zero JS: <details> + anchors). Headings of the sanitized README /
// long-description HTML (src/lib/markdown.ts: demoted h1 -> h3 ... and ids prefixed `user-content-`), read with a real HTML
// parser (parse5), never a regex over markup.
import { parseFragment } from 'parse5';
import { NEW_TAB_HINT_ATTR } from './external-link.ts';

export interface Section { level: 3 | 4 | 5; id: string; text: string }

/** Headings h3-h5 (the author's h1-h3) that carry an id, in document order, with their text content (whitespace collapsed). */
export function sectionsOf(html: string): Section[] {
  const out: Section[] = [];
  // the visually hidden "(opens in a new tab)" of a link in a heading (src/lib/external-link.ts) is not part of the heading's name
  const hint = (n: any) => n.attrs?.some((a: any) => a.name === NEW_TAB_HINT_ATTR);
  const text = (n: any): string => (n.nodeName === '#text' ? n.value : hint(n) ? '' : (n.childNodes ?? []).map(text).join(''));
  const walk = (n: any) => {
    const m = /^h([345])$/.exec(n.nodeName ?? '');
    if (m) {
      const id = n.attrs?.find((a: any) => a.name === 'id')?.value;
      const t = text(n).replace(/\s+/g, ' ').trim();
      if (id && t) out.push({ level: Number(m[1]) as 3 | 4 | 5, id, text: t });
      return;
    }
    for (const c of n.childNodes ?? []) walk(c);
    if (n.content) walk(n.content); // <template>
  };
  walk(parseFragment(html));
  return out;
}
