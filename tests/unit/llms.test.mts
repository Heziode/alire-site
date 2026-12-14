// CDC G14 (MAJ 2026-12-14): llms.txt and the per-crate Markdown twin (scripts/lib/llms.mjs), pure builders on fixture records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crateMarkdown, installCommands, llmsTxt } from '../../scripts/lib/llms.mjs';

const lib = {
  name: 'sparknacl',
  version: '1.2.0',
  description: 'Verified SPARK 2014 re-implementation of TweetNaCl',
  versions: [{ version: '1.2.0', added_on: '2026-03-04T10:00:00+01:00', origin: { commit: 'abc123' } }],
  licenses: ['MIT', 'Apache-2.0'],
  tags: ['spark', 'crypto'],
  os_available: ['linux', 'macos'],
  source_link: 'https://example.org/sparknacl/tree/abc123',
  executables: [],
};

test('a library is added to a project; a crate with executables is installed (as the crate page says)', () => {
  assert.deepEqual(installCommands('sparknacl', []), ['alr with sparknacl', 'alr get sparknacl']);
  assert.deepEqual(installCommands('gnatprove', ['gnatprove']), ['alr install gnatprove', 'alr get gnatprove']);
});

test('a toolchain is selected, and a system package has no alr command (as the crate page shows)', () => {
  assert.deepEqual(installCommands('gnat_arm_elf', [], 'toolchain'), ['alr toolchain --select gnat_arm_elf']);
  assert.deepEqual(installCommands('curl', [], 'system'), []);
  const sys = crateMarkdown({ name: 'curl', version: '0.0.0', description: 'x', versions: [], variant: 'system' }, {});
  assert.ok(sys.includes('This is a system package: alr does not install it'));
  assert.ok(!sys.includes('```sh'));
});

test('the crate Markdown has its H1, the facts from the index, the install block and the README', () => {
  const md = crateMarkdown(lib, { readme: '# SparkNaCl\n\nText.', asOf: '2026-12-04' });
  assert.match(md, /^# sparknacl\n\nVerified SPARK 2014 re-implementation of TweetNaCl\n/);
  assert.ok(md.includes('- Version: 1.2.0'));
  assert.ok(md.includes('- Released: 2026-03-04'));
  assert.ok(md.includes('- Licence: MIT, Apache-2.0'));
  assert.ok(md.includes('- Tags: #spark #crypto'));
  assert.ok(md.includes('- Platforms: linux, macos'));
  assert.ok(md.includes('- Index data as of: 2026-12-04'));
  assert.ok(md.includes('## Install\n\n```sh\nalr with sparknacl\nalr get sparknacl\n```'));
  assert.ok(md.endsWith('## README\n\n# SparkNaCl\n\nText.\n'));
});

test('a crate without a published README says so, and a missing facts list leaves no empty line', () => {
  const md = crateMarkdown({ name: 'bare', version: '0.1.0', description: null, versions: [] }, {});
  assert.ok(md.includes('No README copy is published for this release.'));
  assert.ok(!md.includes('- Released'));
  assert.ok(!md.includes('- Tags'));
});

test('llms.txt lists the crates of the build, each with its Markdown twin, in the given order', () => {
  const txt = llmsTxt([lib, { name: 'hal', description: null }], { asOf: '2026-12-04' });
  assert.match(txt, /^# Alire\n/);
  assert.ok(txt.includes('Index data as of 2026-12-04.'));
  assert.ok(txt.includes('- [sparknacl](crates/sparknacl.md): Verified SPARK 2014 re-implementation of TweetNaCl\n'));
  assert.ok(txt.includes('- [hal](crates/hal.md): no description\n'));
});
