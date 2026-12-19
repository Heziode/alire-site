// Lot P0b: the port of the e2e test server (the subpath oracle, 4321 by default). `E2E_PORT=<port>` lets several worktrees run
// targeted specs or demo builds in parallel, each on its own port. Unset, the port is 4321 as before. The value is validated here:
// an invalid value is an explicit error at start-up, never a silent fallback to 4321.

export const DEFAULT_E2E_PORT = 4321;
export const E2E_PORT_MIN = 1024;
export const E2E_PORT_MAX = 65535;

/** Reads and validates `E2E_PORT`. Unset → DEFAULT_E2E_PORT. Set but not an integer in [1024, 65535] → throws. */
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

/** The e2e server port of this process (`E2E_PORT`, validated). */
export const e2ePort = (): number => e2ePortFrom(process.env.E2E_PORT);
