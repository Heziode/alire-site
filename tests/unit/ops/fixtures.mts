// Fixture alire-index clones (real git) shared by the ops tests.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
export function writeManifest(dir: string, crate: string, version: string, body?: string) {
  const f = join(dir, 'index', crate.slice(0, 2), crate, `${crate}-${version}.toml`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, body ?? `name = "${crate}"\nversion = "${version}"\ndescription = "d"\n`);
  return f;
}
export function fixtureIndex(crates: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'idx-'));
  git(dir, 'init', '--quiet', '-b', 'stable-1.4.0');
  for (const c of crates) writeManifest(dir, c, '1.0.0');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

