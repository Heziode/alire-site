// Lot P0b: E2E_PORT reading, validation and the derived block of server ports (tests/support/e2e-port.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_E2E_PORT, E2E_PORT_MAX, e2ePortFrom, e2eServerPorts } from '../support/e2e-port.ts';

test('unset → 4321, and the block is 4321 to 4324 as before', () => {
  assert.equal(DEFAULT_E2E_PORT, 4321);
  assert.equal(e2ePortFrom(undefined), 4321);
  assert.deepEqual(e2eServerPorts(e2ePortFrom(undefined)), { subpath: 4321, root: 4322, fixture: 4323, fixturePages: 4324 });
});

test('a valid port is read as an integer and moves the whole block', () => {
  assert.equal(e2ePortFrom('4591'), 4591);
  assert.equal(e2ePortFrom('1024'), 1024);
  assert.equal(e2ePortFrom('65532'), 65532);
  assert.deepEqual(e2eServerPorts(4591), { subpath: 4591, root: 4592, fixture: 4593, fixturePages: 4594 });
});

test('the highest base is 65532: the block then ends at 65535', () => {
  assert.equal(E2E_PORT_MAX, 65532);
  assert.equal(e2eServerPorts(65532).fixturePages, 65535);
});

test('invalid values are an explicit error, never a fallback to 4321', () => {
  const msg = /^Error: E2E_PORT must be an integer between 1024 and 65532, got /;
  for (const bad of ['abc', '80', '1023', '70000', '65533', '65535', '65536', '', ' 4591', '4591 ', '4591.5', '-4321', '0x10E1', '4e3', '99999999999999999999']) {
    assert.throws(() => e2ePortFrom(bad), msg, `value ${JSON.stringify(bad)} must be rejected`);
  }
});

test('the error names the offending value', () => {
  assert.throws(() => e2ePortFrom('abc'), /got "abc"/);
  assert.throws(() => e2ePortFrom('70000'), /got 70000/);
});
