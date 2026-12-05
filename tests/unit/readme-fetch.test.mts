// README fetch (increment 4): safe URL construction (R1) and the capped, same-host-only fetch (R2). Synthetic inputs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import {
  README_MAX_BYTES, ReadmeFetchError, buildReadmeUrl, fetchReadmeFile, fixtureRawFetcher, httpRawFetcher, isPathLike, parseRepository, readCapped,
  type RawFetcher,
} from '../../scripts/lib/readme.mts';

const C = 'a'.repeat(40);

test('R1 parseRepository: trusted components of an https repository URL', () => {
  assert.deepEqual(parseRepository('https://github.com/own-er/re_po.x'), { host: 'github.com', owner: 'own-er', repo: 're_po.x' });
  assert.deepEqual(parseRepository('https://github.com/o/r.git'), { host: 'github.com', owner: 'o', repo: 'r' });
  assert.deepEqual(parseRepository('https://github.com/o/r/'), { host: 'github.com', owner: 'o', repo: 'r' });
  assert.deepEqual(parseRepository('https://gitlab.com/o/r'), { host: 'gitlab.com', owner: 'o', repo: 'r' });
  // the WHATWG parser reads "\" as "/" in an https URL; the URL that is requested is rebuilt from the components anyway
  assert.deepEqual(parseRepository('https://github.com/o\\r'), { host: 'github.com', owner: 'o', repo: 'r' });
});

test('R1 parseRepository: userinfo trick, look-alike hosts, scheme, port, extras, bad segments are all refused', () => {
  const bad = [
    'https://github.com@evil.tld/o/r', // the host is evil.tld, "github.com" is userinfo
    'https://github.com:x@evil.tld/o/r',
    'https://github.com.evil.tld/o/r',
    'https://evil.tld/github.com/o/r',
    'https://notgithub.com/o/r',
    'https://raw.githubusercontent.com/o/r',
    'http://github.com/o/r',
    'git://github.com/o/r',
    'https://user:pw@github.com/o/r',
    'https://github.com:8443/o/r',
    'https://github.com/o/r?x=1',
    'https://github.com/o/r#frag',
    'https://github.com/o',
    'https://github.com/o/r/tree/main',
    'https://github.com/../r',
    'https://github.com/o/..',
    'https://github.com/o/r%2Fx',
    'https://github.com/o/r s',
    'not a url',
    '',
  ];
  for (const b of bad) assert.equal(parseRepository(b), null, b);
  assert.equal(parseRepository(null), null);
  assert.equal(parseRepository(undefined), null);
});

test('R1 buildReadmeUrl: exact URL from parsed components; bad commit or file name is refused', () => {
  const gh = parseRepository('https://github.com/o/r')!;
  assert.equal(buildReadmeUrl(gh, C, 'README.md'), `https://raw.githubusercontent.com/o/r/${C}/README.md`);
  assert.equal(buildReadmeUrl(parseRepository('https://gitlab.com/o/r')!, C, 'README'), `https://gitlab.com/o/r/-/raw/${C}/README`);
  for (const c of ['a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40), 'main', `../${'a'.repeat(37)}`, `${'a'.repeat(39)}/`, `${'a'.repeat(39)}g`, '']) {
    assert.equal(buildReadmeUrl(gh, c, 'README.md'), null, c);
  }
  for (const f of ['readme.md', '../README.md', 'README.md?x=1', 'docs/README.md', '']) assert.equal(buildReadmeUrl(gh, C, f), null, f);
});

const route = (table: Record<string, { status: number; headers?: Record<string, string>; body?: string }>): { fetch: RawFetcher; calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    fetch: async (url) => {
      calls.push(url);
      const r = table[url];
      if (!r) return { status: 404, headers: {}, body: new Uint8Array() };
      return { status: r.status, headers: r.headers ?? {}, body: Buffer.from(r.body ?? '') };
    },
  };
};
const U = 'https://raw.githubusercontent.com/o/r/' + C + '/README.md';

test('R1/R2 fetchReadmeFile: a cross-host redirect is refused, nothing is requested on the other host', async () => {
  const t = route({ [U]: { status: 302, headers: { location: 'https://evil.example/README.md' } } });
  const r = await fetchReadmeFile(U, t.fetch);
  assert.deepEqual(r, { kind: 'failed', reason: 'redirect to https://evil.example refused (same host only)', transport: false });
  assert.deepEqual(t.calls, [U]);
});

test('R1/R2 fetchReadmeFile: redirects to http:, to a look-alike host or carrying userinfo are refused', async () => {
  for (const loc of ['http://raw.githubusercontent.com/o/r/x/README.md', 'https://raw.githubusercontent.com.evil.tld/README.md', 'https://u:p@raw.githubusercontent.com/README.md', '//evil.example/x']) {
    const t = route({ [U]: { status: 301, headers: { location: loc } } });
    const r = await fetchReadmeFile(U, t.fetch);
    assert.equal(r.kind, 'failed', loc);
    assert.deepEqual(t.calls, [U], loc);
  }
});

test('R2 fetchReadmeFile: at most 2 same-host redirects', async () => {
  const U1 = `${U}?1`, U2 = `${U}?2`, U3 = `${U}?3`;
  const two = route({ [U]: { status: 302, headers: { location: U1 } }, [U1]: { status: 301, headers: { location: U2 } }, [U2]: { status: 200, body: '# ok\n\nsome readme text that is not a path' } });
  assert.deepEqual(await fetchReadmeFile(U, two.fetch), { kind: 'ok', bytes: Buffer.from('# ok\n\nsome readme text that is not a path') });
  assert.deepEqual(two.calls, [U, U1, U2]);
  const three = route({ [U]: { status: 302, headers: { location: U1 } }, [U1]: { status: 301, headers: { location: U2 } }, [U2]: { status: 307, headers: { location: U3 } }, [U3]: { status: 200, body: 'never reached, long enough to not be a path ...' } });
  assert.deepEqual(await fetchReadmeFile(U, three.fetch), { kind: 'failed', reason: 'more than 2 redirects', transport: false });
  assert.deepEqual(three.calls, [U, U1, U2]);
});

test('R2 fetchReadmeFile: 404/410 = not_found, other statuses = failed, a thrown transport error = failed (transport)', async () => {
  assert.deepEqual(await fetchReadmeFile(U, route({}).fetch), { kind: 'not_found', reason: 'HTTP 404' });
  assert.deepEqual(await fetchReadmeFile(U, route({ [U]: { status: 410 } }).fetch), { kind: 'not_found', reason: 'HTTP 410' });
  assert.deepEqual(await fetchReadmeFile(U, route({ [U]: { status: 503 } }).fetch), { kind: 'failed', reason: 'HTTP 503', transport: false });
  const boom: RawFetcher = async () => { throw new TypeError('socket hang up'); };
  assert.deepEqual(await fetchReadmeFile(U, boom), { kind: 'failed', reason: 'socket hang up', transport: true });
});

test('R2 a path-like body under 256 bytes is not_found (a symlink README); a longer one, or one with prose, is a README', async () => {
  assert.equal(isPathLike(Buffer.from('docs/README.md\n')), true);
  assert.equal(isPathLike(Buffer.from('README.md')), true);
  assert.equal(isPathLike(Buffer.from('# Title\n\ntext')), false);
  assert.equal(isPathLike(Buffer.from('a'.repeat(300))), false, '256 bytes or more is never "path-like"');
  assert.equal(isPathLike(Buffer.from('a'.repeat(255))), true);
  assert.deepEqual(await fetchReadmeFile(U, route({ [U]: { status: 200, body: '../docs/README.md' } }).fetch), { kind: 'not_found', reason: 'the body is a path, not a README (symlink)' });
});

test('R2 readCapped: counts decoded bytes while streaming and cancels the stream as soon as the cap is passed', async () => {
  let cancelled = false;
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) { pulled++; c.enqueue(new Uint8Array(1024)); },
    cancel() { cancelled = true; },
  });
  await assert.rejects(readCapped(stream, 4096), (e: unknown) => e instanceof ReadmeFetchError && e.kind === 'too_large');
  assert.equal(cancelled, true);
  assert.ok(pulled <= 8, `stopped early (pulled ${pulled} chunks of 1 KB for a 4 KB cap)`);
  const exact = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(4096)); c.close(); } });
  assert.equal((await readCapped(exact, 4096)).length, 4096, 'exactly the cap is allowed');
  assert.equal((await readCapped(null, 10)).length, 0);
});

async function withServer(handler: Parameters<typeof createServer>[1], run: (base: string) => Promise<void>) {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
}

test('R2 gzip bomb: 64 MB of zeros (a few KB on the wire) is cut at 512 KB decoded, not inflated', async () => {
  const bomb = gzipSync(Buffer.alloc(64 * 1024 * 1024));
  assert.ok(bomb.length < 128 * 1024, `the bomb is small on the wire (${bomb.length} B)`);
  let acceptEncoding = '';
  await withServer((req, res) => { acceptEncoding = String(req.headers['accept-encoding']); res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(bomb); }, async (base) => {
    await assert.rejects(httpRawFetcher(`${base}/README.md`), (e: unknown) => e instanceof ReadmeFetchError && e.kind === 'too_large');
    assert.deepEqual(await fetchReadmeFile(`${base}/README.md`, httpRawFetcher), { kind: 'too_large', reason: `decoded body over ${README_MAX_BYTES} bytes` });
  });
  assert.equal(acceptEncoding, 'gzip, identity', 'only gzip or identity is ever offered');
});

test('R2 a body of exactly 512 KB is accepted, one byte more is too_large (identity encoding)', async () => {
  await withServer((req, res) => {
    const n = req.url === '/exact' ? README_MAX_BYTES : README_MAX_BYTES + 1;
    res.writeHead(200); res.end(Buffer.alloc(n, 0x78));
  }, async (base) => {
    const ok = await fetchReadmeFile(`${base}/exact`, httpRawFetcher);
    assert.equal(ok.kind, 'ok');
    assert.equal(ok.kind === 'ok' && ok.bytes.length, README_MAX_BYTES);
    assert.equal((await fetchReadmeFile(`${base}/over`, httpRawFetcher)).kind, 'too_large');
  });
});

test('R2 an encoding other than gzip/identity is refused; redirects are never followed by the transport itself', async () => {
  await withServer((req, res) => {
    if (req.url === '/br') { res.writeHead(200, { 'content-encoding': 'br' }); res.end(Buffer.from('xx')); } else { res.writeHead(302, { location: 'http://evil.invalid/x' }); res.end(); }
  }, async (base) => {
    const r = await fetchReadmeFile(`${base}/br`, httpRawFetcher);
    assert.deepEqual(r, { kind: 'failed', reason: 'unsupported content-encoding br', transport: true });
    const raw = await httpRawFetcher(`${base}/redir`);
    assert.equal(raw.status, 302);
    assert.equal(raw.headers['location'], 'http://evil.invalid/x');
  });
});

test('R2 a 404 and a 500 from a real server are reported as such', async () => {
  await withServer((req, res) => { res.writeHead(req.url === '/gone' ? 404 : 500); res.end('nope'); }, async (base) => {
    assert.deepEqual(await fetchReadmeFile(`${base}/gone`, httpRawFetcher), { kind: 'not_found', reason: 'HTTP 404' });
    assert.deepEqual(await fetchReadmeFile(`${base}/other`, httpRawFetcher), { kind: 'failed', reason: 'HTTP 500', transport: false });
  });
});

test('fixtureRawFetcher: unknown URL = 404, no network, the cap applies', async () => {
  const f = fixtureRawFetcher({ 'https://x.test/a': { body: 'hello' }, 'https://x.test/big': { body: Buffer.alloc(README_MAX_BYTES + 1) }, 'https://x.test/err': { error: 'boom' } });
  assert.equal((await f('https://x.test/zzz')).status, 404);
  assert.equal(Buffer.from((await f('https://x.test/a')).body).toString(), 'hello');
  await assert.rejects(f('https://x.test/big'), (e: unknown) => e instanceof ReadmeFetchError && e.kind === 'too_large');
  await assert.rejects(f('https://x.test/err'), /boom/);
});
