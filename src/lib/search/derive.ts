// Search document derivation (build time AND tests; pure, erasable TS). One crate -> one CrateDoc with the attributes
// the extended grammar filters on. Everything is derived from the data model, nothing is invented:
//  - depends : names of the direct dependencies of the latest release (conditional ones included, like "Used by").
//  - targets : see TARGET_TAGS / the gnat_<arch>_elf rule below.
//  - flags   : see IS_FLAGS.
//  - os      : OSes the latest release's manifest declares itself available on (CrateSource.os_available, computed by
//              scripts/lib/variants.mts availableOs from `case(os)`); [] = no declaration or one the site does not interpret.
//  - state   : see STATES.
//  - updated : date the latest release was first added to the index (null when it predates the clone window).
import type { CrateDoc } from './grammar.ts';

/** The subset of the data-model crate record this derivation reads (structural, so tests can pass real records). */
export interface CrateSource {
  name: string;
  version: string | null;
  description: string | null;
  tags: string[];
  maintainers_logins: string[];
  dependencies: { name: string }[];
  variant: 'source' | 'system' | 'toolchain';
  executables: string[];
  /** Optional so older fixtures keep working; absent = no OS declaration. */
  os_available?: string[];
  external: boolean;
  versions: { prerelease: boolean; added_on: string | null; origin: { binary: boolean } | null }[];
}

/**
 * Tags that name a target (architecture, OS or "no standard runtime"), as they occur in the index. The SM:94-108
 * "mapping file" is this constant: add a line here to teach the site a new target tag.
 */
export const TARGET_TAGS: readonly string[] = ['aarch64', 'arm', 'avr', 'freebsd', 'linux', 'macos', 'nostd', 'riscv', 'windows'];
/** `gnat_<arch>_elf` cross-toolchain dependencies (gnat_arm_elf, gnat_avr_elf, gnat_aarch64_elf, ...) name a bare-metal target. */
const ELF_TOOLCHAIN = /^gnat_([a-z0-9_]+?)_elf$/;

/** Values accepted by `is:`. SPARK is not a flag: it is the `spark` tag (see IS_TAG_ALIASES). */
export const IS_FLAGS: readonly string[] = ['binary', 'embedded', 'executable', 'external', 'library', 'system', 'toolchain'];
/** Old `is:` spellings that are really a tag: `is:spark` and `is:spark-declared` (legacy URLs) both mean `#spark`. */
export const IS_TAG_ALIASES: Readonly<Record<string, string>> = { spark: 'spark', 'spark-declared': 'spark' };

/** Values of CrateDoc.state (exclusive). `state:active` is a query alias for stable OR prerelease (see grammar.ts). */
export const STATES: readonly string[] = ['prerelease', 'stable', 'unreleased'];

const uniqSorted = (xs: string[]): string[] => [...new Set(xs)].sort();

export function deriveSearchDoc(c: CrateSource): CrateDoc {
  const latest = c.versions[0];
  const tags = c.tags.map((t) => t.toLowerCase());
  const depends = uniqSorted(c.dependencies.map((d) => d.name));
  const targets = uniqSorted([
    ...TARGET_TAGS.filter((t) => tags.includes(t)),
    ...depends.map((d) => ELF_TOOLCHAIN.exec(d)?.[1]).filter((x): x is string => !!x),
  ]);
  const flags = IS_FLAGS.filter((f) => {
    switch (f) {
      case 'binary': return latest?.origin?.binary === true;
      case 'embedded': return tags.includes('embedded');
      case 'executable': return c.executables.length > 0;
      case 'external': return c.external;
      case 'library': return c.variant === 'source' && c.executables.length === 0;
      case 'system': return c.variant === 'system';
      case 'toolchain': return c.variant === 'toolchain';
      default: return false;
    }
  });
  return {
    id: c.name,
    name: c.name,
    description: c.description ?? '',
    tags: c.tags,
    logins: c.maintainers_logins,
    version: c.version as string,
    depends,
    targets,
    os: uniqSorted((c.os_available ?? []).map((o) => o.toLowerCase())),
    flags,
    state: !latest ? 'unreleased' : latest.prerelease ? 'prerelease' : 'stable',
    updated: latest?.added_on ?? null,
  };
}
