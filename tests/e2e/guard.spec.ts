// Negative self-test of the no-real-network guard (tests/e2e/base.ts): runs tests/e2e-guard/bypass.spec.ts in a nested `playwright test`
// and checks that every bypass attempt FAILS with the guard's own error naming the URL, and that the controls pass. A nested run (rather than
// test.fail()) is used so that an attempt failing for any other reason cannot pass as "the guard caught it".
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from './base';

const TARGET = 'https://guard-selftest.invalid/_astro/header-search.abc123.js';
const GUARD = 'no-real-network guard: requests to a real host that no stub answers';
const BYPASSED = `"bypassed": Array [\n+     "${TARGET}",`; // the URL listed under the guard's "bypassed" key
const UNSTUBBED = `"unstubbed": Array [\n+     "${TARGET}",`;
const expected: Record<string, { status: 'passed' | 'failed'; errors?: string[] }> = {
  'bypass: page route with a host-less glob that continues (N2 header-search pattern)': { status: 'failed', errors: [BYPASSED] },
  'bypass: page route that aborts a non-local request itself (N1 readme pattern)': { status: 'failed', errors: [BYPASSED] },
  'bypass: page route that fulfills a non-local request itself': { status: 'failed', errors: [BYPASSED] },
  'bypass: the guard route is removed (context.unrouteAll)': { status: 'failed', errors: [BYPASSED] },
  'bypass: page route that falls back for an unstubbed host (the guard aborts and records it)': { status: 'failed', errors: [UNSTUBBED] },
  'bypass: Node-side request API of the page (page.request.get)': { status: 'failed', errors: [UNSTUBBED] },
  'bypass: Node-side request fixture (request.get)': { status: 'failed', errors: [UNSTUBBED] },
  'bypass: route.fetch() of a non-local request from a page route': { status: 'failed', errors: [UNSTUBBED, BYPASSED] },
  'control: a badge request through a page route that falls back is stubbed by the guard': { status: 'passed' },
  'control: no request at all': { status: 'passed' },
};

interface JsonSpec { title: string; tests: { results: { status: string; errors: { message?: string }[] }[] }[] }
interface JsonSuite { specs?: JsonSpec[]; suites?: JsonSuite[] }
const specsOf = (s: JsonSuite): JsonSpec[] => [...(s.specs ?? []), ...(s.suites ?? []).flatMap(specsOf)];
const plain = (m: string) => m.replace(/\u001b\[[0-9;]*m/g, '');

test('the no-real-network guard cannot be bypassed: every attempt in tests/e2e-guard/bypass.spec.ts fails with the guard error naming the URL', async () => {
  test.setTimeout(180_000);
  const dir = mkdtempSync(join(tmpdir(), 'guard-selftest-'));
  try {
    const report = join(dir, 'report.json');
    // own output dir: the nested run must not clean the main run's test-results/
    const run = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--config=tests/e2e-guard/playwright.config.ts', '--reporter=json', `--output=${join(dir, 'out')}`],
      { env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: report, FORCE_COLOR: '0' }, encoding: 'utf8', timeout: 170_000 });
    expect(run.status, `the nested run fails (its bypass tests must fail)\n${run.stderr}`).toBe(1);
    const specs = (JSON.parse(readFileSync(report, 'utf8')) as { suites: JsonSuite[] }).suites.flatMap(specsOf);
    const got = Object.fromEntries(specs.map((s) => {
      const r = s.tests[0]!.results[0]!;
      return [s.title, { status: r.status, error: r.errors.map((e) => plain(e.message ?? '')).join('\n') }];
    }));
    expect(Object.keys(got).sort()).toEqual(Object.keys(expected).sort());
    for (const [title, want] of Object.entries(expected)) {
      expect(got[title]!.status, `${title}\n${got[title]!.error}`).toBe(want.status);
      if (want.status === 'passed') continue;
      expect(got[title]!.error, title).toContain(GUARD);
      for (const e of want.errors!) expect(got[title]!.error, title).toContain(e);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
