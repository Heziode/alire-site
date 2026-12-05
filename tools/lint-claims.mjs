// Forbidden claims in rendered text (doc 11:327-329): \bproved\b, \bproven\b, official, endorsed, zero-touch.
// The rule targets the SITE'S OWN wording. Excluded subtrees (text we render but did not write):
//  - [data-user-content]: crate authors' content (descriptions, long descriptions);
//  - [data-upstream-content]: the rendered body of the upstream alire-project documentation (/docs/, set only on the
//    body container in src/components/DocsView.astro). The docs chrome around it (titles, notices, navigation, TOC) is
//    ours and stays linted. Only THIS linter knows the attribute: the URL rewriter and the other linters ignore it.
// <script>/<style> bodies are not rendered text.
//   usage: node tools/lint-claims.mjs [dist-dir]
import { hasAttr, htmlFiles, isMain, line, parseHtml, rel, runCli, visitNodes } from './lib/common.mjs';

export const CLAIMS = /\bproved\b|\bproven\b|official|endorsed|zero-touch/i;

export function lint([root]) {
  const violations = [];
  for (const file of htmlFiles(root)) {
    visitNodes(parseHtml(file), (n) => {
      if (n.tagName && (hasAttr(n, 'data-user-content') || hasAttr(n, 'data-upstream-content') || n.tagName === 'script' || n.tagName === 'style')) return false;
      if (n.nodeName === '#text') {
        const m = CLAIMS.exec(n.value);
        if (m) violations.push({ file: rel(root, file), line: line(n) + (n.value.slice(0, m.index).match(/\n/g)?.length ?? 0), rule: 'claims', message: `forbidden claim "${m[0]}"` });
      }
    });
  }
  return violations;
}

if (isMain(import.meta.url)) process.exit(runCli('lint-claims', lint, [process.argv[2] ?? 'dist']));
