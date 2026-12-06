/** Flat heading list -> nested tree by depth (kramdown {:toc} shape). A jump of several levels nests once per step. */
export interface TocHeading { depth: number; id: string; text: string }
export interface TocNode { id: string; text: string; children: TocNode[] }

/**
 * TOC of one documentation page. Most documents have one h1 (their title) wrapping everything: list its sections, not the title
 * alone. Only an h1 is unwrapped: a page whose single root is a section (no h1, one h2) keeps that section.
 */
export function pageToc(tree: TocNode[], headings: TocHeading[]): TocNode[] {
  const single = tree.length === 1 ? tree[0]! : null;
  return single && headings.some((h) => h.id === single.id && h.depth === 1) ? single.children : tree;
}

export function buildToc(headings: TocHeading[]): TocNode[] {
  const roots: TocNode[] = [];
  const stack: { depth: number; node: TocNode }[] = [];
  for (const h of headings) {
    const node: TocNode = { id: h.id, text: h.text, children: [] };
    while (stack.length && stack[stack.length - 1]!.depth >= h.depth) stack.pop();
    (stack.length ? stack[stack.length - 1]!.node.children : roots).push(node);
    stack.push({ depth: h.depth, node });
  }
  return roots;
}
