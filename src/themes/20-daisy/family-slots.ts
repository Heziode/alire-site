// Theme 20 · daisyUI lab: the family components (lot S2-2). A family may replace a generic part of the pages with its own component,
// `alire/<NN-slug>/<Slot>.astro` (e.g. alire/05-brutalisme/Brand.astro), rendered by parts/FamilySlot.astro where that part sits.
// Discovered here by an eager glob, no registry to edit: a new file is picked up by the build (the dev server: on restart). The family's
// skin (the `html[data-skin]` value its CSS is scoped by) is read from the `skin` of its themes, alire/<NN-slug>.ts.
// Production renders the component of config.ts's family (two families for light and dark stop the build when a slot has a component:
// parts/FamilySlot.astro); the lab renders every
// family's component and the default, each marked with its family, and familySlotCss() shows the one of the skin in force.
import type { ThemeDef } from './themes.ts';

/** The parts a family may replace; their props are listed in the README ("Family components"). */
export const SLOT_NAMES = ['Brand', 'HeroAside', 'Stats', 'PerYear', 'Letters', 'Tags', 'Tabs', 'CrateHead', 'Facts', 'Install', 'ListIndex'] as const;
export type SlotName = (typeof SLOT_NAMES)[number];

export interface FamilyComponent { family: string; skin: string; component: unknown }

const themeModules = import.meta.glob<{ default: ThemeDef[] }>('./alire/*.ts', { eager: true });
const componentModules = import.meta.glob<{ default: unknown }>('./alire/*/*.astro', { eager: true });

/** Family folder (NN-slug) → skin. */
const SKINS: Record<string, string> = Object.fromEntries(
  Object.entries(themeModules)
    .map(([path, m]) => [path.replace(/^.*\/|\.ts$/g, ''), m.default.find((t) => t.skin)?.skin ?? ''])
    .filter(([, skin]) => skin),
);

const BY_SLOT = new Map<string, FamilyComponent[]>();
for (const [path, m] of Object.entries(componentModules)) {
  const [, family, slot] = path.match(/\/alire\/([^/]+)\/([^/]+)\.astro$/) ?? [];
  if (!(SLOT_NAMES as readonly string[]).includes(slot)) throw new Error(`[theme 20] ${path}: unknown family slot "${slot}" (slots: ${SLOT_NAMES.join(', ')})`);
  const skin = SKINS[family];
  if (!skin) throw new Error(`[theme 20] ${path}: no alire/${family}.ts with a skin`);
  BY_SLOT.set(slot, [...(BY_SLOT.get(slot) ?? []), { family, skin, component: m.default }]);
}

/** Every family component of a slot. */
export const familyComponents = (slot: SlotName): FamilyComponent[] => BY_SLOT.get(slot) ?? [];

/** The component of the family of `skin` for a slot, if that family provides one. */
export const componentFor = (slot: SlotName, skin: string | undefined) => (skin ? familyComponents(slot).find((c) => c.skin === skin) : undefined);

/** Lab only: hide a family's components while its skin is not in force, and a default while the skin in force replaces it. */
export function familySlotCss(): string {
  const skins = [...new Set([...BY_SLOT.values()].flat().map((c) => c.skin))];
  return skins
    .map((s) => `html:not([data-skin="${s}"]) [data-fam="${s}"],html[data-skin="${s}"] [data-fam-default~="${s}"]{display:none!important}`)
    .join('\n');
}
