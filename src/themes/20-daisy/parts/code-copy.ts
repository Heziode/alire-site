// Theme 20 · the Copy button of every README code block (S2-9, D5), written into the HTML at build time. The crate pages ship no script
// beyond theme-init and site.js (tests/legacy: "zero framework JS"), so the button is hidden here and assets/site.js reveals it
// (`button[data-copy]`: it copies data-copy, and writes its feedback into the status region right after it).
import { hasEmail } from '../../../../scripts/lib/diff-view.mts';

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The text a reader would copy from an HTML fragment: tags out, entities decoded. */
const plainText = (html: string): string =>
  html.replace(/<[^>]*>/g, '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (NAMED[e.toLowerCase()] ?? m));

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const ICONS =
  '<svg data-icon="copy" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1"/><path d="M10.5 5.5v-3a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3"/></svg>' +
  '<svg data-icon="check" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';

/**
 * The README HTML with a Copy button after each `<pre>` block: a `.dz-code` wrapper holding the block, the button (hidden: the socle's
 * site.js shows it) and its status region. The copy target is the block's code element (an id is added when it has none; the id is
 * `user-content-` prefixed, as the README's ids are). A block that holds an address gets no button: its text is never put in an attribute.
 */
export function withCodeCopy(html: string): string {
  let n = 0;
  return html.replace(/<pre(\s[^>]*)?>([\s\S]*?)<\/pre>/g, (whole, attrs: string | undefined, inner: string) => {
    n += 1;
    const text = plainText(inner).replace(/\n$/, '');
    if (hasEmail(text)) return whole;
    const pa = attrs ?? '';
    const code = /<code(\s[^>]*)?>/.exec(inner);
    const have = code ? /\sid="([^"]*)"/.exec(code[1] ?? '')?.[1] : undefined;
    const target = have ?? `user-content-dz-code-${n}`;
    let block: string;
    if (!code) block = `<pre${pa} id="${target}">${inner}</pre>`;
    else if (have) block = `<pre${pa}>${inner}</pre>`;
    else block = `<pre${pa}>${inner.replace(code[0], `<code${code[1] ?? ''} id="${target}">`)}</pre>`;
    return `<div class="dz-code">${block}<button type="button" hidden class="dz-code-copy btn btn-xs" data-slot="copy-button" data-copy="${attr(text)}" data-copy-target="${target}">${ICONS}<span data-copy-label>Copy</span><span class="sr-only"> code block ${n}</span></button><span class="sr-only" role="status" aria-live="polite" data-copy-status></span></div>`;
  });
}
