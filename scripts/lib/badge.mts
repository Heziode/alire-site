import { readFileSync } from 'node:fs';

const LOGO = readFileSync(new URL('./badge-logo.svg', import.meta.url), 'utf8');

/**
 * shields.io endpoint JSON, byte-compatible with https://alire.ada.dev/badges/<crate>.json:
 * 4-space indent, key order schemaVersion,label,message,logoSvg,color, trailing "\n".
 * External-only crates (no release) get message "" like the live site. `latestVersion` is the message verbatim.
 */
export function badgeJson(crate: string, latestVersion: string | null): string {
  return '{\n'
    + '    "schemaVersion": 1,\n'
    + `    "label": ${JSON.stringify(crate)},\n`
    + `    "message": ${JSON.stringify(latestVersion ?? '')},\n`
    + `    "logoSvg": ${JSON.stringify(LOGO)},\n`
    + '    "color": "9cf"\n'
    + '}\n';
}

/** Badge of a crate removed from the index: identical byte format, message "removed" (11:217-219). */
export const removedBadgeJson = (crate: string): string => badgeJson(crate, 'removed');

export type CrateState = 'active' | 'removed';
const STATE_COLOR: Record<CrateState, string> = { active: 'brightgreen', removed: 'lightgrey' };

/**
 * State badge at its own URL (/badges/<crate>/state.json), so /badges/<crate>.json keeps meaning "latest version".
 * Same shields endpoint layout as badgeJson (same logo), `label` = crate name, `message` = the state.
 * `active`: the crate is in the index. `removed`: it was deleted from the index (tombstone).
 */
export function stateBadgeJson(crate: string, state: CrateState): string {
  return '{\n'
    + '    "schemaVersion": 1,\n'
    + `    "label": ${JSON.stringify(crate)},\n`
    + `    "message": ${JSON.stringify(state)},\n`
    + `    "logoSvg": ${JSON.stringify(LOGO)},\n`
    + `    "color": ${JSON.stringify(STATE_COLOR[state])}\n`
    + '}\n';
}
