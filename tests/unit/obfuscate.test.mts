import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeEmail, decodeEmail, parseMaintainer } from '../../scripts/lib/obfuscate.mts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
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
  // The emitted form of a maintainer that is only an address (synthetic manifest; the live index is scanned below).
  const syn = buildOutputs(buildCrates([parseManifest('m-1.0.0.toml', 'm', '1.0.0', 'name = "m"\nversion = "1.0.0"\nmaintainers = ["a@x.org"]\n')]), { commit: 'x', committed_at: 'y', branch: 'z' });
  const m = syn.api.get('crates/m.json')!;
  assert.ok(!m.includes('a@x.org'));
  assert.ok(m.includes('"maintainers":[{"name":null,"email_obf":"'));
  const re = /[A-Za-z0-9._+-]+@[A-Za-z0-9-]+\.[A-Za-z]/;
  for (const [k, v] of o.api) assert.ok(!re.test(v), k);
  assert.ok(!re.test(JSON.stringify(real().crates)));
});

// ---- dette 007 (b): an address embedded in a NAME is extracted into email_obf, never published as a name -----------------
test('parseMaintainer: an address inside the name is cut out into email_obf (any form the shared detector knows)', () => {
  const A = 'jo@acme-mail.io';
  const warns: string[] = [];
  const w = (m: string) => warns.push(m);
  assert.deepEqual(parseMaintainer(`Contact ${A}`, w), { name: 'Contact', email_obf: encodeEmail(A) });
  assert.deepEqual(parseMaintainer(`Contact (${A}) team`, w), { name: 'Contact team', email_obf: encodeEmail(A) });
  assert.deepEqual(parseMaintainer(`Contact [${A}]`, w), { name: 'Contact', email_obf: encodeEmail(A) });
  assert.deepEqual(parseMaintainer(`jo&#64;acme-mail.io desk`, w), { name: 'desk', email_obf: encodeEmail(A) }, 'entity-encoded @ at the start');
  assert.deepEqual(parseMaintainer(`Contact jo&#64;acme-mail.io`, w), { name: 'Contact', email_obf: encodeEmail(A) });
  assert.deepEqual(parseMaintainer(`Contact jo%40acme-mail.io`, w), { name: 'Contact', email_obf: encodeEmail(A) });
  // the name is the whole entry: nothing left of it
  assert.deepEqual(parseMaintainer(`${A} `, w), { name: null, email_obf: encodeEmail(A) });
  // "Name <addr>" keeps its address; a second address in the name is dropped from the name, with a warning
  assert.deepEqual(parseMaintainer(`Team ${A} <ann@acme-mail.io>`, w), { name: 'Team', email_obf: encodeEmail('ann@acme-mail.io') });
  assert.equal(warns.length, 0, 'no warning for a single address in the name');
  assert.deepEqual(parseMaintainer(`Two ${A} and ann@acme-mail.io`, w), { name: 'Two and', email_obf: encodeEmail(A) });
  assert.deepEqual(warns, ['maintainer "Two and": 2 addresses in the name, only the first is kept']);
  // untouched: names without an address, reserved example domains
  assert.deepEqual(parseMaintainer('Just A Name', w), { name: 'Just A Name', email_obf: null });
  assert.deepEqual(parseMaintainer('Contact someone@example.org', w), { name: 'Contact someone@example.org', email_obf: null });
});

test('dette 007 (b): api/v1/crates/<name>.json and the page data no longer carry an address held in a name', () => {
  const A = 'jo@acme-mail.io';
  const m = parseManifest('foo-1.0.0.toml', 'foo', '1.0.0', `name = "foo"\nversion = "1.0.0"\nmaintainers = ["Contact ${A}", "Team ${A} <ann@acme-mail.io>"]\nauthors = ["Written by ${A}"]\n`, 'fo');
  const crates = buildCrates([m]);
  const o = buildOutputs(crates, { commit: 'x', committed_at: 'y', branch: 'z' });
  const json = o.api.get('crates/foo.json')!;
  assert.ok(!json.includes('acme-mail'), json);
  assert.deepEqual(JSON.parse(json).maintainers.map((p: any) => [p.name, decodeEmail(p.email_obf)]), [['Contact', A], ['Team', 'ann@acme-mail.io']]);
  assert.deepEqual(JSON.parse(json).authors.map((p: any) => [p.name, decodeEmail(p.email_obf)]), [['Written by', A]]);
  for (const [k, v] of o.api) assert.ok(!v.includes('acme-mail'), k);
  assert.ok(!JSON.stringify(crates).includes('acme-mail'));
});
