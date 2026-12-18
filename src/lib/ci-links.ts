// H-B: where a crate-CI result lives on GitHub. Option (a) of the owner's decision: the result FILE and its build LOG on the `results`
// branch of alire-crates-ci. Path (verified against the local copy, 56 999 results, 781 crates: the prefix is the first two letters of
// the crate name): status/<crate[0..2]>/<crate>/<version>/<platform>/<distro>/gnat=<gnat>/<crate>-<version>.yaml, and its log beside it
// as <crate>-<version>.yaml.log. Option (b): when a result carries a `run_url` (an Actions run or job of alire-crates-ci, written by the
// crate-CI side some day), it is the build log and it wins over the derived log link. Pure, no I/O: unit-tested in tests/unit/ci-links.test.mts.

export const CI_RESULTS_REPO = 'https://github.com/alire-project/alire-crates-ci';
export const CI_RESULTS_BRANCH = 'results';

/** A run or job page of the crate-CI repository, and nothing else (never another host, never a free URL from the data). */
const RUN_URL = /^https:\/\/github\.com\/alire-project\/alire-crates-ci\/actions\/runs\/[1-9][0-9]*(\/job\/[1-9][0-9]*)?$/;

/** The `run_url` of a result when it is a run page of the crate-CI repository; null for anything else (absent, malformed, other host). */
export function validRunUrl(v: unknown): string | null {
  return typeof v === 'string' && RUN_URL.test(v) ? v : null;
}

export interface ResultPlace {
  crate: string;
  version: string;
  /** The OS (`platform` of the result file). */
  os: string;
  distro: string;
  gnat: string;
  /** A validated run URL (option b), or null. */
  runUrl?: string | null;
}

const seg = (s: string) => encodeURIComponent(s);

/** The result file on the results branch (the blob page, for reading it). */
export function resultRecordHref(p: ResultPlace): string {
  const file = `${p.crate}-${p.version}.yaml`;
  return `${CI_RESULTS_REPO}/blob/${CI_RESULTS_BRANCH}/status/${seg(p.crate.slice(0, 2))}/${seg(p.crate)}/${seg(p.version)}/${seg(p.os)}/${seg(p.distro)}/gnat=${seg(p.gnat)}/${seg(file)}`;
}

export interface ResultLinks {
  /** The result file (always). */
  record: string;
  /** The build log: the run URL when the data gives one (option b), else the `.yaml.log` beside the file (option a). */
  log: string;
  /** True when `log` is the run page (option b). */
  logIsRun: boolean;
}

/** Both links of one result. The run URL is used in priority when present; the record link is kept either way. */
export function resultLinks(p: ResultPlace): ResultLinks {
  const record = resultRecordHref(p);
  const run = validRunUrl(p.runUrl ?? null);
  return run ? { record, log: run, logIsRun: true } : { record, log: `${record}.log`, logIsRun: false };
}
