// Index validation and deletion detection (doc 11:255-257, 316-321; criteria 12, 22).
//   node scripts/ops/index-probe.mjs <index-clone-dir> [--since <commit>]   -> JSON on stdout
// probeIndex: every index/**/*.toml must parse as TOML and carry string `name` (and `version`, except `-external.toml`); crate count = distinct
// names of the 2-level layout index/<prefix>/<crate>/. Deletions = `git log --diff-filter=D -- index/` over since..HEAD.
// A manifest that cannot be read or parsed is reported, never skipped; a git failure is thrown (exit 2), never "no deletions".
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';

export function detectDeletions(cloneDir, since, run = (args) => execFileSync('git', args, { cwd: cloneDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) {
  if (!since) return [];
  const out = run(['log', '--diff-filter=D', '--name-only', '--format=', `${since}..HEAD`, '--', 'index/']);
  return [...new Set(out.split('\n').map((l) => l.trim()).filter(Boolean))].sort();
}

export function probeIndex(cloneDir, { since } = {}) {
  const root = join(cloneDir, 'index');
  const parseErrors = [];
  const crates = new Set();
  let manifests = 0;
  for (const prefix of readdirSync(root, { withFileTypes: true })) {
    if (!prefix.isDirectory()) continue;
    for (const crate of readdirSync(join(root, prefix.name), { withFileTypes: true })) {
      if (!crate.isDirectory()) continue;
      crates.add(crate.name);
      for (const f of readdirSync(join(root, prefix.name, crate.name))) {
        if (!f.endsWith('.toml')) continue;
        manifests++;
        const rel = `index/${prefix.name}/${crate.name}/${f}`;
        try {
          const m = parse(readFileSync(join(cloneDir, rel), 'utf8'));
          if (typeof m.name !== 'string' || !m.name) throw new Error('missing string `name`');
          if (!f.endsWith('-external.toml') && (typeof m.version !== 'string' || !m.version)) throw new Error('missing string `version`');
        } catch (e) {
          parseErrors.push({ file: rel, error: String(e.message).split('\n')[0] });
        }
      }
    }
  }
  return { crateCount: crates.size, manifestCount: manifests, parseOk: parseErrors.length === 0, parseErrors, deletions: detectDeletions(cloneDir, since) };
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try {
    const [dir, flag, since] = process.argv.slice(2);
    if (!dir || (flag && flag !== '--since')) throw new Error('usage: index-probe.mjs <dir> [--since <commit>]');
    console.log(JSON.stringify(probeIndex(dir, { since })));
  } catch (e) {
    console.error(`index-probe: ${e.message}`);
    process.exit(2);
  }
}
