import { parse, TomlDate } from 'smol-toml';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sameVersion } from './semver.mts';

export interface Manifest {
  file: string;
  crate: string;
  /** null for <crate>-external.toml */
  version: string | null;
  external: boolean;
  /** 2-letter index prefix directory */
  prefix: string;
  data: Record<string, any>;
}

/** Convert TOML-only types (dates, bigints) to JSON-safe values. */
function sanitize(v: any): any {
  if (v instanceof TomlDate) return v.toISOString();
  if (typeof v === 'bigint') return v.toString();
  if (Array.isArray(v)) return v.map(sanitize);
  if (v && typeof v === 'object') {
    const o: Record<string, any> = {};
    for (const [k, x] of Object.entries(v)) o[k] = sanitize(x);
    return o;
  }
  return v;
}

/** Parse one manifest. Any problem throws an Error whose message starts with the file path. */
export function parseManifest(file: string, crate: string, fileVersion: string | null, text: string, prefix = ''): Manifest {
  let data: Record<string, any>;
  try {
    data = sanitize(parse(text));
  } catch (e) {
    throw new Error(`${file}: invalid TOML: ${(e as Error).message}`);
  }
  if (data.name !== undefined && data.name !== crate) {
    throw new Error(`${file}: manifest name ${JSON.stringify(data.name)} does not match crate directory "${crate}"`);
  }
  if (fileVersion !== null) {
    if (typeof data.version !== 'string') {
      throw new Error(`${file}: missing or non-string "version" (file name says "${fileVersion}")`);
    }
    // Alire treats "20240224" and "20240224.0.0" as the same version; the file name is canonical.
    if (data.version !== fileVersion && !sameVersion(data.version, fileVersion)) {
      throw new Error(`${file}: version "${data.version}" does not match file name version "${fileVersion}"`);
    }
  }
  return { file, crate, version: fileVersion, external: fileVersion === null, prefix, data };
}

/** Read every manifest under <indexDir> (layout: <pp>/<crate>/<crate>-<ver>.toml), deterministic order. */
export function readIndex(indexDir: string): Manifest[] {
  const out: Manifest[] = [];
  for (const prefix of readdirSync(indexDir).sort()) {
    const pdir = join(indexDir, prefix);
    if (!statSync(pdir).isDirectory()) continue;
    for (const crate of readdirSync(pdir).sort()) {
      const cdir = join(pdir, crate);
      if (!statSync(cdir).isDirectory()) continue;
      for (const f of readdirSync(cdir).sort()) {
        if (!f.endsWith('.toml')) continue;
        const stem = f.slice(0, -5);
        const file = join(cdir, f);
        if (!stem.startsWith(crate + '-')) {
          throw new Error(`${file}: file name does not start with "${crate}-"`);
        }
        const tail = stem.slice(crate.length + 1);
        out.push(parseManifest(file, crate, tail === 'external' ? null : tail, readFileSync(file, 'utf8'), prefix));
      }
    }
  }
  return out;
}
