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
 * Criterion 22 (F2): while an incident is published no scheduled/push/dispatch build may replace the incident site.
 * State is data/incident.json: { active: true, issue, since, published_by } or, after a restore,
 * { active: false, issue, cleared_by }. Fail closed: ONLY an absent file (`undefined`) means "no incident". A present value
 * must be a JSON object with a boolean `active`; anything else (null, array, string, {}, non-boolean `active`) blocks.
 */
export function incidentBlocksDeploy(incident) {
  if (incident === undefined) return { blocked: false };
  if (incident === null || typeof incident !== 'object' || Array.isArray(incident)) {
    const got = incident === null ? 'null' : Array.isArray(incident) ? 'an array' : `a ${typeof incident}`;
    return { blocked: true, reason: `incident.json is not a JSON object (got ${got}); treated as an active incident, fix the flag on the data branch` };
  }
  if (typeof incident.active !== 'boolean') {
    return { blocked: true, reason: 'incident.json has no boolean `active`; treated as an active incident, fix the flag on the data branch' };
  }
  if (incident.active === false) return { blocked: false };
  return { blocked: true, reason: `incident active since ${incident.since ?? 'unknown'} (issue #${incident.issue ?? '?'}); restore it with deploy-incident (mode restore, needs the other operator's ACK)` };
}

/**
 * Criteria 12, 17, 22: what the build may do. The S6 last-good caching of docs / install / pending is a build-time concern
 * of the generator (src/generated/degraded.json); this plan only decides about the INDEX:
 *  - incident active -> no deploy, no alert (the incident issue exists), `blocked`;
 *  - index unparseable (or not obtainable) -> deploy=false + L2 alert (never deploys an unparseable index);
 *    with a deletion in the same index the incident site is suggested;
 *  - announced branch followed only when it parses and the crate count is within tolerance.
 * input: { state: {index_branch, crate_count}, index: {probe|null, error?}, announced, candidate, incident, cfg }
 */
export function planBuild({ state, index, announced, candidate, incident, cfg }) {
  const alerts = [];
  const base = { alerts, nextState: { ...state }, incidentSuggested: false, blocked: false };
  const inc = incidentBlocksDeploy(incident);
  if (inc.blocked) return { ...base, blocked: true, blockedReason: inc.reason, deploy: false, branch: state.index_branch, followed: false };

  const probe = index?.probe ?? null;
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
  return { ...base, deploy: true, branch: decision.branch, followed: decision.followed, nextState: { ...state, index_branch: decision.branch, crate_count: crateCount } };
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
 * incident issue: a comment starting with `ACK` by PO or BO who is neither the person triggering the restore (`actor`)
 * nor, when given, the operator who published the incident (`publisher`, read from the active flag).
 * EDITED comments never count: a maintainer can edit someone else's comment and the REST API keeps the original
 * author's login, so an edit could forge an ACK. Two independent checks, BOTH required:
 *  1. REST timestamps (`unedited`): `created_at` is a string and `updated_at` equals it. Necessary, NOT sufficient:
 *     GitHub timestamps have second precision, an edit within the second of creation leaves them equal (review R4).
 *  2. GitHub's own edit marker (`neverEdited`): the GraphQL `IssueComment` node of that very comment says
 *     `lastEditedAt === null` and `includesCreatedEdit === false`. This is the positive never-edited proof.
 * Fail closed everywhere: a missing timestamp, id, proof or proof field does not count; the operator posts a fresh ACK.
 * comments: [{ id, node_id, user: {login}, body, created_at, updated_at }] (GitHub REST issue comments).
 * proofs: Map<node_id, { id, fullDatabaseId, author: {login}, lastEditedAt, includesCreatedEdit }> (GraphQL nodes).
 */
export const unedited = (c) => typeof c.created_at === 'string' && c.created_at !== '' && c.updated_at === c.created_at;

/** Everything but the edit proof: an operator other than actor/publisher, equal REST timestamps, body starts with ACK. */
export function ackCandidate(c, { actor, operators, publisher }) {
  const login = c?.user?.login;
  return typeof login === 'string' && operators.includes(login) && login !== actor && (publisher === undefined || login !== publisher)
    && unedited(c) && /^\s*ACK\b/.test(c.body ?? '');
}

/**
 * Positive proof that REST comment `c` was never edited. `proof` must be the GraphQL node of the SAME comment (global id
 * = REST `node_id`, `fullDatabaseId` = REST `id`, same author) and carry both edit markers with exactly the never-edited
 * values. Anything absent, of another type, or about another comment is NOT a proof.
 */
export function neverEdited(c, proof) {
  if (proof === null || typeof proof !== 'object' || Array.isArray(proof)) return false;
  if (typeof c?.node_id !== 'string' || c.node_id === '' || proof.id !== c.node_id) return false;
  if (!Number.isSafeInteger(c.id) || c.id <= 0 || proof.fullDatabaseId !== String(c.id)) return false;
  if (typeof c.user?.login !== 'string' || proof.author?.login !== c.user.login) return false;
  return Object.hasOwn(proof, 'lastEditedAt') && proof.lastEditedAt === null && proof.includesCreatedEdit === false;
}

export function incidentAcknowledged({ comments, actor, operators, publisher, proofs }) {
  if (!(proofs instanceof Map)) return false;
  return comments.some((c) => ackCandidate(c, { actor, operators, publisher }) && neverEdited(c, proofs.get(c.node_id)));
}
