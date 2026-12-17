// Crate-page variant data: system packages (externals), toolchain detection, install flavour.
// Pure functions over raw manifest data; see docs/data-model.md "Variants".

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : typeof v === 'string' ? [v] : []);
const CASE = /^case\((.+)\)$/;

/** One row of "package names per distro": `branch` is the verbatim case() key ("debian|ubuntu", "..." = any other). */
export interface SystemPackageSet {
  /** The case() selector ("distribution", "os") or "any" for an unconditional list. */
  on: string;
  branch: string;
  packages: string[];
}

/**
 * Distro package names from `[[external]] kind = "system"` entries:
 *   [external.origin."case(distribution)"]  debian|ubuntu = ["libgmp-dev"]  ...
 * Entries of other kinds (version-output, hint) carry no package names and are skipped.
 */
export function systemPackages(externals: unknown[]): SystemPackageSet[] {
  const out: SystemPackageSet[] = [];
  for (const e of externals) {
    if (!e || typeof e !== 'object' || (e as any).kind !== 'system') continue;
    const origin = (e as any).origin;
    if (Array.isArray(origin) || typeof origin === 'string') {
      const packages = strs(origin);
      if (packages.length) out.push({ on: 'any', branch: '...', packages });
    } else if (origin && typeof origin === 'object') {
      for (const [k, v] of Object.entries(origin as Record<string, unknown>)) {
        const m = CASE.exec(k);
        if (!m || !v || typeof v !== 'object' || Array.isArray(v)) continue;
        for (const [branch, pk] of Object.entries(v as Record<string, unknown>)) {
          const packages = strs(pk);
          if (packages.length) out.push({ on: m[1]!, branch, packages });
        }
      }
    }
  }
  return out;
}

/** Virtual-crate names a manifest `provides` (["gnat=13.1.0"] -> ["gnat"]) or an external `provides = "gnat"`. */
export function providedNames(provides: unknown): string[] {
  return strs(provides).map((p) => p.split(/[\s=^~<>|&!]/)[0]!).filter(Boolean);
}

/** Lot F6: the versions a manifest `provides` declares, per name (["gnat=13.1.0", "x"] -> [["gnat", "13.1.0"], ["x", null]]).
 *  Only `name=version` declares a version; any other form (bare name, another operator) gives null. */
export function providedPairs(provides: unknown): [string, string | null][] {
  return strs(provides).map((p) => {
    const m = /^\s*([^\s=^~<>|&!]+)\s*=\s*([^\s=^~<>|&!]+)\s*$/.exec(p);
    return m ? [m[1]!, m[2]!] : [p.split(/[\s=^~<>|&!]/)[0]!, null];
  }).filter(([n]) => n !== '') as [string, string | null][];
}

/** Operating systems named in the first level of a platform-specific origin ("case(os)" keys). */
export function originHosts(origin: unknown): string[] {
  if (!origin || typeof origin !== 'object') return [];
  const out = new Set<string>();
  for (const [k, v] of Object.entries(origin as Record<string, unknown>)) {
    if (k === 'case(os)' && v && typeof v === 'object') for (const os of Object.keys(v)) out.add(os);
  }
  return [...out];
}

export interface ToolchainInfo {
  /** Virtual crates provided by the latest release or external (e.g. ["gnat"]). */
  provides: string[];
  /** Cross targets derivable from the `gnat_<target>` naming convention; [] when not derivable. */
  targets: string[];
  /** Host operating systems named by the origin's case(os); [] when the origin is not per-OS. */
  hosts: string[];
}

/** gnat_arm_elf -> arm-elf, gnat_x86_64_elf -> x86_64-elf ("_" kept only before a digit); gnat_native -> "native (host)". */
export function targetFromName(name: string): string | null {
  const m = /^gnat_(.+)$/.exec(name);
  if (!m) return null;
  if (m[1] === 'native') return 'native (host)';
  if (m[1] === 'external') return null;
  return m[1]!.replace(/_(?!\d)/g, '-');
}

/**
 * Toolchain rule (the index has no explicit manifest field; this is the Alire convention for what
 * `alr toolchain --select` offers): a crate is a toolchain when its latest release or external `provides` the
 * virtual crate `gnat` (gnat_native, gnat_arm_elf, ..., gnat_external) or when it is `gprbuild`.
 * Other prebuilt-binary tools (gnatprove, gnatcov, *_bin, gprconfig_kb, lithophane) are ordinary source crates:
 * they are added with `alr with`, not selected as a toolchain. 9 crates today (doc 11 says "~16": it counts those tools too).
 */
export function toolchainInfo(
  name: string,
  latestData: Record<string, any> | undefined,
  externals: unknown[],
): ToolchainInfo | null {
  const provides = new Set(providedNames(latestData?.provides));
  for (const e of externals) if (e && typeof e === 'object') providedNames((e as any).provides).forEach((p) => provides.add(p));
  if (!provides.has('gnat') && name !== 'gprbuild') return null;
  const t = targetFromName(name);
  return { provides: [...provides].sort(), targets: t ? [t] : [], hosts: originHosts(latestData?.origin) };
}

/**
 * The OS names the site expands a case(os) `...` (any other OS) branch over. Only used when the manifest says
 * "everything else is available": the OSes named in the table are never touched by the expansion.
 */
export const OS_UNIVERSE: readonly string[] = ['freebsd', 'linux', 'macos', 'windows'];
const OS_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Operating systems a manifest DECLARES the crate available on (the `os:` search facet), from the latest release's
 * `available` value. Interpreted only when it is exactly `{ "case(os)": { <os>|<os>: <bool>, "...": <bool> } }`:
 *   - a key lists names separated by `|` (compared lowercase); `true` = available there, `false` = not;
 *   - `"..." = true` makes every OS of OS_UNIVERSE that the table does not name available;
 *   - `os-unknown` (alr's "OS not detected") is not an operating system and is never reported;
 *   - a nested value (e.g. `case(host-arch)`) is not interpreted: that OS is neither available nor excluded by the
 *     expansion, it is simply not reported (unknown).
 * Everything else (no `available`, `true`, `false`, a distribution case, a table mixing selectors, a non-boolean
 * expression) returns [] = "any / unknown": the facet never guesses. Sorted, deduplicated.
 */
export function availableOs(available: unknown): string[] {
  const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!isRec(available)) return [];
  const keys = Object.keys(available);
  const table = keys.length === 1 && keys[0] === 'case(os)' ? available['case(os)'] : null;
  if (!isRec(table)) return [];
  const yes = new Set<string>();
  const named = new Set<string>();
  let rest: boolean | null = null;
  for (const [k, v] of Object.entries(table)) {
    for (const n of k.split('|').map((s) => s.trim().toLowerCase())) {
      if (n === '...') { if (typeof v === 'boolean') rest = v; continue; }
      if (!OS_NAME.test(n) || n === 'os-unknown') continue; // os-unknown is alr's "OS not detected", not an operating system
      named.add(n);
      if (v === true) yes.add(n);
    }
  }
  if (rest === true) for (const u of OS_UNIVERSE) if (!named.has(u)) yes.add(u);
  return [...yes].sort();
}
