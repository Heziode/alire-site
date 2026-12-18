// The CSP is delivered ONLY as <meta> (GitHub Pages sends no custom header): buildCsp() is that policy, written as is by injectMetaCsp().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'parse5';
import { CODE_PAGE, META_FORBIDDEN_DIRECTIVES, buildCsp, injectMetaCsp, scanInline } from '../../scripts/write-headers.mjs';
import { CODE_CONNECT_HOSTS } from '../../src/lib/code-browser/source.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const csp = buildCsp({ scriptHashes: ["'sha256-abc='"], styleHashes: ["'sha256-def='"] });
const names = (c: string) => c.split('; ').map((d) => d.split(' ')[0]);

test('the policy holds every directive a meta policy can enforce, in order, and none that it ignores', () => {
  assert.deepEqual(META_FORBIDDEN_DIRECTIVES, ['frame-ancestors', 'report-uri', 'report-to', 'sandbox']);
  for (const bad of META_FORBIDDEN_DIRECTIVES) assert.ok(!names(csp).includes(bad), bad);
  assert.deepEqual(names(csp), ['default-src', 'script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'object-src', 'base-uri', 'form-action']);
  for (const must of ["default-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "font-src 'self' data:"]) {
    assert.ok(csp.split('; ').includes(must), must);
  }
  assert.ok(!/unsafe-inline|unsafe-eval|\*(?!\.sourceforge\.io)/.test(csp), 'no unsafe-* and no wildcard but *.sourceforge.io');
  assert.ok(csp.includes("script-src 'self' 'sha256-abc='") && csp.includes("style-src 'self' 'sha256-def='"));
});

test('F2 (+ G2b jsDelivr): the Code page policy adds exactly the five forge hosts to connect-src; CODE_PAGE matches crates/<name>/code.html only', () => {
  const code = buildCsp({ scriptHashes: ["'sha256-abc='"], styleHashes: ["'sha256-def='"], connectHosts: [...CODE_CONNECT_HOSTS] });
  assert.equal(code, csp.replace("connect-src 'self'", "connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://gitlab.com https://codeberg.org https://data.jsdelivr.com"));
  assert.ok(!/unsafe-inline|unsafe-eval/.test(code));
  for (const p of ['dist/crates/hal/code.html', 'crates/hal/code.html', 'dist\\crates\\hal\\code.html']) assert.ok(CODE_PAGE.test(p), p);
  for (const p of ['dist/crates/code.html', 'dist/crates/hal.html', 'dist/crates/hal/versions.html', 'dist/crates/hal/code.html.bak', 'dist/docs/crates/x/y/code.html']) {
    assert.equal(CODE_PAGE.test(p), false, p);
  }
});

test('injectMetaCsp refuses a directive a meta policy would silently ignore', () => {
  const html = '<!doctype html><html><head></head><body></body></html>';
  for (const d of ["frame-ancestors 'none'", 'report-uri /r', 'report-to g', 'sandbox']) {
    assert.throws(() => injectMetaCsp(html, `${csp}; ${d}`), /no effect in a <meta> policy/, d);
  }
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
  assert.equal(first.attrs.find((a: any) => a.name === 'content').value, csp);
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
