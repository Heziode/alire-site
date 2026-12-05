/**
 * Long-description rendering (SPEC-DIGEST §6). Used by src/pages/crates/[name].astro.
 * - Plain Markdown (GFM) → HTML. Never MDX, never evaluated as a template/component.
 * - Literal-content invariant: raw HTML in the source (`<script>`, `<Foo/>`) is turned into TEXT,
 *   so it shows literally; `{{ x }}` / `{% %}` are plain text for this pipeline.
 * - Output passes rehype-sanitize (GitHub schema: drops javascript:/data: URLs, event handlers).
 * - User links get rel="nofollow ugc noopener noreferrer".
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

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(rawHtmlAsText)
  .use(remarkRehype)
  .use(rehypeSanitize)
  .use(userLinkRel)
  .use(rehypeStringify);

export function renderMarkdown(src: string): string {
  return String(processor.processSync(src));
}
