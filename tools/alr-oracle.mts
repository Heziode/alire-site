// Lot F3, out of the build: compare the indicative license-tree resolution (scripts/lib/license-tree.mts) with alr's joint solution on the
// frozen index, for a few releases. Read-only: alr runs with a THROWAWAY settings folder (never the user's global configuration), offline
// (-n), on the local index. Usage:
//   node tools/alr-oracle.mts [--alr <path>] [--settings <tmp dir>] [<crate>=<version> ...]
// Defaults: alr = $ALR or `alr`, settings = a new temp dir, index = $ALIRE_INDEX_DIR or ../.cache/alire-index, releases = SAMPLE below.
// Output: one line per release: "same" (every crate of alr's solution is in the tree at the same version, a virtual dependency counting
// when alr's provider is one of its alternatives), or the differences. The tree lists more than alr (every case() branch, every provider):
// those extras are expected and are not reported as differences.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIndex } from '../scripts/lib/manifest.mts';
import { buildLicenseGraph, licenseTree, type LicenseNode } from '../scripts/lib/license-tree.mts';

const SAMPLE = [
  'hal=1.0.0', 'tzif=3.0.3', 'termicap=1.0.1', 'spat=1.3.0', 'vss=23.0.0', 'mathpaqs=20260205.0.0', 'ashell=3.0.0',
  'libadalang=26.0.0', 'aws=25.2.0', 'dynamo=1.4.0', 'button_led_weact_stm32g474=0.1.0', 'gnoga_demo=2.2.3',
];

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const alr = opt('--alr') ?? process.env.ALR ?? 'alr';
const settings = opt('--settings') ?? mkdtempSync(join(tmpdir(), 'alr-oracle-'));
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const indexDir = resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index');
const releases = args.length > 0 ? args : SAMPLE;

const run = (a: string[]) => execFileSync(alr, ['-n', '-s', settings, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
try { run(['index', '--add', `file://${indexDir}`, '--name', 'frozen']); } catch { /* already added to this settings folder */ }

const graph = buildLicenseGraph(readIndex(join(indexDir, 'index')));

/** alr's solution: crate -> { version, provider } from "Dependencies (solution):" (e.g. "gnat=16.2.0-pre0 (gnat_native)"). */
function alrSolution(spec: string): Map<string, { version: string; provider: string | null }> | string {
  let out: string;
  try { out = run(['show', '--solve', spec]); } catch (e) { return `alr failed: ${String((e as { stderr?: string }).stderr ?? e).trim().split('\n').pop()}`; }
  const block = /Dependencies \(solution\):\n((?: {3}\S.*\n)*)/.exec(out)?.[1] ?? '';
  const sol = new Map<string, { version: string; provider: string | null }>();
  for (const line of block.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^(\S+?)=(\S+)(?: \((\S+)\))?/.exec(line);
    if (m) sol.set(m[1]!, { version: m[2]!, provider: m[3] ?? null });
  }
  const ext = /Dependencies \(external\):\n((?: {3}\S.*\n)*)/.exec(out)?.[1] ?? '';
  for (const line of ext.split('\n').map((l) => l.trim()).filter(Boolean)) sol.set(line.split(/[\s*^~=<>]/)[0]!, { version: '(external)', provider: null });
  return sol;
}

const lines: string[] = [];
for (const spec of releases) {
  const [crate, version] = spec.split('=') as [string, string];
  const t = licenseTree(graph, crate, version);
  const inTree = new Map<string, Set<string>>(); // crate -> versions in the tree (alternatives and case() branches included)
  const virtuals = new Map<string, Set<string>>(); // virtual name -> provider@version alternatives
  const add = (m: Map<string, Set<string>>, k: string, v: string) => (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
  const walk = (n: LicenseNode) => {
    if (n.version) add(inTree, n.crate, n.version);
    if (n.status === 'external') add(inTree, n.crate, '(external)');
    if (n.status === 'virtual') for (const c of n.children) add(virtuals, n.crate, `${c.crate}@${c.version ?? '(external)'}`);
    n.children.forEach(walk);
  };
  walk(t.root);
  const sol = alrSolution(spec);
  if (typeof sol === 'string') { lines.push(`${spec}: ${sol}`); continue; }
  const diffs: string[] = [];
  for (const [name, s] of sol) {
    if (s.provider) {
      const alts = virtuals.get(name);
      if (!alts || !alts.has(`${s.provider}@${s.version}`)) diffs.push(`${name}: alr ${s.provider} ${s.version}, tree ${alts ? [...alts].join(' | ') : 'no virtual node'}`);
      continue;
    }
    const vs = inTree.get(name);
    if (!vs) diffs.push(`${name}: alr ${s.version}, not in the tree`);
    else if (!vs.has(s.version)) diffs.push(`${name}: alr ${s.version}, tree ${[...vs].join(' | ')}`);
  }
  lines.push(`${spec}: ${diffs.length === 0 ? `same (${sol.size} crates in alr's solution, ${t.nodes} nodes in the tree)` : diffs.join('; ')}`);
}
console.log(lines.join('\n'));
