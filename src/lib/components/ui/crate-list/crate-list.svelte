<!-- Kit F4 `CrateList`: a compact list of crates, one row each: the name (a link; it breaks only after "_"), the description on one line
     (cut with an ellipsis; the full text is on the crate page: no title attribute, which could carry an address), and on the right either a `value` (text, e.g. a count; `valueSuffix` is read by
     screen readers after it: "10 direct dependents") or a `date` ({ iso, text }: a <time> with the absolute UTC tooltip, no relative text).
     An item with `offDemo` (demo mode, src/lib/demo.ts) says "→ current site" inside its link, like DemoMark.
     Meant for the body of a ruled Panel (<Panel ruled>), which draws the rules and the padding. `ordered`: an <ol> (a ranking).
     Rules: src/styles/global.css, "CrateList".
     Example: <Panel title="Most used" ruled><CrateList ordered valueSuffix="direct dependents" items={[{ name: 'hal', href: '…', description: 'HAL', value: '30' }]} /></Panel> -->
<script lang="ts">
  import { timeAttrs } from '../../../dates.ts';

  interface Item { name: string; href: string; description?: string | null; value?: string; date?: { iso: string; text: string } | null; offDemo?: boolean }
  let { items, ordered = false, valueSuffix }: { items: Item[]; ordered?: boolean; valueSuffix?: string } = $props();
  const parts = (n: string) => n.split(/(?<=_)/);
</script>

<svelte:element this={ordered ? 'ol' : 'ul'} data-slot="crate-list">
  {#each items as it (it.name)}
    <li>
      <a data-slot="crate-list-name" class="link focus-ring" href={it.href}>{#each parts(it.name) as p, i}{#if i > 0}<wbr />{/if}{p}{/each}{#if it.offDemo}<span class="demo-ext"> → current site</span>{/if}</a>
      {#if it.description}<span data-slot="crate-list-desc" data-user-content>{it.description}</span>{/if}
      {#if it.date}<span data-slot="crate-list-value"><time {...timeAttrs(it.date.iso)}>{it.date.text}</time></span>{:else if it.value !== undefined}<span data-slot="crate-list-value">{it.value}{#if valueSuffix}<span class="sr-only"> {valueSuffix}</span>{/if}</span>{/if}
    </li>
  {/each}
</svelte:element>
