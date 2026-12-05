import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeEmail, decodeEmail, parseMaintainer } from '../../scripts/lib/obfuscate.mts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { real } from './helpers.mts';

test('round-trip ASCII and non-Latin-1 addresses', () => {
  for (const a of ['chouteau@adacore.com', 'a1+b@c.d', 'jöhn@exämple.org', '用户@例子.广告', '😀@x.y']) {
    const o = encodeEmail(a);
    assert.match(o, /^[A-Za-z0-9+/]+=*$/);
    assert.ok(!o.includes('@'));
    assert.equal(decodeEmail(o), a);
  }
});
test('encoding steps are as specified (rot18 of base64 of reversed)', () => {
  // reverse("ab") = "ba"; base64 = "YmE="; rot13 letters, rot5 digits -> "LzR="
  assert.equal(encodeEmail('ab'), 'LzR=');
  assert.equal(decodeEmail('LzR='), 'ab');
});
test('decodeEmail never throws', () => {
  for (const bad of ['', '!!!', '@@', 'A', '====', '\u{1F600}', 'LzR=LzR=']) assert.doesNotThrow(() => decodeEmail(bad));
  assert.equal(decodeEmail('!!!'), null);
  assert.equal(decodeEmail(undefined as unknown as string), null);
});
test('parseMaintainer', () => {
  assert.deepEqual(parseMaintainer('Name <a@b.c>'), { name: 'Name', email_obf: encodeEmail('a@b.c') });
  assert.deepEqual(parseMaintainer('a@b.c'), { name: null, email_obf: encodeEmail('a@b.c') });
  assert.deepEqual(parseMaintainer('Just A Name'), { name: 'Just A Name', email_obf: null });
  assert.deepEqual(parseMaintainer('<a@b.c>'), { name: null, email_obf: encodeEmail('a@b.c') });
  assert.deepEqual(parseMaintainer('Name <>'), { name: 'Name', email_obf: null });
});
test('no plaintext e-mail in any emitted JSON (maintainers, authors, everything)', () => {
  const o = buildOutputs(real().crates, { commit: 'x', committed_at: 'y', branch: 'z' });
  const hal = o.api.get('crates/hal.json')!;
  assert.ok(!hal.includes('chouteau@adacore.com'));
  assert.ok(hal.includes('"maintainers":[{"name":null,"email_obf":"'));
  const re = /[A-Za-z0-9._+-]+@[A-Za-z0-9-]+\.[A-Za-z]/;
  for (const [k, v] of o.api) assert.ok(!re.test(v), k);
  assert.ok(!re.test(JSON.stringify(real().crates)));
});
