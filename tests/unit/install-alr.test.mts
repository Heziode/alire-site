// scripts/install-alr.sh exit codes and the build.yml step that acts on them, with NO network: `curl` and `uname` are fakes on
// PATH (a download failure, or bytes that are not the pinned zip). The success path needs the real release: it is proven in a
// Linux container, not here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Fake bin dir: uname answers like a GitHub runner; curl either fails (download error) or writes bytes that are not the pinned zip. */
function fakes(curl: 'fail' | 'timeout' | 'garbage') {
  const bin = mkdtempSync(join(tmpdir(), 'install-alr-bin-'));
  writeFileSync(join(bin, 'uname'), '#!/bin/sh\necho "Linux x86_64"\n');
  const out = 'out=""\nwhile [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then out=$2; shift; fi; shift; done\n';
  writeFileSync(join(bin, 'curl'), {
    fail: '#!/bin/sh\necho "curl: (6) Could not resolve host" >&2\nexit 6\n',
    // a stalled transfer: partial bytes written, then curl's timeout error (28)
    timeout: `#!/bin/sh\n${out}printf "PK partial" > "$out"\necho "curl: (28) Operation timed out" >&2\nexit 28\n`,
    garbage: `#!/bin/sh\n${out}printf "not the alr zip" > "$out"\n`,
  }[curl]);
  for (const f of ['uname', 'curl']) chmodSync(join(bin, f), 0o755);
  return bin;
}

function run(cmd: string[], bin: string, env: Record<string, string> = {}) {
  const r = spawnSync(cmd[0]!, cmd.slice(1), { cwd: root, encoding: 'utf8', env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}` } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

test('install-alr.sh: download failure = exit 3, nothing printed, nothing left; checksum mismatch = exit 1 (fatal), nothing unpacked; usage = 2', () => {
  for (const [kind, code, msg] of [['fail', 3, /download failed/], ['timeout', 3, /download failed/], ['garbage', 1, /CHECKSUM MISMATCH/]] as const) {
    const bin = fakes(kind);
    const dir = mkdtempSync(join(tmpdir(), 'install-alr-dir-'));
    try {
      const r = run(['bash', 'scripts/install-alr.sh', dir], bin);
      assert.equal(r.status, code, `${kind}: ${r.stderr}`);
      assert.equal(r.stdout, '', `${kind}: no path printed`);
      assert.match(r.stderr, msg);
      assert.deepEqual(readdirSync(dir), [], `${kind}: nothing downloaded or unpacked is left`);
    } finally { rmSync(bin, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); }
  }
  assert.equal(run(['bash', 'scripts/install-alr.sh'], '/nonexistent').status, 2);
});

test('install-alr.sh: the real curl call is bounded (connect and total timeouts, bounded retries), fails on HTTP errors, https only', () => {
  const src = readFileSync(join(root, 'scripts/install-alr.sh'), 'utf8');
  const call = /^if ! curl ((?:.*\\\n)*.*)$/m.exec(src)?.[1]?.replace(/\\\n\s*/g, ' ') ?? '';
  for (const flag of ['--fail', "--proto '=https'", "--proto-redir '=https'", '--connect-timeout 20', '--max-time 300', '--retry 2', '--retry-max-time 600']) {
    assert.ok(call.includes(flag), `${flag} in: ${call}`);
  }
  assert.equal((src.match(/^\s*(if ! )?curl /gm) ?? []).length, 1, 'one curl call');
});

/** The exact `run: |` block of the "Install alr" step of build.yml. */
function stepScript(): string {
  const lines = readFileSync(join(root, '.github/workflows/build.yml'), 'utf8').split('\n');
  const at = lines.findIndex((l) => l.trim() === '- name: Install alr (pinned, checksum-verified)');
  assert.ok(at > 0, 'step found');
  assert.equal(lines[at + 1]!.trim(), 'run: |');
  const body: string[] = [];
  const indent = /^\s*/.exec(lines[at + 2]!)![0].length;
  for (const l of lines.slice(at + 2)) {
    if (l.trim() !== '' && /^\s*/.exec(l)![0].length < indent) break;
    body.push(l.slice(indent));
  }
  return body.join('\n');
}

test('build.yml step: a download failure continues without alr (ALR_BIN points at nothing, sync-docs records skipped-alr-not-found); a mismatch fails the step', () => {
  const script = stepScript();
  for (const [kind, code] of [['fail', 0], ['garbage', 1]] as const) {
    const bin = fakes(kind);
    const temp = mkdtempSync(join(tmpdir(), 'install-alr-runner-'));
    const envFile = join(temp, 'github_env');
    writeFileSync(envFile, '');
    try {
      const r = run(['bash', '-e', '-c', script], bin, { RUNNER_TEMP: temp, GITHUB_ENV: envFile });
      assert.equal(r.status, code, `${kind}: ${r.stderr}`);
      const env = readFileSync(envFile, 'utf8');
      if (kind === 'fail') {
        assert.equal(env, `ALR_BIN=${temp}/alr/not-installed\n`);
        assert.match(r.stdout, /::warning::alr download failed/);
        // what sync-docs.sh does with it: `command -v` fails, so the builtins are skipped and recorded
        assert.notEqual(spawnSync('bash', ['-c', `command -v "${temp}/alr/not-installed"`]).status, 0);
      } else assert.equal(env, '', 'no ALR_BIN after a mismatch');
    } finally { rmSync(bin, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); }
  }
});
