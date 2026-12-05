/** Flat heading list -> nested tree by depth (kramdown {:toc} shape). A jump of several levels nests once per step. */
export interface TocHeading { depth: number; id: string; text: string }
export interface TocNode { id: string; text: string; children: TocNode[] }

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
