// Loads config/ops.toml + config/thresholds.toml and validates what the ops scripts rely on.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';

export class OpsError extends Error {}
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadConfig({ opsPath = join(root, 'config', 'ops.toml'), thresholdsPath = join(root, 'config', 'thresholds.toml'), env = process.env } = {}) {
  let ops, th;
  try {
    ops = parse(readFileSync(opsPath, 'utf8'));
    th = parse(readFileSync(thresholdsPath, 'utf8'));
  } catch (e) {
    throw new OpsError(`cannot load config: ${e.message}`);
  }
  const need = (cond, msg) => { if (!cond) throw new OpsError(`config/ops.toml: ${msg}`); };
  const p = ops.people ?? {};
  need(typeof p.product_owner === 'string' && p.product_owner, 'people.product_owner missing');
  need(typeof p.build_owner === 'string' && p.build_owner, 'people.build_owner missing');
  need(Array.isArray(p.org_owners) && p.org_owners.length >= 2 && p.org_owners.every((x) => typeof x === 'string' && x), 'people.org_owners needs at least 2 logins');
  for (const k of ['index_url', 'index_branch', 'alr_releases_url', 'live_meta_url', 'rdap_url']) need(typeof ops.upstream?.[k] === 'string' && ops.upstream[k], `upstream.${k} missing`);
  for (const k of ['banner_amber_hours', 'banner_red_days', 'index_branch_count_tolerance']) need(typeof th[k] === 'number', `thresholds.toml ${k} missing`);
  const placeholders = [p.product_owner, p.build_owner, ...p.org_owners].filter((x) => x.startsWith('TODO-human'));
  // Repository variables (ALIRE_PRODUCT_OWNER, ALIRE_BUILD_OWNER, ALIRE_ORG_OWNERS = comma list) override the file when non-empty.
  // A TODO-human placeholder is not a login: it becomes "nobody" (no assignee, no @mention, no operator for ACKs), so a repository
  // whose operators are not configured never sends a made-up login to GitHub.
  const real = (x) => { const t = typeof x === 'string' ? x.trim() : ''; return t && !t.startsWith('TODO-human') ? t : ''; };
  const po = real(env.ALIRE_PRODUCT_OWNER) || real(p.product_owner);
  const bo = real(env.ALIRE_BUILD_OWNER) || real(p.build_owner);
  const envOwners = (env.ALIRE_ORG_OWNERS ?? '').split(',').map(real).filter(Boolean);
  const owners = (envOwners.length ? envOwners : p.org_owners.map(real)).filter(Boolean);
  // ALIRE_LIVE_META_URL (non-empty) overrides upstream.live_meta_url: the workflows derive it from SITE_URL.
  const liveMetaUrl = (env.ALIRE_LIVE_META_URL ?? '').trim() || ops.upstream.live_meta_url;
  return {
    people: { po, bo, owners, assignees: [...new Set([po, bo].filter(Boolean))] },
    upstream: { ...ops.upstream, live_meta_url: liveMetaUrl },
    domain: { warnDays: ops.domain?.expiry_warn_days ?? 60 },
    amberHours: th.banner_amber_hours,
    redDays: th.banner_red_days,
    tolerance: th.index_branch_count_tolerance,
    placeholders,
  };
}
