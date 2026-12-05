// Forbidden claims in rendered text (doc 11:327-329): \bproved\b, \bproven\b, official, endorsed, zero-touch.
// Text inside [data-user-content] subtrees is user content and excluded; <script>/<style> bodies are not rendered text.
//   usage: node tools/lint-claims.mjs [dist-dir]
import { hasAttr, htmlFiles, isMain, line, parseHtml, rel, runCli, visitNodes } from './lib/common.mjs';

export const CLAIMS = /\bproved\b|\bproven\b|official|endorsed|zero-touch/i;

export function lint([root]) {
  const violations = [];
  for (const file of htmlFiles(root)) {
    visitNodes(parseHtml(file), (n) => {
      if (n.tagName && (hasAttr(n, 'data-user-content') || n.tagName === 'script' || n.tagName === 'style')) return false;
      if (n.nodeName === '#text') {
        const m = CLAIMS.exec(n.value);
        if (m) violations.push({ file: rel(root, file), line: line(n) + (n.value.slice(0, m.index).match(/\n/g)?.length ?? 0), rule: 'claims', message: `forbidden claim "${m[0]}"` });
      }
    });
  }
  return violations;
}

if (isMain(import.meta.url)) process.exit(runCli('lint-claims', lint, [process.argv[2] ?? 'dist']));
