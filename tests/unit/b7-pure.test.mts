// Lot B7, the pure rules: the platform of each alr download (B7-6), the major version of a release (B7-4), the dev path of the docs folder
// URL (B7-7). Synthetic values only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alrPlatform, platformLabel } from '../../src/lib/alr-download.ts';
import { majorOf, VERSION_GROUP_AT } from '../../src/lib/versions.ts';
import { devDocsPath } from '../../src/integrations/docs-index.mjs';

test('alrPlatform: OS, architecture, format and preference of each kind of file; the sources and anything else are no platform', () => {
  assert.deepEqual(alrPlatform('alr-9.9.9-bin-aarch64-linux.zip'), { os: 'linux', arch: 'aarch64', format: 'zip', rank: 0 });
  assert.deepEqual(alrPlatform('alr-9.9.9-bin-x86_64-linux.zip'), { os: 'linux', arch: 'x86_64', format: 'zip', rank: 0 });
  assert.deepEqual(alrPlatform('alr-9.9.9-x86_64.AppImage'), { os: 'linux', arch: 'x86_64', format: 'appimage', rank: 1 });
  assert.deepEqual(alrPlatform('alr-9.9.9-bin-universal-macos.zip'), { os: 'macos', arch: 'universal', format: 'zip', rank: 0 });
  assert.deepEqual(alrPlatform('alr-9.9.9-bin-aarch64-macos.zip'), { os: 'macos', arch: 'aarch64', format: 'zip', rank: 0 });
  // Windows: the installer before the zip
  assert.deepEqual(alrPlatform('alr-9.9.9-installer-x86_64-windows.exe'), { os: 'windows', arch: 'x86_64', format: 'installer', rank: 0 });
  assert.deepEqual(alrPlatform('alr-9.9.9-bin-x86_64-windows.zip'), { os: 'windows', arch: 'x86_64', format: 'zip', rank: 1 });
  assert.equal(alrPlatform('alr-9.9.9-full-sources.zip'), null);
  assert.equal(alrPlatform('alr-9.9.9-bin-x86_64-linux.zip.sig'), null);
  assert.equal(alrPlatform('notes.txt'), null);
});

test('platformLabel: the words of the pick line', () => {
  assert.equal(platformLabel('macos', 'aarch64'), 'macOS, Apple silicon (aarch64)');
  assert.equal(platformLabel('macos', 'x86_64'), 'macOS, Intel (x86_64)');
  assert.equal(platformLabel('macos', 'universal'), 'macOS, universal (Intel and Apple silicon)');
  assert.equal(platformLabel('windows', 'x86_64'), 'Windows, x86_64');
  assert.equal(platformLabel('linux', 'aarch64'), 'Linux, aarch64');
});

test('majorOf: the major from 1.0, the minor below it (caret rule); groups beyond ten releases', () => {
  assert.equal(VERSION_GROUP_AT, 10);
  assert.equal(majorOf('8.2.1'), '8');
  assert.equal(majorOf('10.0.0'), '10');
  assert.equal(majorOf('0.6.0'), '0.6');
  assert.equal(majorOf('0.10.2'), '0.10');
  assert.equal(majorOf('1.0.0-rc1'), '1');
  assert.equal(majorOf('2.0.0+build'), '2');
  assert.equal(majorOf('0'), '0');
  assert.equal(majorOf('0.x'), '0');
});

test('devDocsPath: the folder URL of the docs (and its index.html) is the /docs route in dev, the query kept; anything else untouched', () => {
  assert.equal(devDocsPath('/docs/'), '/docs');
  assert.equal(devDocsPath('/docs/index.html'), '/docs');
  assert.equal(devDocsPath('/docs/?q=1'), '/docs?q=1');
  assert.equal(devDocsPath('/docs/#top'), '/docs#top');
  assert.equal(devDocsPath('/docs'), null);
  assert.equal(devDocsPath('/docs/publishing.html'), null);
  assert.equal(devDocsPath('/docs/foo/'), null);
  assert.equal(devDocsPath('/crates.html'), null);
  assert.equal(devDocsPath(undefined), null);
});
