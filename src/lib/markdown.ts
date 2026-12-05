/**
 * Long-description rendering (SPEC-DIGEST §6). Used by src/pages/crates/[name].astro.
 * - Plain Markdown (GFM) → HTML. Never MDX, never evaluated as a template/component.
 * - Literal-content invariant: raw HTML in the source (`<script>`, `<Foo/>`) is turned into TEXT,
 *   so it shows literally; `{{ x }}` / `{% %}` are plain text for this pipeline.
 * - Output passes rehype-sanitize (GitHub schema: drops javascript:/data: URLs, event handlers).
 * - User links get rel="nofollow ugc noopener noreferrer".
 * - No off-origin <img> is ever emitted (tools/check-third-party.mjs; no visitor tracking): an absolute or
 *   protocol-relative image becomes a plain link to it, its alt text (or "image") as the label. An image that is
 *   itself inside a link becomes plain text (links cannot nest). Images without a usable src are dropped to their alt
 *   text. Relative images stay (same-origin).
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';

export function rawHtmlAsText() {
  return (tree: any) => {
    visit(tree, 'html', (node: any) => {
      node.type = 'text';
    });
  };
}

function userLinkRel() {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      if (node.tagName === 'a' && node.properties?.href) {
        node.properties.rel = ['nofollow', 'ugc', 'noopener', 'noreferrer'];
      }
      // Demote headings so the page keeps a single <h1> and a sane outline (h3+).
      const m = /^h([1-6])$/.exec(node.tagName);
      if (m) node.tagName = `h${Math.min(6, Number(m[1]) + 2)}`;
    });
  };
}

const OFF_ORIGIN = /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i;
const textOf = (img: any) => (typeof img.properties?.alt === 'string' && img.properties.alt.trim() !== '' ? img.properties.alt.trim() : 'image');

/** Remote images become links; see the header comment. Runs after sanitize, so `src` is already scheme-checked. */
function remoteImagesAsLinks() {
  const walk = (node: any, inLink: boolean) => {
    if (!node.children) return;
    node.children = node.children.map((child: any) => {
      if (child.type === 'element' && child.tagName === 'img') {
        const src = child.properties?.src;
        if (typeof src !== 'string' || src.trim() === '') return { type: 'text', value: textOf(child) === 'image' ? '' : textOf(child) };
        if (OFF_ORIGIN.test(src)) {
          const label = { type: 'text', value: textOf(child) };
          if (inLink) return label;
          return { type: 'element', tagName: 'a', properties: { href: src, rel: ['nofollow', 'ugc', 'noopener', 'noreferrer'] }, children: [label] };
        }
        return child;
      }
      walk(child, inLink || (child.type === 'element' && child.tagName === 'a'));
      return child;
    });
  };
  return (tree: any) => walk(tree, false);
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(rawHtmlAsText)
  .use(remarkRehype)
  .use(rehypeSanitize)
  .use(userLinkRel)
  .use(remoteImagesAsLinks)
  .use(rehypeStringify);

export function renderMarkdown(src: string): string {
  return String(processor.processSync(src));
}
