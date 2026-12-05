// Every element with class "fact", "chip" or "freshness" must contain a <time datetime="..."> (doc 11:324-326).
//   usage: node tools/check-dates.mjs [dist-dir]   (default: dist)
import { classes, attr, htmlFiles, isMain, line, parseHtml, rel, runCli, visitNodes } from './lib/common.mjs';

const TARGET = new Set(['fact', 'chip', 'freshness']);

export function lint([root]) {
  const violations = [];
  for (const file of htmlFiles(root)) {
    visitNodes(parseHtml(file), (n) => {
      if (!n.tagName) return;
      const hit = classes(n).find((c) => TARGET.has(c));
      if (!hit) return;
      let ok = false;
      visitNodes(n, (d) => {
        if (d !== n && d.tagName === 'time' && (attr(d, 'datetime') ?? '').trim() !== '') ok = true;
      });
      if (!ok) violations.push({ file: rel(root, file), line: line(n), rule: 'dates', message: `<${n.tagName} class="${hit}"> has no <time datetime> inside` });
    });
  }
  return violations;
}

if (isMain(import.meta.url)) process.exit(runCli('check-dates', lint, [process.argv[2] ?? 'dist']));
