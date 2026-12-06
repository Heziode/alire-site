// CSP as <meta> for hosts that ignore _headers (GitHub Pages): derived from the same buildCsp(), minus what a meta policy cannot carry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'parse5';
import { META_FORBIDDEN_DIRECTIVES, buildCsp, buildMetaCsp, injectMetaCsp, scanInline } from '../../scripts/write-headers.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const csp = buildCsp({ scriptHashes: ["'sha256-abc='"], styleHashes: ["'sha256-def='"] });
const names = (c: string) => c.split('; ').map((d) => d.split(' ')[0]);

test('meta CSP = header CSP minus frame-ancestors/report-uri/report-to/sandbox, same order, same values', () => {
  const meta = buildMetaCsp(csp);
  for (const bad of ['frame-ancestors', 'report-uri', 'report-to', 'sandbox']) assert.ok(!names(meta).includes(bad), bad);
  assert.deepEqual(META_FORBIDDEN_DIRECTIVES, ['frame-ancestors', 'report-uri', 'report-to', 'sandbox']);
  assert.ok(names(csp).includes('frame-ancestors'), 'the header keeps it');
  assert.deepEqual(meta.split('; '), csp.split('; ').filter((d) => !d.startsWith('frame-ancestors')));
  for (const must of ['default-src', 'script-src', 'style-src', 'img-src', 'connect-src', 'object-src', 'base-uri', 'form-action']) assert.ok(names(meta).includes(must), must);
  assert.ok(meta.includes("'sha256-abc='") && meta.includes("'sha256-def='"));
});

test('injectMetaCsp: first child of <head>, one tag, idempotent, inline script hashes still match', async () => {
  const html = '<!doctype html><html><head><meta charset="utf-8"><script>var a=1</script></head><body></body></html>';
  const out = injectMetaCsp(html, csp);
  assert.ok(out.includes('<head><meta http-equiv="Content-Security-Policy" data-alire-csp content="'));
  assert.equal(out.split('http-equiv="Content-Security-Policy"').length, 2);
  assert.equal(injectMetaCsp(out, csp), out);
  const head = (parse(out) as any).childNodes.find((n: any) => n.nodeName === 'html').childNodes.find((n: any) => n.nodeName === 'head');
  const first = head.childNodes[0];
  assert.equal(first.nodeName, 'meta');
  assert.equal(first.attrs.find((a: any) => a.name === 'content').value, buildMetaCsp(csp));
  const dir = mkdtempSync(join(tmpdir(), 'metacsp-'));
  try {
    writeFileSync(join(dir, 'a.html'), html);
    const before = [...(await scanInline(dir)).scripts.keys()];
    writeFileSync(join(dir, 'a.html'), out);
    assert.deepEqual([...(await scanInline(dir)).scripts.keys()], before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.throws(() => injectMetaCsp('<p>no head</p>', csp), /no <head>/);
});

test('injectMetaCsp: a second injection with a changed policy replaces the generated tag (no stale policy, still one tag)', () => {
  const html = '<!doctype html><html><head><title>t</title></head><body></body></html>';
  const first = injectMetaCsp(html, csp);
  const csp2 = buildCsp({ scriptHashes: ["'sha256-NEW='"], styleHashes: [] });
  const second = injectMetaCsp(first, csp2);
  assert.notEqual(second, first);
  assert.ok(second.includes("'sha256-NEW='") && !second.includes("'sha256-abc='"));
  assert.equal(second.split('http-equiv="Content-Security-Policy"').length, 2);
  assert.equal(second, injectMetaCsp(html, csp2), 'same as a fresh injection');
});
