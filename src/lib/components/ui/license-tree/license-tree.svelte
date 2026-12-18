<!-- Kit F3 `LicenseTree`: the declared-license tree of a release (data: `LicensesPart.tree.root` of src/lib/theme-data.ts). Nested lists, no
     script: readable and navigable without JS. Each node: the crate (a link to its release page), its version, the constraint and the case()
     condition of the edge that leads to it, its licenses (SPDX ids linked, operators as small text, WITH kept with its license), and, when
     it is not simply declared, a `Status` (icon + word + --status-* colour, never colour alone) with the reason. A node already shown higher
     in the tree is a link to its first occurrence (#anchor), never expanded twice. Render the kit's `StatusSprite` once on the page.
     Rules: src/styles/global.css, "License tree". Props: `root`, `label` (accessible name of the list).
     Example: <StatusSprite /> <LicenseTree root={data.licenseTree.tree.root} label="License tree of tzif 3.0.3" /> -->
<script lang="ts">
  import type { LicenseNodeView } from '../../../licenses.ts';
  import { Status } from '../status/index.ts';
  import { NEW_TAB_HINT, USER_REL } from '../../../external-link.ts';
  import { cn } from '../../../utils.ts';

  let { root, label, class: className }: { root: LicenseNodeView; label: string; class?: string } = $props();

  const STATUS: Record<string, { tone: 'warn' | 'fail' | 'unknown' | 'untested'; label: string }> = {
    'to-verify': { tone: 'warn', label: 'To verify' },
    unresolved: { tone: 'fail', label: 'Unresolved' },
    external: { tone: 'unknown', label: 'External' },
    virtual: { tone: 'untested', label: 'Virtual' },
  };
  // Lot L: the OSADL verdict of a node for one distribution option (labels say "per OSADL", never "compatible": the release synthesis does).
  const VERDICT: Record<string, { tone: 'ok' | 'fail' | 'unknown'; label: string }> = {
    yes: { tone: 'ok', label: 'Yes per OSADL' },
    no: { tone: 'fail', label: 'No per OSADL' },
    conditional: { tone: 'unknown', label: 'Check per OSADL' },
    unknown: { tone: 'unknown', label: 'Check per OSADL' },
  };
</script>

{#snippet assessed(n: LicenseNodeView)}
  {#if n.assessment}
    <span data-node-assessment>
      {#if n.assessment.level1 === 'alert'}<span data-node-alert><Status tone="warn" label="Alert: check" /></span>{:else if n.assessment.level1 === 'conditions'}<span data-node-conditions><Status tone="unknown" label="Conditions to check" /></span>{/if}
      {#each n.assessment.byDistribution as v}
        <span data-node-verdict={v.verdict} data-distribution={v.distribution}><Status tone={VERDICT[v.verdict].tone} label={n.assessment.byDistribution.length > 1 ? `${VERDICT[v.verdict].label} (${v.distribution})` : VERDICT[v.verdict].label} /></span>
      {/each}
    </span>
  {/if}
{/snippet}

{#snippet license(n: LicenseNodeView)}
  {#each n.licenses as l, i}
    {#if i > 0}<span class="license-tree-sep">, </span>{/if}
    {#if l.tokens === null}
      <span data-license-text>{l.text}</span>
    {:else}
      <span data-license-expr>{#each l.tokens as t, j}{#if j > 0 && l.tokens[j - 1].text !== '(' && t.text !== ')'}{' '}{/if}{#if t.kind === 'op'}<small data-spdx-op>{t.text}</small>{:else if (t.kind === 'license' || t.kind === 'exception') && t.href}<a class="link" href={t.href} target="_blank" rel={USER_REL} data-spdx-id>{t.text}<span class="sr-only" data-new-tab-hint>{NEW_TAB_HINT}</span></a>{:else}<span>{t.text}</span>{/if}{/each}</span>
    {/if}
  {/each}
{/snippet}

{#snippet node(n: LicenseNodeView)}
  <li id={n.id} data-status={n.status} data-ref={n.ref ? '' : undefined}>
    <div data-slot="license-node">
      <span data-node-name>{#if n.href}<a class="link" href={n.href}>{n.crate}{#if n.offDemo}<span class="demo-ext"> → current site</span>{/if}</a>{:else}<span>{n.crate}</span>{/if}{#if n.version}{' '}<span data-node-version>{n.version}</span>{/if}</span>
      {#if n.constraint}<span data-node-constraint>{n.constraint}</span>{/if}
      {#if n.condition}<span data-node-condition>when {n.condition}</span>{/if}
      {#if n.licenses.length > 0}<span data-node-licenses>{@render license(n)}</span>{/if}
      {@render assessed(n)}
      {#if n.status !== 'declared'}
        <span data-node-status><Status tone={STATUS[n.status].tone} label={STATUS[n.status].label} />{#if n.reason}<span data-node-reason>{n.reason}</span>{/if}</span>
      {/if}
      {#if n.ref}<a class="link" href={`#${n.ref}`} data-node-ref>{n.cycle ? 'Cycle: back to' : n.status === 'virtual' ? 'Same alternatives as above' : 'Listed above'}<span class="sr-only"> ({n.crate}{n.version ? ` ${n.version}` : ''})</span></a>{/if}
    </div>
    {#if n.children.length > 0}
      {#if n.status === 'virtual'}<p data-node-alternatives>Any one of:</p>{/if}
      <ul>{#each n.children as c (c.id)}{@render node(c)}{/each}</ul>
    {/if}
  </li>
{/snippet}

<ul data-slot="license-tree" aria-label={label} class={cn(className)}>{@render node(root)}</ul>
