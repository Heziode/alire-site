// Injectable HTTP layer for the build-time external data (alr releases, pending PR snapshot).
// Production: httpFetcher (global fetch, redirects never followed, size-capped, timeout). Tests and the fixture /
// determinism builds: fixtureFetcher (a route table, no network). Every failure surfaces as FetchError.
export interface FetchResponse { status: number; headers: Record<string, string>; body: string }
export type Fetcher = (url: string, opts?: { headers?: Record<string, string>; timeoutMs?: number }) => Promise<FetchResponse>;

/** Transport failure or non-2xx status (status 0 = no HTTP response). */
export class FetchError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) { super(message); this.name = 'FetchError'; this.status = status; }
}

export const MAX_BYTES = 8 * 1024 * 1024;

export const httpFetcher: Fetcher = async (url, opts = {}) => {
  try {
    const res = await fetch(url, { headers: opts.headers, redirect: 'manual', signal: AbortSignal.timeout(opts.timeoutMs ?? 8000) });
    if (res.status < 200 || res.status > 299) {
      await res.body?.cancel();
      throw new FetchError(`HTTP ${res.status}`, res.status);
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BYTES) { await reader.cancel(); throw new FetchError('response too large'); }
        chunks.push(value);
      }
    }
    return { status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.concat(chunks).toString('utf8') };
  } catch (e) {
    throw e instanceof FetchError ? e : new FetchError(`request failed: ${(e as Error).message}`);
  }
};

export interface Route { status?: number; headers?: Record<string, string>; body: string }

/** Route table keyed by exact URL. Unknown URL => 404 FetchError (like an upstream 404). */
export function fixtureFetcher(routes: Record<string, Route | { error: string; status?: number }>): Fetcher {
  return async (url) => {
    const r = Object.hasOwn(routes, url) ? routes[url]! : undefined;
    if (!r) throw new FetchError('HTTP 404', 404);
    if ('error' in r) throw new FetchError(r.error, r.status ?? 0);
    const status = r.status ?? 200;
    if (status < 200 || status > 299) throw new FetchError(`HTTP ${status}`, status);
    return { status, headers: r.headers ?? {}, body: r.body };
  };
}
