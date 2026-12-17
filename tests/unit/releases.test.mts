import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest, type Manifest } from '../../scripts/lib/manifest.mts';
import { FEED_LIMIT, buildReleases, releaseUrl, releasesFeed, releasesJson, sortNewestFirst } from '../../scripts/lib/releases.mts';
import { atomXml, xmlEscape } from '../../scripts/lib/atom.mts';
import { badgeJson, stateBadgeJson } from '../../scripts/lib/badge.mts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { decodeEmail } from '../../scripts/lib/obfuscate.mts';
import { toParts } from '../../scripts/lib/diff-view.mts';
import { parseXml } from '../support/xml.mts';
import { real } from './helpers.mts';

const man = (crate: string, version: string | null, toml: string): Manifest =>
  parseManifest(`${crate}-${version ?? 'external'}.toml`, crate, version, toml, crate.slice(0, 2));
const mk = (crate: string, version: string, extra = '') => man(crate, version, `name = "${crate}"\nversion = "${version}"\n${extra}`);

test('xmlEscape: the five predefined entities, forbidden characters replaced', () => {
  assert.equal(xmlEscape(`a & b < c > d " e ' f`), 'a &amp; b &lt; c &gt; d &quot; e &apos; f');
  assert.equal(xmlEscape('x\u0000y\u000Bz\ttab\nnl￾\uD800'), 'x�y�z\ttab\nnl��');
  assert.equal(xmlEscape('ok \u{1F600} é'), 'ok \u{1F600} é');
});

test('buildReleases: first version has no prev/diff; later ones diff against the previous; externals are not releases', () => {
  const ms = [
    mk('foo', '1.10.0', 'description = "new"\n'),
    mk('foo', '1.2.0', 'description = "old"\n[[depends-on]]\nbar = "^1"\n'),
    mk('foo', '1.3.0-rc1', 'description = "old"\n'),
    man('foo', null, 'name = "foo"\n[[external]]\nkind = "system"\n'),
    mk('bar', '0.1.0'),
  ];
  const rs = buildReleases(ms, new Map([['foo@1.2.0', '2021-01-01T00:00:00Z']]));
  assert.deepEqual(rs.map((r) => `${r.crate}@${r.version}`), ['bar@0.1.0', 'foo@1.2.0', 'foo@1.3.0-rc1', 'foo@1.10.0']);
  const [bar, f12, f13, f110] = rs;
  assert.equal(bar!.prev, null);
  assert.equal(bar!.diff, null);
  assert.equal(f12!.prev, null);
  assert.equal(f12!.diff, null);
  assert.equal(f13!.prev, '1.2.0');
  assert.equal(f13!.prerelease, true);
  assert.deepEqual(f13!.diff!.dependencies.removed, [{ name: ['bar'], constraint: ['^1'], when: null }]);
  assert.deepEqual(f13!.diff!.against, { version: '1.2.0', prerelease: false, withdrawn: false });
  assert.deepEqual(f110!.diff!.against, { version: '1.3.0-rc1', prerelease: true, withdrawn: false }, 'F5-1: the previous release is a pre-release, and says so');
  assert.equal(f110!.prev, '1.3.0-rc1', 'prereleases are in the sequence; 1.10.0 sorts after 1.3.0-rc1 numerically');
  assert.deepEqual(f110!.diff!.changed, [{ label: ['description'], attr: 'description', people: null, from: ['old'], to: ['new'], length: 3 }], 'F5: a string value is shown as written, not as JSON');
  assert.deepEqual(rs.map((r) => [r.version, r.prev, r.next, r.latest]), [['0.1.0', null, null, '0.1.0'], ['1.2.0', null, '1.3.0-rc1', '1.10.0'], ['1.3.0-rc1', '1.2.0', '1.10.0', '1.10.0'], ['1.10.0', '1.3.0-rc1', null, '1.10.0']]);
});

test('missing date is explicit null (never a build time); available=false and cacheKey', () => {
  const rs = buildReleases([mk('foo', '1.0.0', 'available = false\n'), mk('foo', '1.0.1')], new Map([['foo@1.0.1', '2024-05-06T07:08:09+02:00']]));
  assert.equal(rs[0]!.date, null);
  assert.equal(rs[0]!.available, false);
  assert.equal(rs[1]!.date, '2024-05-06T07:08:09+02:00');
  assert.equal(rs[1]!.available, true);
  assert.match(rs[0]!.cacheKey, /^[0-9a-f]{64}$/);
  assert.notEqual(rs[0]!.cacheKey, rs[1]!.cacheKey);
  // key order in the file does not matter; content does
  const a = buildReleases([man('foo', '1.0.0', 'name = "foo"\nversion = "1.0.0"\ndescription = "d"\n')], new Map())[0]!;
  const b = buildReleases([man('foo', '1.0.0', 'description = "d"\nversion = "1.0.0"\nname = "foo"\n')], new Map())[0]!;
  const c = buildReleases([man('foo', '1.0.0', 'name = "foo"\nversion = "1.0.0"\ndescription = "e"\n')], new Map())[0]!;
  assert.equal(a.cacheKey, b.cacheKey);
  assert.notEqual(a.cacheKey, c.cacheKey);
});

test('release page record carries obfuscated emails only (round-trips), never plaintext', () => {
  const r = buildReleases([mk('foo', '1.0.0', 'maintainers = ["Ann <ann@example.org>", "bob@example.org"]\nmaintainers-logins = ["ann"]\n')], new Map())[0]!;
  assert.equal(JSON.stringify(r).includes('@example.org'), false);
  assert.deepEqual(r.maintainers.map((m) => [m.name, decodeEmail(m.email_obf!)]), [['Ann', 'ann@example.org'], [null, 'bob@example.org']]);
});

test('releaseUrl rejects versions that are not URL-path safe', () => {
  assert.equal(releaseUrl('foo', '0.1.2+alpha-20210226'), 'crates/foo/0.1.2+alpha-20210226.html');
  assert.throws(() => releaseUrl('foo', '1.0/../x'), /not safe in a URL path/);
  assert.throws(() => releaseUrl('foo', 'index'), /collides with the stub/);
  assert.equal(real().manifests.some((m) => m.version === 'index'), false, 'no real version is named index');
});

const rec = (crate: string, version: string, date: string | null, description: string | null = null) =>
  ({ crate, version, date, description, tags: [] as string[], cacheKey: `k-${crate}-${version}` }) as never;

test('sortNewestFirst: by instant (offsets!), undated last, tie-break crate asc then version desc', () => {
  const rs = [
    rec('b', '1.0.0', '2024-01-01T00:00:00Z'),
    rec('a', '1.0.0', '2024-01-01T00:00:00Z'),
    rec('a', '1.10.0', '2024-01-01T00:00:00Z'),
    rec('a', '1.9.0', '2024-01-01T00:00:00Z'),
    rec('c', '1.0.0', null),
    rec('d', '1.0.0', '2024-01-01T01:30:00+02:00'), // = 2023-12-31T23:30Z: OLDER although the string sorts higher
    rec('e', '1.0.0', '2024-01-01T00:30:00Z'),
  ];
  assert.deepEqual(sortNewestFirst(rs).map((r) => `${r.crate}@${r.version}`), ['e@1.0.0', 'a@1.10.0', 'a@1.9.0', 'a@1.0.0', 'b@1.0.0', 'd@1.0.0', 'c@1.0.0']);
  assert.throws(() => sortNewestFirst([rec('x', '1', 'yesterday')]), /not RFC 3339/);
});

test('releases.json: shape, order, relative urls, determinism', () => {
  const rs = [rec('a', '1.0.0', '2024-01-02T00:00:00Z'), rec('b', '0.1.0', null), rec('a', '0.9.0', '2024-01-01T00:00:00Z')];
  const j = releasesJson(rs);
  assert.equal(j, releasesJson([...rs].reverse()), 'independent of input order');
  assert.ok(j.endsWith('}\n'));
  assert.deepEqual(JSON.parse(j), {
    schema_version: '1.0',
    count: 3,
    releases: [
      { crate: 'a', version: '1.0.0', date: '2024-01-02T00:00:00Z', cacheKey: 'k-a-1.0.0', url: '../../crates/a/1.0.0.html' },
      { crate: 'a', version: '0.9.0', date: '2024-01-01T00:00:00Z', cacheKey: 'k-a-0.9.0', url: '../../crates/a/0.9.0.html' },
      { crate: 'b', version: '0.1.0', date: null, cacheKey: 'k-b-0.1.0', url: '../../crates/b/0.1.0.html' },
    ],
  });
});

test('feed: hostile crate descriptions are escaped; the XML parses strictly and round-trips', () => {
  const nasty = `Tom & Jerry's <b>"bold"</b> ]]> &amp; \u0001 end`;
  const xml = releasesFeed([rec('amp_crate', '1.0.0', '2024-03-04T05:06:07+01:00', nasty)]).xml;
  const root = parseXml(xml);
  assert.equal(root.name, 'feed');
  assert.equal(root.attrs.xmlns, 'http://www.w3.org/2005/Atom');
  const entry = root.children.find((c) => c.name === 'entry')!;
  const summary = entry.children.find((c) => c.name === 'summary')!;
  assert.equal(summary.text, nasty.replace('\u0001', '�'));
  assert.equal(xml.includes('<b>'), false);
  assert.equal(xml.includes('Tom &amp; Jerry&apos;s &lt;b&gt;&quot;bold&quot;&lt;/b&gt;'), true);
});

test('feed: attribute values (category term, hrefs) are escaped too', () => {
  const r = { ...(rec('x', '1.0.0', '2024-01-01T00:00:00Z') as object), tags: [`a"b<c&d'e`] } as never;
  const root = parseXml(releasesFeed([r]).xml);
  const cat = root.children.find((c) => c.name === 'entry')!.children.find((c) => c.name === 'category')!;
  assert.equal(cat.attrs.term, `a"b<c&d'e`);
});

test('feed: required Atom elements, ids are stable tag: URIs, updated = newest entry (not build time), relative links', () => {
  const rs = [rec('a', '1.0.0', '2024-01-02T00:00:00Z', 'd1'), rec('b', '2.0.0', '2024-01-03T12:00:00Z'), rec('c', '3.0.0', null)];
  const a = releasesFeed(rs), b = releasesFeed([...rs].reverse());
  assert.equal(a.xml, b.xml, 'deterministic, independent of input order and of the clock');
  assert.equal(a.entries, 2);
  assert.equal(a.skippedUndated, 1);
  const root = parseXml(a.xml);
  const text = (n: typeof root, name: string) => n.children.find((c) => c.name === name)!.text;
  assert.equal(text(root, 'updated'), '2024-01-03T12:00:00Z');
  assert.match(text(root, 'id'), /^tag:alire\.ada\.dev,2020-09-01:feeds\/releases$/);
  for (const n of ['title', 'author', 'updated', 'id']) assert.ok(root.children.some((c) => c.name === n), n);
  const entries = root.children.filter((c) => c.name === 'entry');
  assert.deepEqual(entries.map((e) => text(e, 'id')), ['tag:alire.ada.dev,2020-09-01:release/b/2.0.0', 'tag:alire.ada.dev,2020-09-01:release/a/1.0.0']);
  assert.deepEqual(entries.map((e) => text(e, 'title')), ['b 2.0.0', 'a 1.0.0']);
  assert.deepEqual(entries.map((e) => e.children.find((c) => c.name === 'link')!.attrs.href), ['../crates/b/2.0.0.html', '../crates/a/1.0.0.html']);
  assert.equal(entries[0]!.children.some((c) => c.name === 'summary'), false, 'no description -> no summary element');
  assert.equal(root.children.find((c) => c.name === 'link' && c.attrs.rel === 'self')!.attrs.href, 'releases.xml');
});

test('feed: limited to the FEED_LIMIT newest dated releases', () => {
  const rs = Array.from({ length: FEED_LIMIT + 5 }, (_, i) => rec('c', `1.0.${i}`, new Date(Date.UTC(2024, 0, 1, 0, i)).toISOString().replace('.000Z', 'Z')));
  const f = releasesFeed(rs);
  assert.equal(f.entries, FEED_LIMIT);
  const root = parseXml(f.xml);
  const ids = root.children.filter((c) => c.name === 'entry').map((e) => e.children[0]!.text);
  assert.equal(ids[0], `tag:alire.ada.dev,2020-09-01:release/c/1.0.${FEED_LIMIT + 4}`);
  assert.equal(ids.at(-1), 'tag:alire.ada.dev,2020-09-01:release/c/1.0.5');
});

test('feed: no dated release -> explicit error, not an invented <updated>', () => {
  assert.throws(() => releasesFeed([rec('a', '1.0.0', null)]), /no release has a known date/);
  assert.throws(() => releasesFeed([]), /no release has a known date/);
});

test('atomXml: a hostile feed title/author cannot break out of the markup', () => {
  const xml = atomXml({ id: 'tag:x,2020:a&b', title: '<script>', subtitle: '"', selfHref: 'a"b', alternateHref: 'x', authorName: "o'k", updated: '2024-01-01T00:00:00Z', entries: [] });
  const root = parseXml(xml);
  assert.equal(root.children.find((c) => c.name === 'title')!.text, '<script>');
  assert.equal(root.children.find((c) => c.name === 'link')!.attrs.href, 'a"b');
});

test('the strict test parser really rejects malformed XML', () => {
  const head = '<?xml version="1.0" encoding="utf-8"?>\n';
  for (const bad of ['<a>&nbsp;</a>', '<a>x & y</a>', '<a><b></a>', '<a x=1/>', '<a>1 < 2</a>', '<a/><b/>', '<a>\u0001</a>']) {
    assert.throws(() => parseXml(head + bad), undefined, bad);
  }
  assert.equal(parseXml(head + '<a x="1">&lt;&amp;</a>').text, '<&');
});

test('state badge: shields format of the legacy badge, own colour/message; legacy badge bytes untouched', () => {
  const hal = JSON.parse(stateBadgeJson('hal', 'active'));
  assert.deepEqual(Object.keys(hal), ['schemaVersion', 'label', 'message', 'logoSvg', 'color']);
  assert.equal(hal.schemaVersion, 1);
  assert.equal(hal.label, 'hal');
  assert.equal(hal.message, 'active');
  assert.equal(hal.color, 'brightgreen');
  assert.equal(JSON.parse(stateBadgeJson('gone', 'removed')).message, 'removed');
  assert.equal(JSON.parse(stateBadgeJson('gone', 'removed')).color, 'lightgrey');
  assert.equal(JSON.parse(badgeJson('hal', '1.0.0')).color, '9cf');
  assert.equal(stateBadgeJson('hal', 'active').replace('"message": "active"', '"message": "1.0.0"').replace('"brightgreen"', '"9cf"'), badgeJson('hal', '1.0.0'));
});

test('emit: state badge for every live crate (active) and every tombstone (removed) at <crate>/state.json', () => {
  const git = { commit: 'a'.repeat(40), committed_at: '2026-12-04T01:13:55Z', branch: 'stable-1.4.0' };
  const tomb = { name: 'gone_crate', removed_on: '2025-01-01T00:00:00Z', reason: null, incident_url: null, removed_versions: [] } as never;
  const o = buildOutputs(real().crates, git, { tombstones: [tomb] });
  assert.equal(JSON.parse(o.stateBadges.get('hal/state.json')!).message, 'active');
  assert.equal(JSON.parse(o.stateBadges.get('gone_crate/state.json')!).message, 'removed');
  assert.equal(o.badges.get('hal.json'), badgeJson('hal', real().crates.find((c) => c.name === 'hal')!.version));
  for (const c of real().crates) assert.ok(o.stateBadges.has(`${c.name}/state.json`), c.name);
  assert.equal([...o.badges.keys()].some((k) => k.includes('/')), false, 'legacy badge map holds <crate>.json only');
});

test('real index: every release gets a record; ordering and cacheKeys are deterministic', () => {
  const { manifests } = real();
  const a = buildReleases(manifests, new Map());
  const b = buildReleases([...manifests].reverse(), new Map());
  assert.deepEqual(a, b);
  assert.equal(a.length, manifests.filter((m) => !m.external).length);
  assert.equal(new Set(a.map((r) => r.cacheKey)).size > a.length * 0.9, true);
  for (const r of a) releaseUrl(r.crate, r.version); // every real version is URL-safe
});

test('dates come from index history only: first add wins, shallow boundary commits leave the date null, same input -> same output', async () => {
  const { foldHistory } = await import('../../scripts/lib/history.mts');
  const entries = [ // newest first, like git log
    { commit: 'c3', date: '2024-03-01T00:00:00Z', status: 'A', path: 'index/fo/foo/foo-1.1.0.toml' },
    { commit: 'c2', date: '2024-02-01T00:00:00Z', status: 'M', path: 'index/fo/foo/foo-1.0.0.toml' },
    { commit: 'c1', date: '2024-01-01T00:00:00Z', status: 'A', path: 'index/fo/foo/foo-1.0.0.toml' },
    { commit: 'cb', date: '2020-01-01T00:00:00Z', status: 'A', path: 'index/fo/foo/foo-0.9.0.toml' },
  ];
  const run = () => buildReleases([mk('foo', '0.9.0'), mk('foo', '1.0.0'), mk('foo', '1.1.0')], foldHistory(entries, new Set(['cb'])).adds).map((r) => [r.version, r.date]);
  assert.deepEqual(run(), [['0.9.0', null], ['1.0.0', '2024-01-01T00:00:00Z'], ['1.1.0', '2024-03-01T00:00:00Z']]);
  assert.deepEqual(run(), run());
});

test('diff of maintainers/authors never carries a plaintext address (obfuscated, name kept, round-trips)', () => {
  const rs = buildReleases([
    mk('foo', '1.0.0', 'maintainers = ["Ann <ann@example.org>"]\nauthors = ["Zed <zed@example.org>"]\n'),
    mk('foo', '1.1.0', 'maintainers = ["Ann <ann@example.net>", "Bob <bob@example.org>"]\nauthors = ["Zed <zed@example.org>"]\n'),
  ], new Map());
  const d = rs[1]!.diff!;
  assert.equal(JSON.stringify(d).includes('@example'), false);
  assert.deepEqual(d.changed.map((c) => c.attr), ['maintainers'], 'unchanged authors are not reported');
  const c = d.changed[0]!.people! as { from: { name: string; email_obf: string }[]; to: { name: string; email_obf: string }[] };
  assert.deepEqual(c.from.map((m) => [m.name, decodeEmail(m.email_obf)]), [['Ann', 'ann@example.org']]);
  assert.deepEqual(c.to.map((m) => [m.name, decodeEmail(m.email_obf)]), [['Ann', 'ann@example.net'], ['Bob', 'bob@example.org']]);
});

const MAIL = 'jo@acme-mail.io'; // not an RFC 2606 reserved domain, so the shared detector must catch it
const revealed = (ps: unknown[]) => ps.flatMap((p) => (typeof p === 'object' && p ? [decodeEmail((p as { email_obf: string }).email_obf)] : []));

test('toParts: addresses of every form become obfuscated parts that round-trip; text stays; reserved example domains stay text', () => {
  assert.deepEqual(toParts('plain'), ['plain']);
  const p = toParts(`see ${MAIL} or jo&#64;acme-mail.io now`);
  assert.equal(typeof p[0], 'string');
  assert.deepEqual(revealed(p), [MAIL, MAIL]);
  assert.equal(JSON.stringify(p).includes('acme-mail'), false);
  assert.deepEqual(toParts('x@example.org'), ['x@example.org']);
});

test('diff: an address in description, in a nested table value, in a raw dependency constraint is never stored or shown in plaintext', () => {
  const rs = buildReleases([
    mk('foo', '1.0.0', 'description = "old"\nwebsite = "https://a.example"\n[[depends-on]]\nlibx = "^1"\n'),
    mk('foo', '1.1.0', `description = "mail ${MAIL}"\nwebsite = "https://a.example"\n[origin]\nurl = "git+https://h.example/r.git"\ncommit = "c"\n[extra-notes]\ncontact = {who = "${MAIL}", list = ["${MAIL}"]}\n[depends-on.libx]\nnote = "${MAIL}"\n`),
  ], new Map());
  const d = rs[1]!.diff!;
  const s = JSON.stringify(d);
  assert.equal(s.includes('acme-mail.io'), false, s);
  assert.equal(s.includes('@'), false);
  const byKey = new Map(d.changed.map((c) => [c.attr, c]));
  assert.deepEqual(revealed(byKey.get('description')!.to), [MAIL]);
  assert.deepEqual(d.added.filter((k) => k.attr !== null).map((k) => k.attr), ['extra-notes', 'origin']);
  assert.deepEqual(revealed(d.added.find((k) => k.attr === 'extra-notes')!.value), [MAIL, MAIL], 'the value of an added key: addresses as parts only');
  const dep = d.dependencies.changed[0]!;
  assert.deepEqual(revealed(dep.to), [MAIL], 'raw (non-string) constraint');
  assert.equal(dep.from[0], '^1');
  assert.equal(JSON.stringify({ ...rs[1], description: null }).includes('acme-mail.io'), false, 'nothing else of the record (the generated JSON) carries it, nested table included');
});

test('diff: a key NAME that is an address is hidden too (label parts, no attribute)', () => {
  const rs = buildReleases([mk('foo', '1.0.0', 'x = 1\n'), mk('foo', '1.1.0', `"${MAIL}" = 2\nx = 1\n`)], new Map());
  const d = rs[1]!.diff!;
  assert.equal(JSON.stringify(d).includes('acme-mail'), false);
  assert.deepEqual(revealed(d.added[0]!.label), [MAIL]);
  assert.equal(d.added[0]!.attr, null);
});

test('feed: an address in a description is masked in the summary (the dist gate scans xml too)', () => {
  const xml = releasesFeed([rec('a', '1.0.0', '2024-01-01T00:00:00Z', `ask ${MAIL} please`)]).xml;
  assert.equal(xml.includes('acme-mail'), false);
  assert.equal(parseXml(xml).children.find((c) => c.name === 'entry')!.children.find((c) => c.name === 'summary')!.text, 'ask [email hidden] please');
});
