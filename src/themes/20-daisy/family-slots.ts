// Theme 20 · daisyUI lab: the family components (lot S2-2). A family may replace a generic part of the pages with its own component,
// `alire/<NN-slug>/<Slot>.astro` (e.g. alire/05-brutalisme/Brand.astro), rendered by parts/FamilySlot.astro where that part sits.
// Discovered here by an eager glob, no registry to edit: a new file is picked up by the build (the dev server: on restart). The family's
// skin (the `html[data-skin]` value its CSS is scoped by) is read from the `skin` of its themes, alire/<NN-slug>.ts.
// Production renders the component of config.ts's family (two families for light and dark stop the build when a slot has a component:
// parts/FamilySlot.astro); the lab renders every
// family's component and the default, each marked with its family, and familySlotCss() shows the one of the skin in force.
import type { ThemeDef } from './themes.ts';
import { LABELS, type LabelKey } from './labels.ts';

/** The parts a family may replace; their props are listed in the README ("Family components"). */
export const SLOT_NAMES = ['Brand', 'Dateline', 'HeroMain', 'HeroAside', 'Stats', 'PerYear', 'Letters', 'Tags', 'Tabs', 'CrateHead', 'Facts', 'People', 'Install', 'ListIndex'] as const;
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

// S3-10 the families' texts: alire/<NN-slug>/labels.json, { "<key of LABELS>": "text" } (an unknown key stops the build)
const labelModules = import.meta.glob<{ default: Record<string, string> }>('./alire/*/labels.json', { eager: true });
const LABELS_BY_SKIN = new Map<string, Partial<Record<LabelKey, string>>>();
for (const [path, m] of Object.entries(labelModules)) {
  const family = path.match(/\/alire\/([^/]+)\/labels\.json$/)?.[1] ?? '';
  const skin = SKINS[family];
  if (!skin) throw new Error(`[theme 20] ${path}: no alire/${family}.ts with a skin`);
  for (const k of Object.keys(m.default)) if (!(k in LABELS)) throw new Error(`[theme 20] ${path}: unknown label "${k}" (labels.ts)`);
  LABELS_BY_SKIN.set(skin, m.default as Partial<Record<LabelKey, string>>);
}

/** The text of a label for a skin (the family's, else the default), and every family's own text of it (the lab renders them all). */
export const labelFor = (k: LabelKey, skin: string | undefined): string => (skin ? LABELS_BY_SKIN.get(skin)?.[k] : undefined) ?? LABELS[k];
export const familyLabels = (k: LabelKey): { skin: string; text: string }[] =>
  [...LABELS_BY_SKIN].filter(([, l]) => l[k] !== undefined).map(([skin, l]) => ({ skin, text: l[k]! }));

/** Lab only: hide a family's components (and texts) while its skin is not in force, and a default while the skin in force replaces it. */
export function familySlotCss(): string {
  const skins = [...new Set([...[...BY_SLOT.values()].flat().map((c) => c.skin), ...LABELS_BY_SKIN.keys()])];
  // A6 (S3 review r1, G1): a skin whose "All tags" link text differs keeps its link without A6, so the hero's fallback line (pages/Home.astro,
  // .dz-a6-fallback, shown otherwise only while the tags block is off) shows for it
  const a6Fallback = familyLabels('mostUsedTags.more').filter((x) => x.text.trim() !== 'All tags')
    .map((x) => `html[data-skin="${x.skin}"] body .dz-a6-fallback{display:block}`);
  return [
    ...skins.map((s) => `html:not([data-skin="${s}"]) [data-fam="${s}"],html[data-skin="${s}"] [data-fam-default~="${s}"]{display:none!important}`),
    'html:not([data-l-hide~="mostUsedTags"]) .dz-a6-fallback{display:none}',
    ...a6Fallback,
  ].join('\n');
}
