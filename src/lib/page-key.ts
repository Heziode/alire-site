// cacheKey of a getStaticPaths page (D-J44 incremental build, src/integrations/incremental-data.mjs): a short sha256 of the canonical
// JSON of EVERYTHING the page reads from src/generated and the environment, as the template uses it (prefer the derived values the
// template prints, e.g. a chip href, over a whole global list). Generated data is NOT in the route dependency hash, so a value left
// out of the key leaves the page stale on a restore; scripts/check-incremental.mjs proves incremental == clean on fixture changes.
import { createHash } from 'node:crypto';

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

export function pageKey(inputs: Record<string, unknown>): string {
  return createHash('sha256').update(canonical(inputs)).digest('hex').slice(0, 20);
}
