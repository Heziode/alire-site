// Synthetic crate-CI results tree (same layout as the `results` branch: status/<2 letters>/<crate>/<version>/<os>/<distro>/gnat=<v>/<crate>-<version>.yaml
// + the .alire-ci-snapshot-at marker written by scripts/sync-crates-ci.sh). Literal dates and counts live HERE only (D-J14): the crate names are
// parameters, chosen by the caller (scripts/build-fixture.mjs picks them from whatever the live index holds, so no live crate is named).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The snapshot date of the synthetic data (an input of the build, like the marker of a real sync). */
export const SNAPSHOT_AT = '2026-01-05T00:00:00Z';

/** One result file as crate-CI writes it (top-level keys only; the log list is empty). */
export function resultYaml(o) {
  return [
    'badge: false', `crate: ${o.crate}`, 'creation_timestamp: 1767225600.0', `distro: ${o.distro}`, 'duration: 1.5', `gnat: ${o.gnat}`,
    `last_attempt: ${o.lastAttempt}`, 'log: []', `platform: ${o.platform}`, `status: ${o.status}`, `version: ${o.version}`, '',
  ].join('\n');
}

export function writeResult(dir, o) {
  const p = join(dir, 'status', o.crate.slice(0, 2), o.crate, o.version, o.platform, o.distro, `gnat=${o.gnat}`, `${o.crate}-${o.version}.yaml`);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, o.raw ?? resultYaml(o));
}

/**
 * crates: { recent: {name, version}, staleOnly: {name, version}, none: {name, version} } (any three distinct releases).
 *  - recent:    recent pass, recent fail, recent missing-dependencies, an `untested` cell, a stale pass (no recent data), a result exactly
 *               90 days before the snapshot (recent), one a second older (stale), and an entry with an impossible date (skipped, warned)
 *  - staleOnly: one result, far older than 90 days: "No recent CI data" with a stale matrix
 *  - untestedOnly: a single `untested` entry (never run): "No recent CI data", but NOT "older than 90 days"
 *  - none:      no entry at all
 *  - grouped (optional): two recent results in one distribution and GNAT major (one grouped matrix cell) + one in another cell, and
 *               one result for its previous release `grouped.older` when given (an earlier release with results)
 * plus one result for a release the index does not have (dropped, counted) and a stray non-result file (skipped, warned).
 */
export function writeCiFixture(dir, crates) {
  const r = crates.recent;
  const base = (o) => ({ crate: r.name, version: r.version, platform: 'linux', distro: 'ubuntu-24.04', gnat: '14.2.1', status: 'success', ...o });
  const at = (iso) => iso.replace('T', ' ').replace('Z', '.123456+00:00');
  const cells = [
    base({ lastAttempt: at('2026-01-04T10:00:00Z') }),
    base({ gnat: '13.2.2', status: 'failing', lastAttempt: at('2026-01-03T08:30:00Z') }),
    base({ platform: 'macos', distro: 'darwin-25.4.0', lastAttempt: at('2025-12-31T23:59:59Z') }),
    base({ platform: 'windows', distro: 'mingw64_nt-10.0-26100', status: 'missing-dependencies', lastAttempt: at('2026-01-02T00:00:00Z') }),
    base({ distro: 'fedora-40', lastAttempt: at('2025-09-01T00:00:00Z') }),
    base({ distro: 'debian-12', status: 'untested', lastAttempt: 'never' }),
    base({ distro: 'centos-9', lastAttempt: at('2025-10-07T00:00:00Z') }),
    base({ distro: 'debian-13', lastAttempt: at('2025-10-06T23:59:59Z') }),
  ];
  for (const c of cells) writeResult(dir, c);
  writeResult(dir, base({ distro: 'arch', lastAttempt: '2026-02-30 00:00:00.000000+00:00' }));
  writeResult(dir, { ...base({}), crate: crates.staleOnly.name, version: crates.staleOnly.version, status: 'failing', lastAttempt: at('2025-01-01T00:00:00Z') });
  if (crates.untestedOnly) writeResult(dir, { ...base({}), crate: crates.untestedOnly.name, version: crates.untestedOnly.version, status: 'untested', lastAttempt: 'never' });
  // grouped: two recent results of ONE distribution and GNAT major (14.2.1 and 14.1.3 on ubuntu-24.04): the matrix groups them in one
  // cell whose second result is folded with its own links (the H-B review F1 case), plus a recent result in another cell
  if (crates.grouped) {
    const g = (o) => ({ ...base({}), crate: crates.grouped.name, version: crates.grouped.version, ...o });
    writeResult(dir, g({ gnat: '14.2.1', lastAttempt: at('2026-01-04T09:00:00Z') }));
    writeResult(dir, g({ gnat: '14.1.3', status: 'failing', lastAttempt: at('2026-01-03T09:00:00Z') }));
    writeResult(dir, g({ distro: 'debian-12', gnat: '13.2.2', lastAttempt: at('2026-01-02T09:00:00Z') }));
    // and one result for its previous release (`older`): the Builds page folds the earlier releases with results
    if (crates.grouped.older) writeResult(dir, g({ version: crates.grouped.older, lastAttempt: at('2025-12-20T09:00:00Z') }));
  }
  writeResult(dir, { ...base({}), version: '0.0.0-not-in-index', lastAttempt: at('2026-01-01T00:00:00Z') });
  const stray = join(dir, 'status', 'README.txt');
  mkdirSync(dirname(stray), { recursive: true });
  writeFileSync(stray, 'not a result\n');
  writeFileSync(join(dir, '.alire-ci-snapshot-at'), `${SNAPSHOT_AT}\n`);
  return { snapshotAt: SNAPSHOT_AT };
}
