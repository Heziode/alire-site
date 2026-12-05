// Pure decision functions of the operations layer (no I/O, no clock: `now` is always passed in).
// S6 degrade-don't-fail table: doc 11:316-321. Criteria 12 and 17.

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** The index branch an alr release announces: the highest `stable-X.Y.Z` named in its body (or null).
 * Assumption (doc 11 does not fix the wire format): the release notes name the branch. */
export function announcedBranch(release) {
  const body = typeof release?.body === 'string' ? release.body : '';
  const found = [...body.matchAll(/\bstable-(\d+)\.(\d+)\.(\d+)\b/g)].map((m) => ({ name: m[0], k: m.slice(1, 4).map(Number) }));
  if (!found.length) return null;
  found.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2]);
  return found[found.length - 1].name;
}

/**
 * Criterion 12. Follow the announced branch only when it parses AND its crate count is within +-tolerance of the
 * previous build; otherwise keep the current branch and ask for an alert.
 * candidate: { parseOk: boolean, crateCount: number } | null (null = could not be probed).
 * Returns { branch, followed, alert: null | { kind, reason }, info: null | { kind, reason } }.
 */
export function decideIndexBranch({ current, announced, candidate, previousCrateCount, tolerance }) {
  if (!announced || announced === current) return { branch: current, followed: false, alert: null, info: null };
  const keep = (reason) => ({ branch: current, followed: false, alert: { kind: 'index-branch-rejected', reason: `announced branch ${announced} not followed (${reason}); still building ${current}` }, info: null });
  if (!candidate) return keep('it could not be fetched or probed');
  if (!candidate.parseOk) return keep('it does not parse');
  if (!(previousCrateCount > 0)) return keep('previous crate count unknown, cannot check the +-tolerance');
  const drift = Math.abs(candidate.crateCount - previousCrateCount) / previousCrateCount;
  if (drift > tolerance + 1e-12) {
    return keep(`crate count ${candidate.crateCount} vs ${previousCrateCount} is outside +-${Math.round(tolerance * 100)} %`);
  }
  return { branch: announced, followed: true, alert: null, info: { kind: 'index-branch-followed', reason: `now building ${announced} (${candidate.crateCount} crates, was ${previousCrateCount} on ${current})` } };
}

/**
 * S6: one upstream feature (alr releases, docs list, PR list). On success the value is refreshed and the miss counter
 * reset. On failure the LAST GOOD value is kept together with its date; `degraded` is set once the consecutive miss
 * count reaches `degradeAfter` (3 for releases/docs, 1 for the PR list). Never throws on an upstream failure.
 * last: { value, at, misses, since } | undefined.  result: { ok: true, data } | { ok: false, error }.
 */
export function resolveUpstream({ feature, result, last, now, degradeAfter }) {
  if (result.ok) return { value: result.data, at: iso(now), misses: 0, since: null, degraded: null };
  const misses = (last?.misses ?? 0) + 1;
  const since = last?.since ?? iso(now);
  const degraded = misses >= degradeAfter ? { feature, reason: `upstream unavailable for ${misses} consecutive build(s): ${result.error}${last?.value === undefined || last?.value === null ? '; no earlier value' : `; showing last good value from ${last.at}`}`, since } : null;
  return { value: last?.value ?? null, at: last?.at ?? null, misses, since, degraded };
}

/**
 * Criteria 17 and 22: the whole build plan.
 *  - index unparseable (or not obtainable) -> deploy=false + L2 alert (never deploys an unparseable index);
 *    with a deletion in the same index the incident site is suggested.
 *  - upstream failures never stop the deploy: last good dated values + `degraded` entries.
 * input: { state: {index_branch, crate_count, upstream:{feature:{value,at,misses,since}}}, index: {probe|null, error?}, announced,
 *          candidate, upstream: {feature: result}, now, cfg }
 */
export function planBuild({ state, index, announced, candidate, upstream, now, cfg }) {
  const alerts = [];
  const nextUpstream = {};
  const degraded = [];
  for (const [feature, result] of Object.entries(upstream)) {
    const r = resolveUpstream({ feature, result, last: state.upstream?.[feature], now, degradeAfter: cfg.degrade.misses[feature] ?? cfg.degrade.defaultMisses });
    nextUpstream[feature] = { value: r.value, at: r.at, misses: r.misses, since: r.since };
    if (r.degraded) degraded.push(r.degraded);
  }

  const probe = index?.probe ?? null;
  const base = { alerts, degraded, nextState: { ...state, upstream: nextUpstream }, incidentSuggested: false };
  if (!probe || probe.parseErrors.length > 0) {
    const why = !probe ? `index unavailable: ${index?.error ?? 'no probe result'}` : `${probe.parseErrors.length} manifest(s) unparseable, first: ${probe.parseErrors[0].file}: ${probe.parseErrors[0].error}`;
    const incidentSuggested = !!probe && probe.deletions.length > 0;
    alerts.push({
      kind: 'index-invalid', labels: ['alert', 'site-build-failing'], title: 'Site build is failing',
      body: `L2: the index failed validation, nothing was deployed (the previous deployment stays live): ${why}.${incidentSuggested ? ` The index also contains ${probe.deletions.length} deleted manifest(s): consider the incident site (RUNBOOK.md, "Incident").` : ''}`,
    });
    return { ...base, deploy: false, branch: state.index_branch, followed: false, incidentSuggested };
  }

  const decision = decideIndexBranch({ current: state.index_branch, announced, candidate, previousCrateCount: state.crate_count, tolerance: cfg.tolerance });
  if (decision.alert) alerts.push({ kind: decision.alert.kind, labels: ['alert', 'index-branch'], title: 'Index branch announced but not followed', body: decision.alert.reason });
  if (decision.info) alerts.push({ kind: decision.info.kind, labels: ['info', 'index-branch-followed'], title: 'Site now builds a new index branch', body: decision.info.reason });
  const crateCount = decision.followed ? candidate.crateCount : probe.crateCount;
  return { ...base, deploy: true, branch: decision.branch, followed: decision.followed, nextState: { ...state, index_branch: decision.branch, crate_count: crateCount, upstream: nextUpstream } };
}

/** L3: age of the LIVE meta.json. fetched: { ok, meta?, error? }. */
export function evaluateStaleness({ fetched, now, amberHours, redDays }) {
  if (!fetched.ok) return { state: 'unknown', reason: `live meta.json unreachable: ${fetched.error}` };
  const built = Date.parse(fetched.meta?.built_at);
  if (Number.isNaN(built)) return { state: 'unknown', reason: 'live meta.json has no valid built_at' };
  const ageHours = (now - built) / HOUR;
  if (ageHours > redDays * 24) return { state: 'red', ageHours, reason: `built_at ${fetched.meta.built_at} is older than ${redDays} d` };
  if (ageHours > amberHours) return { state: 'stale', ageHours, reason: `built_at ${fetched.meta.built_at} is older than ${amberHours} h` };
  return { state: 'ok', ageHours, reason: 'fresh' };
}

/** R12: RDAP domain answer -> expiry. */
export function rdapExpiry(rdap, now, warnDays) {
  const ev = (rdap?.events ?? []).find((e) => e.eventAction === 'expiration');
  const at = Date.parse(ev?.eventDate);
  if (Number.isNaN(at)) return { state: 'unknown', reason: 'RDAP answer has no expiration event' };
  const daysLeft = Math.floor((at - now) / DAY);
  return { state: daysLeft <= warnDays ? 'expiring' : 'ok', daysLeft, expiresAt: ev.eventDate };
}

/** Weekly window for R12: Monday 06:00-06:59 UTC. */
export const isRdapWindow = (now) => { const d = new Date(now); return d.getUTCDay() === 1 && d.getUTCHours() === 6; };

/** L6: quarterly checklist day: the 1st of Jan/Apr/Jul/Oct (UTC). Returns the quarter id or null. */
export function quarterlyId(now) {
  const d = new Date(now);
  if (d.getUTCDate() !== 1 || ![0, 3, 6, 9].includes(d.getUTCMonth())) return null;
  return `${d.getUTCFullYear()}-Q${d.getUTCMonth() / 3 + 1}`;
}

/**
 * Criterion 22: restoring the normal site after an incident needs the OTHER operator's acknowledgement on the
 * incident issue: a comment starting with `ACK` by PO or BO who is not the person triggering the restore.
 * comments: [{ user: {login}, body }].
 */
export function incidentAcknowledged({ comments, actor, operators }) {
  const ops = new Set(operators);
  return comments.some((c) => ops.has(c.user?.login) && c.user.login !== actor && /^\s*ACK\b/.test(c.body ?? ''));
}
