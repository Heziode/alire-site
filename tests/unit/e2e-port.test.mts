// Lot P0b: E2E_PORT reading, validation and the derived block of server ports (tests/support/e2e-port.ts).
// Lot P0d: the two ports that menu-links starts itself are derived from the same block (base+4, base+5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_E2E_PORT, E2E_PORT_MAX, e2ePortFrom, e2eServerPorts, e2eSpecPortsFrom } from '../support/e2e-port.ts';

test('unset → 4321, and the block is 4321 to 4324 as before', () => {
  assert.equal(DEFAULT_E2E_PORT, 4321);
  assert.equal(e2ePortFrom(undefined), 4321);
  assert.deepEqual(e2eServerPorts(e2ePortFrom(undefined)), { subpath: 4321, root: 4322, fixture: 4323, fixturePages: 4324 });
});

test('a valid port is read as an integer and moves the whole block', () => {
  assert.equal(e2ePortFrom('4591'), 4591);
  assert.equal(e2ePortFrom('1024'), 1024);
  assert.equal(e2ePortFrom('65530'), 65530);
  assert.deepEqual(e2eServerPorts(4591), { subpath: 4591, root: 4592, fixture: 4593, fixturePages: 4594 });
});

test('the highest base is 65530: the spec ports then end at 65535', () => {
  assert.equal(E2E_PORT_MAX, 65530);
  assert.equal(e2eServerPorts(65530).fixturePages, 65533);
  assert.equal(e2eSpecPortsFrom('65530').menuLinksPreview, 65535);
});

test('unset → menu-links keeps the legacy ports 4411 (dev) and 4412 (preview)', () => {
  assert.deepEqual(e2eSpecPortsFrom(undefined), { menuLinksDev: 4411, menuLinksPreview: 4412 });
});

test('a custom base derives the menu-links ports at base+4 and base+5, disjoint from the block', () => {
  assert.deepEqual(e2eSpecPortsFrom('4700'), { menuLinksDev: 4704, menuLinksPreview: 4705 });
  assert.deepEqual(e2eSpecPortsFrom('4720'), { menuLinksDev: 4724, menuLinksPreview: 4725 });
  const block = new Set(Object.values(e2eServerPorts(4700)));
  for (const p of Object.values(e2eSpecPortsFrom('4700'))) assert.ok(!block.has(p), `${p} overlaps the block`);
});

test('invalid values are an explicit error, never a fallback to 4321 or 4411', () => {
  const msg = /^Error: E2E_PORT must be an integer between 1024 and 65530, got /;
  for (const bad of ['abc', '80', '1023', '65531', '65533', '65535', '65536', '', ' 4591', '4591 ', '4591.5', '-4321', '0x10E1', '4e3', '99999999999999999999']) {
    assert.throws(() => e2ePortFrom(bad), msg, `value ${JSON.stringify(bad)} must be rejected`);
    assert.throws(() => e2eSpecPortsFrom(bad), msg, `value ${JSON.stringify(bad)} must be rejected by the spec ports too`);
  }
});

test('the error names the offending value', () => {
  assert.throws(() => e2ePortFrom('abc'), /got "abc"/);
  assert.throws(() => e2ePortFrom('70000'), /got 70000/);
});
