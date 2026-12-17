<!-- Kit F5 `ReleaseDiff`: "Changes since <previous release>" of a release page, from ReleaseData.changes (src/lib/theme-data.ts
     ReleaseChanges, docs/themes.md "Release changes"). States: first release, nothing but the version, only the pinned source, changes.
     Order: the licence (put first, in its own box), the pinned source (a forge comparison link only when the data has one), dependencies,
     values, keys added / removed. Every change carries an icon AND a word (Added, Removed, Changed) in its token colour
     (--diff-added, --diff-removed, --diff-changed): never the colour alone. No JS (long values fold in a native <details>), no frame inside
     the section but the licence box. Rules: src/styles/global.css, "ReleaseDiff". Props: `changes`, `id` (heading id, "changes"), `level` (2).
     Example: <ReleaseDiff changes={data.changes} /> -->
<script lang="ts">
  import Parts from './parts.svelte';
  import { maskAttr, type Part } from '../../../../../scripts/lib/diff-view.mts';
  import type { ReleaseChanges } from '../../../theme-data';
  import { NEW_TAB_HINT, USER_REL } from '../../../external-link';

  let { changes, id = 'changes', level = 2 }: { changes: ReleaseChanges; id?: string; level?: 2 | 3 } = $props();
  const c = $derived(changes);
  const d = $derived(changes.diff);
  const sub = $derived(`h${level + 1}`);
  /** A value longer than this folds (native <details>). */
  const LONG = 120;
  const one = (p: Part[]): string | null => (p.length === 1 && typeof p[0] === 'string' ? p[0] : null);
  const depHref = (p: Part[]): string | null => { const n = one(p); return n !== null ? (c.depHrefs[n] ?? null) : null; };
  const deps = $derived(d ? d.dependencies.added.length + d.dependencies.removed.length + d.dependencies.changed.length : 0);
  const values = $derived(d ? d.lists.length + d.changed.length : 0);
  const keys = $derived(d ? d.added.length + d.removed.length : 0);
  const WORD = { added: 'Added', removed: 'Removed', changed: 'Changed' } as const;
</script>

{#snippet mark(kind: 'added' | 'removed' | 'changed', word: string = WORD[kind])}
  <span class="release-diff-mark" data-change-mark={kind}><svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">{#if kind === 'added'}<path d="M8 3.5v9M3.5 8h9" />{:else if kind === 'removed'}<path d="M3.5 8h9" />{:else}<path d="M2.5 5.5h9.5l-2.5-2.5M13.5 10.5H4l2.5 2.5" />{/if}</svg>{word}</span>
{/snippet}

{#snippet dep(name: Part[])}
  {@const href = depHref(name)}
  {#if href}<a class="link" {href}><Parts parts={name} /></a>{:else}<Parts parts={name} />{/if}
{/snippet}

{#snippet when(w: Part[] | null)}{#if w}<span class="release-diff-when">{' '}(when <Parts parts={w} />)</span>{/if}{/snippet}

{#snippet people(label: string, list: { name: string | null; email_obf: string | null }[])}
  <dt class="text-muted-foreground">{label}</dt>
  <dd class="min-w-0"><ul class="grid gap-1">{#if list.length === 0}<li class="text-muted-foreground">none</li>{:else}{#each list as m}<li>{#if m.name}<span data-user-content><Parts text={m.name} />{' '}</span>{/if}{#if m.email_obf}<button type="button" hidden data-email-obf={m.email_obf} class="focus-ring rounded-md border border-border px-1.5 py-0.5 text-xs hover:border-primary">Show email{#if m.name}<span class="sr-only">{' '}of {maskAttr(m.name)}</span>{/if}</button>{/if}</li>{/each}{/if}</ul></dd>
{/snippet}

{#snippet beforeAfter(from: Part[], to: Part[])}
  <dl class="release-diff-ba">
    <dt>Before</dt><dd data-user-content><Parts parts={from} /></dd>
    <dt>After</dt><dd data-user-content><Parts parts={to} /></dd>
  </dl>
{/snippet}

<section aria-labelledby={id} data-slot="release-diff" data-section="changes" data-diff-state={c.state} class="mb-8">
  <svelte:element this={`h${level}`} {id} class="mb-2 text-lg subheading-weight">{c.prev ? `Changes since ${c.prev.version}` : 'Changes'}</svelte:element>
  {#if !c.prev || !d}
    <p class="text-muted-foreground" data-diff="first">Nothing to compare with: there is no earlier release of {c.crate} in the index.</p>
  {:else}
    <p class="mb-4 text-sm text-muted-foreground" data-diff-against>Compared with <a class="link" href={c.prev.href} data-diff-prev-link>{c.crate} {c.prev.version}</a>, the previous release in version order{#if c.prev.prerelease}<span data-diff-against-prerelease>, a pre-release</span>{/if}{#if c.prev.withdrawn}<span data-diff-against-withdrawn>, withdrawn (available = false)</span>{/if}, as the index stood when this site was built.</p>
    {#if c.state === 'none'}
      <p data-diff="none">No manifest changes besides the version.</p>
    {:else}
      <div class="grid gap-6" data-diff="changes">
        {#if d.license}
          {@const kind = d.license.from === null ? 'added' : d.license.to === null ? 'removed' : 'changed'}
          <div class="release-diff-license" data-diff-license data-change={kind}>
            <p class="release-diff-license-head">{@render mark(kind, kind === 'added' ? 'License added' : kind === 'removed' ? 'License removed' : 'License changed')}</p>
            <p class="release-diff-license-body font-mono">
              {#if d.license.from}<span data-license-from><Parts parts={d.license.from} /></span>{:else}<span class="text-muted-foreground font-sans" data-license-from>no license</span>{/if}
              <span aria-hidden="true">→</span><span class="sr-only">, now</span>
              {#if d.license.to}<span data-license-to><Parts parts={d.license.to} /></span>{:else}<span class="text-muted-foreground font-sans" data-license-to>no license</span>{/if}
            </p>
          </div>
        {/if}

        {#if d.origin}
          <div>
            <svelte:element this={sub} class="release-diff-group-head">Pinned source</svelte:element>
            <ul class="release-diff-list">
              <li class="release-diff-row" data-change="changed" data-diff-changed="origin">
                {@render mark('changed')}
                <div class="min-w-0">
                  {#if d.origin.changed}{@render beforeAfter(d.origin.from, d.origin.to)}{:else}<p class="release-diff-value" data-user-content><Parts parts={d.origin.to} /></p>{/if}
                  {#each d.origin.details as f}
                    <div class="release-diff-detail" data-origin-detail={f.attr}>
                      <code class="font-mono"><Parts parts={f.label} /></code>
                      <dl class="release-diff-ba">
                        <dt>Before</dt><dd data-user-content>{#if f.from}<Parts parts={f.from} />{:else}<span class="release-diff-none">none</span>{/if}</dd>
                        <dt>After</dt><dd data-user-content>{#if f.to}<Parts parts={f.to} />{:else}<span class="release-diff-none">none</span>{/if}</dd>
                      </dl>
                    </div>
                  {/each}
                  {#if d.origin.compare}<p class="mt-1"><a class="link" href={d.origin.compare.href} target="_blank" rel={USER_REL} data-user-link data-diff-compare>Compare the two commits on {d.origin.compare.forge}<span class="sr-only">{' '}({c.crate} {c.prev.version} to {c.version})</span><span class="sr-only" data-new-tab-hint>{NEW_TAB_HINT}</span></a></p>{/if}
                </div>
              </li>
            </ul>
            {#if c.state === 'source'}<p class="mt-3" data-diff="source-only">No other manifest changes besides the version and the pinned source.</p>{/if}
          </div>
        {/if}

        {#if deps > 0}
          <div data-diff-group="dependencies">
            <svelte:element this={sub} class="release-diff-group-head">Dependencies</svelte:element>
            <ul class="release-diff-list">
              {#each d.dependencies.added as x}
                <li class="release-diff-row" data-change="added" data-dep-added>{@render mark('added')}{' '}<span class="min-w-0 font-mono" data-user-content>{@render dep(x.name)}{#if x.constraint.length}{' '}<Parts parts={x.constraint} />{/if}{@render when(x.when)}</span></li>
              {/each}
              {#each d.dependencies.removed as x}
                <li class="release-diff-row" data-change="removed" data-dep-removed>{@render mark('removed')}{' '}<span class="min-w-0 font-mono" data-user-content>{@render dep(x.name)}{#if x.constraint.length}{' '}<Parts parts={x.constraint} />{/if}{@render when(x.when)}</span></li>
              {/each}
              {#each d.dependencies.changed as x}
                <li class="release-diff-row" data-change="changed" data-dep-changed>{@render mark('changed')}{' '}<span class="min-w-0 font-mono" data-user-content>{@render dep(x.name)} <span data-dep-from><Parts parts={x.from} /></span> <span aria-hidden="true">→</span><span class="sr-only">{' '}becomes</span> <span data-dep-to><Parts parts={x.to} /></span>{@render when(x.when)}</span></li>
              {/each}
            </ul>
          </div>
        {/if}

        {#if values > 0}
          <div data-diff-group="values">
            <svelte:element this={sub} class="release-diff-group-head">Changed values</svelte:element>
            <ul class="release-diff-list">
              {#each d.lists as l}
                <li class="release-diff-row" data-change="changed" data-diff-changed={l.attr} data-diff-list>
                  {@render mark('changed')}
                  <div class="min-w-0">
                    <code class="font-mono"><Parts parts={l.label} /></code>
                    {#if l.reordered}<span class="text-muted-foreground" data-diff-reordered>: same items, another order</span>{:else}
                      <ul class="release-diff-items">
                        {#each l.added as it}<li data-change="added" data-item-added>{@render mark('added')} <span class="font-mono" data-user-content><Parts parts={it} /></span></li>{/each}
                        {#each l.removed as it}<li data-change="removed" data-item-removed>{@render mark('removed')} <span class="font-mono" data-user-content><Parts parts={it} /></span></li>{/each}
                      </ul>
                    {/if}
                  </div>
                </li>
              {/each}
              {#each d.changed as v}
                <li class="release-diff-row" data-change="changed" data-diff-changed={v.attr}>
                  {@render mark('changed')}
                  <div class="min-w-0">
                    {#if v.people}
                      <code class="font-mono"><Parts parts={v.label} /></code>
                      <dl class="release-diff-ba release-diff-people">{@render people('Before', v.people.from)}{@render people('After', v.people.to)}</dl>
                    {:else if v.length > LONG}
                      <details><summary class="focus-ring"><code class="font-mono"><Parts parts={v.label} /></code> (long value, expand to compare)</summary>{@render beforeAfter(v.from, v.to)}</details>
                    {:else}
                      <code class="font-mono"><Parts parts={v.label} /></code>
                      {@render beforeAfter(v.from, v.to)}
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          </div>
        {/if}

        {#if keys > 0}
          <div data-diff-group="keys">
            <svelte:element this={sub} class="release-diff-group-head">Manifest keys</svelte:element>
            <ul class="release-diff-list">
              {#each [...d.added.map((k) => ['added', k] as const), ...d.removed.map((k) => ['removed', k] as const)] as [kind, k]}
                <li class="release-diff-row" data-change={kind} data-diff-added={kind === 'added' ? (k.attr ?? '') : undefined} data-diff-removed={kind === 'removed' ? (k.attr ?? '') : undefined}>
                  {@render mark(kind)}
                  <div class="min-w-0">
                    {#if k.length > LONG}
                      <details><summary class="focus-ring"><code class="font-mono"><Parts parts={k.label} /></code> (long value, expand to read)</summary><p class="release-diff-value" data-user-content><Parts parts={k.value} /></p></details>
                    {:else}
                      <code class="font-mono"><Parts parts={k.label} /></code>
                      <p class="release-diff-value" data-user-content><Parts parts={k.value} /></p>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</section>
