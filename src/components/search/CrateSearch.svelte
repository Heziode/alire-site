<script lang="ts">
  import { onMount } from 'svelte';
  import { Input } from '../../lib/components/ui/input/index.ts';
  import {
    createIndex,
    readQueryParam,
    effectiveSort,
    parseQuery,
    readSortParam,
    search,
    writeQueryParam,
    type CrateDoc,
    type SortKey,
  } from '../../lib/search/grammar.ts';

  let {
    indexUrl,
    base = './',
    staticListId = 'crates-static',
  }: { indexUrl: string; base?: string; staticListId?: string } = $props();

  const DROPDOWN_MAX = 8;
  const PAGE_STEP = 100;

  let docs = $state.raw<CrateDoc[]>([]);
  let ms = $state.raw<ReturnType<typeof createIndex> | null>(null);
  let status = $state<'loading' | 'ready' | 'error'>('loading');
  let query = $state('');
  let sort = $state<SortKey>('relevance');
  let open = $state(false);
  let active = $state(-1);
  let limit = $state(PAGE_STEP);
  let inputEl = $state<HTMLInputElement | null>(null);
  let mounted = false;
  // SSR/no-JS renders only a plain GET form (below); the combobox UI exists only after mount.
  let live = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const uid = Math.random().toString(36).slice(2, 8);
  const listId = `crate-listbox-${uid}`;
  const optId = (i: number) => `crate-opt-${uid}-${i}`;

  // Same function feeds dropdown and page list, so their order is identical.
  const results = $derived(ms ? search(ms, docs, query, sort) : []);
  const dropdown = $derived(results.slice(0, DROPDOWN_MAX));
  const shown = $derived(results.slice(0, limit));
  const showPanel = $derived(open && query.trim() !== '' && status === 'ready' && dropdown.length > 0);
  const hasText = $derived(query.trim() !== '');
  // Filter-only/empty queries are always A-Z: show that instead of a misleading 'Relevance'.
  const relevanceAvailable = $derived(parseQuery(query).text !== '');
  const shownSort = $derived(effectiveSort(query, sort));

  const href = (name: string) => `${base}crates/${name}.html`;
  const chip = (prefix: string, v: string) => `?q=${encodeURIComponent(prefix + v)}`;

  function syncUrl() {
    const next = writeQueryParam(location.search, query, sort);
    if (next !== location.search) history.replaceState(history.state, '', `${location.pathname}${next}${location.hash}`);
  }
  function scheduleSync() {
    if (!mounted) return;
    clearTimeout(timer);
    timer = setTimeout(syncUrl, 250);
  }

  function onInput() {
    open = true;
    active = -1;
    limit = PAGE_STEP;
    scheduleSync();
  }

  function scrollActive() {
    if (active >= 0) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' });
  }

  function onKeydown(e: KeyboardEvent) {
    const n = dropdown.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (hasText && status === 'ready' && n > 0) {
        e.preventDefault();
        open = true;
        const step = e.key === 'ArrowDown' ? 1 : -1;
        active = active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n;
        queueMicrotask(scrollActive);
      }
    } else if (e.key === 'Enter') {
      if (showPanel && active >= 0 && dropdown[active]) {
        e.preventDefault();
        location.assign(href(dropdown[active].name));
      } else {
        e.preventDefault();
        clearTimeout(timer);
        syncUrl();
        open = false;
        active = -1;
      }
    } else if (e.key === 'Escape') {
      open = false;
      active = -1;
    }
  }

  function onGlobalKey(e: KeyboardEvent) {
    const isSlash = e.key === '/';
    if (!isSlash) return;
    const t = e.target as HTMLElement | null;
    const editable = !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
    if (editable || e.altKey) return; // never hijack typing
    e.preventDefault();
    inputEl?.focus();
    inputEl?.select();
  }

  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (!next || !(e.currentTarget as HTMLElement).contains(next)) {
      open = false;
      active = -1;
    }
  }

  onMount(async () => {
    query = readQueryParam(location.search);
    sort = readSortParam(location.search) ?? 'relevance';
    mounted = true;
    live = true;
    try {
      const res = await fetch(indexUrl);
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      const list: CrateDoc[] = Array.isArray(json) ? json : json.docs;
      docs = list;
      ms = createIndex(list);
      status = 'ready';
      const el = document.getElementById(staticListId);
      if (el) el.hidden = true; // JS took over: hide the no-JS fallback list
    } catch {
      status = 'error';
    }
  });

  $effect(() => {
    sort; // track
    scheduleSync();
  });

  const liveText = $derived(
    status !== 'ready'
      ? ''
      : `${results.length} ${results.length === 1 ? 'crate' : 'crates'} found`,
  );
</script>

<svelte:window onkeydown={onGlobalKey} />

{#if !live}
  <form method="get" action="{base}crates.html" class="flex gap-2">
    <Input type="search" name="q" aria-label="Search crates" placeholder="Search crates, #tag, @maintainer" />
    <button type="submit" class="border-border bg-card text-foreground focus-visible:ring-ring h-9 rounded-md border px-4 outline-none focus-visible:ring-2">Search</button>
  </form>
{:else}
<div class="space-y-4" onfocusout={onFocusOut}>
  <div class="relative">
    <Input
      bind:ref={inputEl}
      bind:value={query}
      type="text"
      role="combobox"
      aria-label="Search crates"
      aria-expanded={showPanel}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={showPanel && active >= 0 ? optId(active) : undefined}
      autocomplete="off"
      spellcheck="false"
      placeholder="Search crates, #tag, @maintainer  (press / to focus)"
      oninput={onInput}
      onkeydown={onKeydown}
      onfocus={() => (open = true)}
    />
    <ul
      id={listId}
      role="listbox"
      aria-label="Crate suggestions"
      hidden={!showPanel}
      class="bg-card border-border absolute left-0 right-0 z-20 mt-1 max-h-80 overflow-auto rounded-md border shadow-md"
    >
      {#each dropdown as c, i (c.name)}
        <li
          id={optId(i)}
          role="option"
          aria-selected={i === active}
          class="flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 text-sm {i === active
            ? 'bg-code text-foreground shadow-[inset_4px_0_0_var(--primary)]'
            : ''}"
          onmousedown={(e) => e.preventDefault()}
          onclick={() => location.assign(href(c.name))}
          onmousemove={() => (active = i)}
        >
          <span class="font-medium">{c.name}</span>
          <span class="font-mono text-xs opacity-80">{c.version}</span>
        </li>
      {/each}
    </ul>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-3">
    <p class="text-muted-foreground text-sm" data-testid="result-count">
      {#if status === 'ready'}{results.length} {results.length === 1 ? 'crate' : 'crates'}{/if}
    </p>
    <label class="text-muted-foreground flex items-center gap-2 text-sm">
      Sort
      <select
        value={shownSort}
        onchange={(e) => (sort = e.currentTarget.value as SortKey)}
        class="border-border bg-background text-foreground focus-visible:ring-ring h-9 rounded-md border px-2 outline-none focus-visible:ring-2"
      >
        <option value="relevance" disabled={!relevanceAvailable}>Relevance</option>
        <option value="name-asc">Name A–Z</option>
        <option value="name-desc">Name Z–A</option>
      </select>
    </label>
  </div>

  <div class="sr-only" role="status" aria-live="polite">{liveText}</div>

  {#if status === 'loading'}
    <p class="text-muted-foreground" aria-busy="true">Loading crates…</p>
  {:else if status === 'error'}
    <p class="text-foreground" role="alert">Search is unavailable right now. The full crate list is shown below.</p>
  {:else if results.length === 0}
    <div class="bg-card border-border rounded-md border p-6">
      <p class="text-foreground">No crates found matching “{query}”</p>
    </div>
  {:else}
    <ul class="divide-border divide-y" data-testid="results">
      {#each shown as c (c.name)}
        <li class="space-y-1 py-3">
          <div class="flex items-baseline gap-3">
            <a
              href={href(c.name)}
              class="text-foreground dark:text-primary focus-visible:ring-ring rounded-sm text-lg font-semibold underline outline-none focus-visible:ring-2"
              >{c.name}</a
            >
            <span class="text-muted-foreground font-mono text-sm">{c.version}</span>
          </div>
          {#if c.description}<p class="text-foreground text-sm">{c.description}</p>{/if}
          {#if c.tags.length || c.logins.length}
            <div class="flex flex-wrap gap-2 pt-1">
              {#each c.tags as t (t)}
                <a
                  href={chip('#', t)}
                  class="border-border text-muted-foreground focus-visible:ring-ring rounded-full border px-2 py-0.5 text-xs outline-none hover:underline focus-visible:ring-2"
                  >#{t}</a
                >
              {/each}
              {#each c.logins as l (l)}
                <a
                  href={chip('@', l)}
                  class="border-border text-muted-foreground focus-visible:ring-ring rounded-full border px-2 py-0.5 text-xs outline-none hover:underline focus-visible:ring-2"
                  >@{l}</a
                >
              {/each}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if results.length > limit}
      <button
        type="button"
        class="border-border bg-card text-foreground focus-visible:ring-ring h-10 rounded-md border px-4 outline-none focus-visible:ring-2"
        onclick={() => (limit += PAGE_STEP)}>Show more ({results.length - limit} remaining)</button
      >
    {/if}
  {/if}
</div>
{/if}
