// Unauthenticated GETs of the upstreams that may fail without failing the build (S6). Writes <out> =
// { alr_release: {ok, data|error}, docs_list?: {ok, data|error} }. A failure is DATA here (plan.mjs applies the
// degrade table); this script itself only exits 2 when it cannot write its output.
//   node scripts/ops/fetch-upstreams.mjs <out.json>
import { writeFileSync } from 'node:fs';
import { loadConfig } from './config.mjs';

export async function get(url, f = globalThis.fetch) {
  try {
    const res = await f(url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json' } });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status} from ${url}` };
    return { ok: true, data: await res.json() };
  } catch (e) {
    return { ok: false, error: `${url}: ${e.message}` };
  }
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try {
    const cfg = loadConfig();
    const out = process.argv[2];
    if (!out) throw new Error('usage: fetch-upstreams.mjs <out.json>');
    const result = { alr_release: await get(cfg.upstream.alr_releases_url) };
    if (cfg.upstream.docs_list_url) result.docs_list = await get(cfg.upstream.docs_list_url);
    writeFileSync(out, JSON.stringify(result) + '\n');
  } catch (e) {
    console.error(`fetch-upstreams: ${e.message}`);
    process.exitCode = 2;
  }
}
