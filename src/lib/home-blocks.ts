// B3-6: how the home blocks are grouped into runs (components/home/HomeSections.astro). A run of list blocks shares one grid of
// layout.home.columns columns from md; the other blocks are full width. Pure, unit-tested (tests/unit/theme-b3.test.mts).
import type { HomeBlock } from './theme-schema.ts';

/** The blocks that are lists of cells. `latestUpdates` joins them only when the theme says `layout.home.latestUpdates: 'grid'`. */
export const LIST_BLOCKS: HomeBlock[] = ['newCrates', 'collections', 'mostUsedTags', 'mostUsedCrates'];

export interface BlockRun {
  grid: boolean;
  ids: HomeBlock[];
}

/** The runs of `sections` in order. Consecutive list blocks form one grid run. `latestUpdatesInGrid` (layout.home.latestUpdates
 * 'grid') makes latestUpdates a list block too, so it shares the grid of its neighbours (the compact variant: one cell). With 'block'
 * (00-base) latestUpdates is a full-width block, as before. */
export function blockRuns(sections: HomeBlock[], latestUpdatesInGrid = false): BlockRun[] {
  const isList = (id: HomeBlock) => LIST_BLOCKS.includes(id) || (latestUpdatesInGrid && id === 'latestUpdates');
  const runs: BlockRun[] = [];
  for (const id of sections) {
    const grid = isList(id);
    const last = runs.at(-1);
    if (grid && last?.grid) last.ids.push(id);
    else runs.push({ grid, ids: [id] });
  }
  return runs;
}
