// Fails when dist/ exceeds size_budget_mb of config/thresholds.toml (doc 11:244-245). Exit 1 over budget, 2 on error.
// The budget keeps the published site under the 1 GB GitHub Pages limit with a margin (see the comment in thresholds.toml).
// Sizes are in MiB (1024 * 1024 bytes), the sum of the file sizes.
//   node scripts/ops/size-budget.mjs [dist]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';

export function dirSize(dir) {
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    total += e.isDirectory() ? dirSize(p) : statSync(p).size;
  }
  return total;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try {
    const dist = process.argv[2] ?? 'dist';
    const budgetMb = parse(readFileSync(new URL('../../config/thresholds.toml', import.meta.url), 'utf8')).size_budget_mb;
    if (typeof budgetMb !== 'number') throw new Error('thresholds.toml size_budget_mb missing');
    const mb = dirSize(dist) / 1024 / 1024;
    console.log(`size-budget: ${dist} is ${mb.toFixed(1)} MB (budget ${budgetMb} MB)`);
    process.exitCode = mb > budgetMb ? 1 : 0;
  } catch (e) {
    console.error(`size-budget: ${e.message}`);
    process.exitCode = 2;
  }
}
