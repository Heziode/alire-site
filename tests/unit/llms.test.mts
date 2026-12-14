// CDC G14 (MAJ 2026-12-14): llms.txt and the per-crate Markdown twin (scripts/lib/llms.mjs), pure builders on fixture records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absolutizeReadme, crateMarkdown, installCommands, llmsTxt, mdText } from '../../scripts/lib/llms.mjs';
import { pinnedBases } from '../../scripts/lib/readme.mts';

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

test('B1b-4: a description is one line of inert Markdown: brackets, emphasis, code, newlines and HTML-like text are escaped', () => {
  assert.equal(mdText('Use [x] *now*\r\nthen `code` & <b>R&amp;D</b>'), 'Use \\[x\\] \\*now\\* then \\`code\\` & \\<b\\>R\\&amp;D\\</b\\>');
  assert.equal(mdText('# heading\n- item'), '\\# heading - item');
  const md = crateMarkdown({ ...lib, description: 'a *b*\n\n# not a heading' }, {});
  assert.ok(md.includes('\na \\*b\\* # not a heading\n'), md);
  const txt = llmsTxt([{ name: 'x', description: 'two\nlines [link](u)' }]);
  assert.ok(txt.includes('- [x](crates/x.md): two lines \\[link\\](u)\n'), txt);
});

test('B1b-2: relative links and images of the README resolve against the pinned commit; unsafe or outside references keep only the text', () => {
  const pinned = pinnedBases({ kind: 'git', repository: 'https://github.com/o/r', commit: 'a'.repeat(40) });
  assert.ok(pinned && pinned.base.startsWith('https://github.com/o/r/'), JSON.stringify(pinned));
  const readme = [
    '[guide](docs/guide.md)',
    '![logo](img/logo.png)',
    '[up](../../secret)',
    '[abs](https://example.org/x)',
    '[js](javascript:void)',
    '<img src="pic/a.png" alt="a">',
    '[ref]: notes.md',
  ].join('\n');
  const out = absolutizeReadme(readme, pinned);
  assert.ok(out.includes(`[guide](${pinned.base}docs/guide.md)`), out);
  assert.ok(out.includes(`![logo](${pinned.imageBase}img/logo.png)`), out);
  assert.ok(out.includes('\nup\n'), out);
  assert.ok(out.includes('[abs](https://example.org/x)'), out);
  assert.ok(out.includes('\njs\n'), out);
  assert.ok(out.includes(`<img src="${pinned.imageBase}pic/a.png" alt="a">`), out);
  assert.ok(out.includes(`[ref]: ${pinned.base}notes.md`), out);
  // no forge origin: relative links and images have nowhere to point, only their text stays
  assert.equal(absolutizeReadme('[guide](docs/guide.md) and ![logo](img/logo.png)', null), 'guide and logo');
});

test('llms.txt lists the crates of the build, each with its Markdown twin, in the given order', () => {
  const txt = llmsTxt([lib, { name: 'hal', description: null }], { asOf: '2026-12-04' });
  assert.match(txt, /^# Alire\n/);
  assert.ok(txt.includes('Index data as of 2026-12-04.'));
  assert.ok(txt.includes('- [sparknacl](crates/sparknacl.md): Verified SPARK 2014 re-implementation of TweetNaCl\n'));
  assert.ok(txt.includes('- [hal](crates/hal.md): no description\n'));
});
