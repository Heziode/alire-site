import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OLD_PAGE_STUBS_MAX, oldPageNumbers, writeStubs } from '../../scripts/write-stubs.mjs';

const dist = (crates: string[]) => {
  const d = mkdtempSync(join(tmpdir(), 'stubs-'));
  mkdirSync(join(d, 'crates'), { recursive: true });
  mkdirSync(join(d, 'api/v1'), { recursive: true });
  writeFileSync(join(d, 'api/v1/index.json'), JSON.stringify({ crates: crates.map((name) => ({ name })) }));
  for (const c of crates) writeFileSync(join(d, 'crates', `${c}.html`), '<html></html>');
  return d;
};

test('old crates/page-N.html stubs cover a FIXED range, whatever the current crate count', async () => {
  for (const names of [[], ['a'], Array.from({ length: 120 }, (_, i) => `c${i}`)]) {
    const d = dist(names);
    await writeStubs(d);
    assert.deepEqual(oldPageNumbers().slice(0, 3), [2, 3, 4]);
    for (let n = 2; n <= OLD_PAGE_STUBS_MAX; n++) {
      const f = join(d, 'crates', `page-${n}.html`);
      assert.ok(existsSync(f), `${names.length} crates: page-${n}.html`);
      assert.match(readFileSync(f, 'utf8'), /<meta http-equiv="refresh" content="0; url=\.\.\/crates\.html">/);
    }
    assert.equal(existsSync(join(d, 'crates', `page-${OLD_PAGE_STUBS_MAX + 1}.html`)), false);
    assert.equal(existsSync(join(d, 'crates', 'page-1.html')), false, 'page 1 was crates.html itself');
  }
  assert.ok(OLD_PAGE_STUBS_MAX >= 18, 'at least the 18 pages published at 870 crates');
});
