// Lot P0b: the e2e test servers' ports. `E2E_PORT=<port>` moves the block of six ports so that several worktrees can run
// targeted specs or demo builds in parallel:
//   subpath oracle      <port>      (default 4321)
//   root oracle         <port> + 1  (default 4322)
//   fixture site        <port> + 2  (default 4323)
//   fixture, /preview/  <port> + 3  (default 4324)
//   menu-links, dev     <port> + 4  (default 4411: astro dev, started by tests/e2e/menu-links.spec.ts)
//   menu-links, preview <port> + 5  (default 4412: astro preview, started by the same spec)
// Unset, the ports are exactly the old ones: 4321 to 4324, and 4411 and 4412 for menu-links. The value is validated here: an
// invalid value is an explicit error at start-up, never a silent fallback. The highest allowed base port is 65530, so that the
// block ends at 65535.

export const DEFAULT_E2E_PORT = 4321;
export const E2E_PORT_MIN = 1024;
export const E2E_PORT_MAX = 65530;

/** Offsets from the base of the two ports that a spec starts itself (menu-links): astro dev, astro preview. */
export const MENU_LINKS_DEV_OFFSET = 4;
export const MENU_LINKS_PREVIEW_OFFSET = 5;
/** The same two ports when `E2E_PORT` is unset: the values used before the block existed (unchanged). */
export const LEGACY_MENU_LINKS_DEV_PORT = 4411;
export const LEGACY_MENU_LINKS_PREVIEW_PORT = 4412;

export interface E2eServerPorts {
  /** Subpath oracle (`/alire/preview/v2/`). */
  subpath: number;
  /** Root oracle (`/`). */
  root: number;
  /** Fixture site (tombstones), root. */
  fixture: number;
  /** Fixture site mounted under `/preview/`. */
  fixturePages: number;
}

export interface E2eSpecPorts {
  /** `astro dev`, started by tests/e2e/menu-links.spec.ts. */
  menuLinksDev: number;
  /** `astro preview`, started by tests/e2e/menu-links.spec.ts. */
  menuLinksPreview: number;
}

/** Reads and validates `E2E_PORT`. Unset → DEFAULT_E2E_PORT. Set but not an integer in [1024, 65530] → throws. */
export function e2ePortFrom(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_E2E_PORT;
  if (!/^[0-9]+$/.test(raw)) {
    throw new Error(`E2E_PORT must be an integer between ${E2E_PORT_MIN} and ${E2E_PORT_MAX}, got ${JSON.stringify(raw)}`);
  }
  const port = Number(raw);
  if (port < E2E_PORT_MIN || port > E2E_PORT_MAX) {
    throw new Error(`E2E_PORT must be an integer between ${E2E_PORT_MIN} and ${E2E_PORT_MAX}, got ${raw}`);
  }
  return port;
}

/** The four server ports of the block starting at `base`. */
export function e2eServerPorts(base: number): E2eServerPorts {
  return { subpath: base, root: base + 1, fixture: base + 2, fixturePages: base + 3 };
}

/** The ports of the servers that menu-links starts itself. Unset `E2E_PORT` → the legacy 4411 and 4412; set → base+4 and base+5. */
export function e2eSpecPortsFrom(raw: string | undefined): E2eSpecPorts {
  if (raw === undefined) return { menuLinksDev: LEGACY_MENU_LINKS_DEV_PORT, menuLinksPreview: LEGACY_MENU_LINKS_PREVIEW_PORT };
  const base = e2ePortFrom(raw);
  return { menuLinksDev: base + MENU_LINKS_DEV_OFFSET, menuLinksPreview: base + MENU_LINKS_PREVIEW_OFFSET };
}

/** The server ports of this process (`E2E_PORT`, validated). */
export const e2eServers = (): E2eServerPorts => e2eServerPorts(e2ePortFrom(process.env.E2E_PORT));

/** The spec-started server ports of this process (`E2E_PORT`, validated). */
export const e2eSpecPorts = (): E2eSpecPorts => e2eSpecPortsFrom(process.env.E2E_PORT);
