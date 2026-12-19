// Lot P0b: the e2e test servers' ports. `E2E_PORT=<port>` moves the block of four servers so that several worktrees can run
// targeted specs or demo builds in parallel:
//   subpath oracle     <port>      (default 4321)
//   root oracle        <port> + 1  (default 4322)
//   fixture site       <port> + 2  (default 4323)
//   fixture, /preview/ <port> + 3  (default 4324)
// Unset, the ports are 4321 to 4324 as before. The value is validated here: an invalid value is an explicit error at start-up,
// never a silent fallback. The highest allowed base port is 65532, so that the block stays below 65536.

export const DEFAULT_E2E_PORT = 4321;
export const E2E_PORT_MIN = 1024;
export const E2E_PORT_MAX = 65532;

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

/** Reads and validates `E2E_PORT`. Unset → DEFAULT_E2E_PORT. Set but not an integer in [1024, 65532] → throws. */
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

/** The server ports of this process (`E2E_PORT`, validated). */
export const e2eServers = (): E2eServerPorts => e2eServerPorts(e2ePortFrom(process.env.E2E_PORT));
