// Lot P0b: E2E_PORT reading and validation (tests/support/e2e-port.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_E2E_PORT, e2ePortFrom } from '../support/e2e-port.ts';

test('unset → 4321, the port the e2e server always had', () => {
  assert.equal(DEFAULT_E2E_PORT, 4321);
  assert.equal(e2ePortFrom(undefined), 4321);
});

test('a valid port is read as an integer', () => {
  assert.equal(e2ePortFrom('4591'), 4591);
  assert.equal(e2ePortFrom('1024'), 1024);
  assert.equal(e2ePortFrom('65535'), 65535);
});

test('invalid values are an explicit error, never a fallback to 4321', () => {
  const msg = /^Error: E2E_PORT must be an integer between 1024 and 65535, got /;
  for (const bad of ['abc', '80', '1023', '70000', '65536', '', ' 4591', '4591 ', '4591.5', '-4321', '0x10E1', '4e3', '99999999999999999999']) {
    assert.throws(() => e2ePortFrom(bad), msg, `value ${JSON.stringify(bad)} must be rejected`);
  }
});

test('the error names the offending value', () => {
  assert.throws(() => e2ePortFrom('abc'), /got "abc"/);
  assert.throws(() => e2ePortFrom('70000'), /got 70000/);
});
