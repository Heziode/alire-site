// The selected theme as the pages see it (docs/themes.md). The alias $theme (astro.config.mjs) is src/themes/<ALIRE_THEME>/, default
// 00-base. The manifest was already validated before the build started (astro.config.mjs); it is validated again here, where it is
// read, so a page can never see an unchecked one. Zones: the components of src/themes/<id>/zones/, looked up by the manifest's names.
import raw from '$theme/theme.ts';
import { SLOT_FILES, validateManifest, type ZoneKey } from './theme-schema.ts';
import { themeId } from '../../scripts/lib/theme-env.mjs';

const zoneModules = import.meta.glob<{ default: unknown }>('$theme/zones/*.astro', { eager: true });
const zoneByName = new Map(Object.entries(zoneModules).map(([path, mod]) => [path.replace(/^.*\/zones\/|\.astro$/g, ''), mod.default]));

export const THEME_ID: string = themeId();
export const theme = validateManifest(raw, THEME_ID, [...zoneByName.keys()]);

/** The component filling a free zone, or null when the theme leaves it empty (the socle then renders nothing, not even a wrapper). */
export function zone(key: ZoneKey): any {
  const name = theme.zones[key];
  return name ? zoneByName.get(name) ?? null : null;
}

/** The light hero of the theme (CDC A16, `hero: 'light'`: zones/Hero.astro), or null: a theme without a hero renders nothing. */
export function heroComponent(): any {
  return theme.hero === 'light' ? zoneByName.get('Hero') ?? null : null;
}

/** A socle slot the theme replaces by a file of zones/ (SLOT_FILES: `HomeAside`, `Wordmark`), or null: the socle's own renders. */
export function slotComponent(name: (typeof SLOT_FILES)[number]): any {
  return zoneByName.get(name) ?? null;
}
