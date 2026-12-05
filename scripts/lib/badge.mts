import { readFileSync } from 'node:fs';

const LOGO = readFileSync(new URL('./badge-logo.svg', import.meta.url), 'utf8');

/**
 * shields.io endpoint JSON, byte-compatible with https://alire.ada.dev/badges/<crate>.json:
 * 4-space indent, key order schemaVersion,label,message,logoSvg,color, trailing "\n".
 * External-only crates (no release) get message "" like the live site.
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
