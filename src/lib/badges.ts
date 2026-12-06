// D-J37: the shields.io badge images of the crate page and the Markdown a user pastes into a README.
// The badge JSON endpoints (public/badges/<crate>.json, state.json) are unchanged; these only point shields.io at them. The absolute URL
// of those endpoints needs the site's public URL: SITE_URL at build time (e.g. https://alire.ada.dev/ or https://org.github.io/repo/).
// Unset (local build, subpath preview) -> null: no image, no snippet, the page keeps its plain links.
import { BADGE_IMAGE_HOST } from './readme-forges.ts';

export interface BadgeImage { kind: 'version' | 'state'; src: string; alt: string; markdown: string }

/** The normalized public base URL (https, ends with "/"), null when unset or empty; a set but invalid value is a build error, never ignored. */
export function siteBase(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === '') return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new Error(`SITE_URL is not a URL: ${raw}`); }
  if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.search !== '' || u.hash !== '') throw new Error(`SITE_URL must be an https URL without credentials, query or fragment: ${raw}`);
  return u.href.endsWith('/') ? u.href : `${u.href}/`;
}

export function badgeImages(raw: string | undefined, crate: string): BadgeImage[] | null {
  const base = siteBase(raw);
  if (!base) return null;
  const name = encodeURIComponent(crate);
  const page = `${base}crates/${name}.html`;
  const make = (kind: 'version' | 'state', json: string, alt: string): BadgeImage => {
    const src = `https://${BADGE_IMAGE_HOST}/endpoint?url=${encodeURIComponent(`${base}${json}`)}`;
    return { kind, src, alt, markdown: `[![${alt}](${src})](${page})` };
  };
  return [
    make('version', `badges/${name}.json`, `${crate} latest version badge`),
    make('state', `badges/${name}/state.json`, `${crate} state badge`),
  ];
}
