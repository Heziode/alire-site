// Semver-ish ordering for Alire versions (major[.minor[.patch]][-prerelease][+build]).
// Prerelease sorts below the release; unparsable versions sort below everything parsable.

export interface ParsedVersion {
  nums: [number, number, number];
  pre: string[] | null;
}

const RE = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(v: string): ParsedVersion | null {
  const m = RE.exec(v);
  if (!m) return null;
  return {
    nums: [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)],
    pre: m[4] === undefined ? null : m[4].split('.'),
  };
}

export function isPrerelease(v: string): boolean {
  return parseVersion(v)?.pre != null;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0; // code-point order, locale independent
}

function cmpPre(a: string[], b: string[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i]!, y = b[i]!;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d < 0 ? -1 : 1;
    } else if (xn !== yn) {
      return xn ? -1 : 1; // numeric identifiers sort below alphanumeric
    } else {
      const c = cmpStr(x, y);
      if (c !== 0) return c;
    }
  }
  return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
}

/** True when both parse and are semantically equal ("20240224" == "20240224.0.0"). */
export function sameVersion(a: string, b: string): boolean {
  return parseVersion(a) !== null && parseVersion(b) !== null && compareCore(a, b) === 0;
}

/** Ascending comparison. Total order: semantic ties fall back to raw string. */
export function compareVersions(a: string, b: string): number {
  return compareCore(a, b) || cmpStr(a, b);
}

/** Semantic comparison only (0 = equal in precedence; build metadata ignored). Exported for the constraint matcher of license-tree.mts. */
export function compareCore(a: string, b: string): number {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) {
    if (pa) return 1;
    if (pb) return -1;
    return cmpStr(a, b);
  }
  for (let i = 0; i < 3; i++) {
    const d = pa.nums[i]! - pb.nums[i]!;
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  if (pa.pre && pb.pre) {
    const c = cmpPre(pa.pre, pb.pre);
    if (c !== 0) return c;
  } else if (pa.pre) return -1;
  else if (pb.pre) return 1;
  return 0;
}

/** New array, newest first. */
export function sortVersionsDesc(versions: string[]): string[] {
  return [...versions].sort((a, b) => compareVersions(b, a));
}
