// Lot B7, the pure rules: the platform of each alr download (B7-6), the major version of a release (B7-4), the dev path of the docs folder
// URL (B7-7). Synthetic values only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alrPlatform, pickAlrAsset, platformLabel, systemFromUa, systemFromUaData } from '../../src/lib/alr-download.ts';
import { majorOf, VERSION_GROUP_AT } from '../../src/lib/versions.ts';
import { devDocsPath } from '../../src/integrations/docs-index.mjs';

// Review B7-R1-1: the download put first is the file of the visitor's OS AND architecture, established, never guessed.
const FILES = ['alr-9.9.9-bin-aarch64-linux.zip', 'alr-9.9.9-bin-aarch64-macos.zip', 'alr-9.9.9-bin-universal-macos.zip', 'alr-9.9.9-bin-x86_64-linux.zip',
  'alr-9.9.9-bin-x86_64-macos.zip', 'alr-9.9.9-bin-x86_64-windows.zip', 'alr-9.9.9-full-sources.zip', 'alr-9.9.9-installer-x86_64-windows.exe', 'alr-9.9.9-x86_64.AppImage'];
const pickUaData = (v: { platform?: string; architecture?: string; bitness?: string }) => pickAlrAsset(systemFromUaData(v), FILES);
const pickUa = (ua: string, platform = '') => pickAlrAsset(systemFromUa(ua, platform), FILES);
const UA = {
  macArm: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
  linux64: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
  linuxArm: 'Mozilla/5.0 (X11; Linux aarch64; rv:140.0) Gecko/20100101 Firefox/140.0',
  linux686: 'Mozilla/5.0 (X11; Linux i686; rv:140.0) Gecko/20100101 Firefox/140.0',
  win64: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  win32: 'Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0',
};

test('detection, userAgentData (Chromium): a 64-bit architecture only with bitness 64; anything else recommends nothing', () => {
  assert.equal(pickUaData({ platform: 'macOS', architecture: 'arm', bitness: '64' }), 'alr-9.9.9-bin-aarch64-macos.zip'); // macOS arm64
  assert.equal(pickUaData({ platform: 'macOS', architecture: 'x86', bitness: '64' }), 'alr-9.9.9-bin-x86_64-macos.zip'); // macOS x86_64
  assert.equal(pickUaData({ platform: 'Linux', architecture: 'x86', bitness: '64' }), 'alr-9.9.9-bin-x86_64-linux.zip'); // Linux x86_64
  assert.equal(pickUaData({ platform: 'Linux', architecture: 'arm', bitness: '64' }), 'alr-9.9.9-bin-aarch64-linux.zip'); // Linux aarch64
  assert.equal(pickUaData({ platform: 'Windows', architecture: 'x86', bitness: '64' }), 'alr-9.9.9-installer-x86_64-windows.exe'); // Windows x64
  assert.equal(pickUaData({ platform: 'Windows', architecture: 'x86', bitness: '32' }), null); // Windows 32 bits
  assert.equal(pickUaData({ platform: 'Linux', architecture: 'x86', bitness: '32' }), null); // Linux i686
  assert.equal(pickUaData({ platform: 'Linux', architecture: 'arm', bitness: '32' }), null); // ARM 32 bits
  assert.equal(pickUaData({ platform: 'Linux', architecture: 'x86' }), null); // bitness absent
  assert.equal(pickUaData({ platform: 'Windows', architecture: 'arm', bitness: '64' }), null); // no Windows arm64 build
  assert.equal(pickUaData({ platform: 'Chrome OS', architecture: 'x86', bitness: '64' }), null); // OS without a build (unknown)
  assert.equal(pickUaData({}), null); // unknown
  // macOS (arbitration B7-r2): architecture unknown -> the universal build; a 32-bit macOS explicitly signalled -> nothing
  assert.equal(pickUaData({ platform: 'macOS' }), 'alr-9.9.9-bin-universal-macos.zip');
  assert.equal(pickUaData({ platform: 'macOS', architecture: 'x86', bitness: '32' }), null);
});

test('detection, user agent string (Safari, Firefox): only explicit 64-bit tokens; a Mac gets the universal build', () => {
  assert.equal(pickUa(UA.macArm, 'MacIntel'), 'alr-9.9.9-bin-universal-macos.zip'); // macOS, architecture not given by Safari
  assert.equal(pickUa(UA.linux64, 'Linux x86_64'), 'alr-9.9.9-bin-x86_64-linux.zip'); // Linux x86_64
  assert.equal(pickUa(UA.linuxArm, 'Linux aarch64'), 'alr-9.9.9-bin-aarch64-linux.zip'); // Linux aarch64
  assert.equal(pickUa(UA.win64, 'Win32'), 'alr-9.9.9-installer-x86_64-windows.exe'); // Windows x64 (navigator.platform says Win32 on 64-bit too)
  assert.equal(pickUa(UA.win32, 'Win32'), null); // Windows 32 bits
  assert.equal(pickUa(UA.linux686, 'Linux i686'), null); // Linux i686
  assert.equal(pickUa('Mozilla/5.0 (X11; Linux armv7l) Firefox/140.0', 'Linux armv7l'), null); // ARM 32 bits
  assert.equal(pickUa('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1', 'iPhone'), null); // a phone
  assert.equal(pickUa('SomeBrowser/1.0', ''), null); // unknown
  assert.equal(pickAlrAsset({ os: 'macos', arch: null }, FILES.filter((f) => !f.includes('universal'))), null); // no universal build: no guess
});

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
