<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Input } from '../../lib/components/ui/input/index.ts';
  import {
    createIndex,
    readQueryParam,
    readPageParam,
    effectiveSort,
    parseQuery,
    readSortParam,
    search,
    writeQueryParam,
    type CrateDoc,
    type SortKey,
  } from '../../lib/search/grammar.ts';
  import { PAGE_SIZE, clampPage, pageItems, totalPages } from '../../lib/pagination.ts';

  let {
    indexUrl,
    base = './',
    staticListId = 'crates-static',
  }: { indexUrl: string; base?: string; staticListId?: string } = $props();

  const DROPDOWN_MAX = 8;

  let docs = $state.raw<CrateDoc[]>([]);
  let ms = $state.raw<ReturnType<typeof createIndex> | null>(null);
  let status = $state<'loading' | 'ready' | 'error'>('loading');
  let query = $state('');
  let sort = $state<SortKey>('relevance');
  let open = $state(false);
  let active = $state(-1);
  let page = $state(1);
  let resultsEl = $state<HTMLElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let mounted = false;
  // SSR/no-JS renders only a plain GET form (below); the combobox UI exists only after mount.
  let live = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  // History model (see writeUrl): true while the current history entry was created by typing and may still be replaced.
  let entryOpen = false;

  const uid = Math.random().toString(36).slice(2, 8);
  const listId = `crate-listbox-${uid}`;
  const optId = (i: number) => `crate-opt-${uid}-${i}`;

  // Same function feeds dropdown and page list, so their order is identical.
  const results = $derived(ms ? search(ms, docs, query, sort) : []);
  const dropdown = $derived(results.slice(0, DROPDOWN_MAX));
  const pages = $derived(totalPages(results.length));
  // ?page beyond the last page shows the last page (the URL is only rewritten on the next commit).
  const curPage = $derived(clampPage(page, pages));
  const shown = $derived(results.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE));
  const showPanel = $derived(open && query.trim() !== '' && status === 'ready' && dropdown.length > 0);
  const hasText = $derived(query.trim() !== '');
  // Filter-only/empty queries are always A-Z: show that instead of a misleading 'Relevance'.
  const relevanceAvailable = $derived(parseQuery(query).text !== '');
  const shownSort = $derived(effectiveSort(query, sort));

  const href = (name: string) => `${base}crates/${name}.html`;
  const chip = (prefix: string, v: string) => `?q=${encodeURIComponent(prefix + v)}`;

  /**
   * URL <-> state. History policy:
   *  - keystrokes (250 ms debounce): replaceState while the current entry is one we created by typing; the FIRST
   *    change after a committed state is a pushState, so the committed state stays reachable with Back;
   *  - commits (Enter, leaving the input, sort change, page change): push a new entry, or finalise (replace) the
   *    open typing entry, and close it so the next typing starts a new one;
   *  - popstate (Back/Forward): read query/sort/page from the URL, cancel the pending debounce, write nothing back.
   * Result: type q1, Enter, type q2, Enter -> two entries; Back shows q1, Forward shows q2.
   */
  function writeUrl(commit: boolean) {
    const next = writeQueryParam(location.search, query, sort, page);
    if (next !== location.search) {
      const url = `${location.pathname}${next}${location.hash}`;
      if (entryOpen) history.replaceState(history.state, '', url);
      else history.pushState(history.state, '', url);
      entryOpen = !commit;
    } else if (commit) {
      entryOpen = false;
    }
  }
  function scheduleSync() {
    if (!mounted) return;
    clearTimeout(timer);
    timer = setTimeout(() => writeUrl(false), 250);
  }
  function commit() {
    clearTimeout(timer);
    writeUrl(true);
  }
  function readUrl() {
    query = readQueryParam(location.search);
    sort = readSortParam(location.search) ?? 'relevance';
    page = readPageParam(location.search);
  }
  function onPopState() {
    clearTimeout(timer);
    entryOpen = false;
    readUrl();
    open = false;
    active = -1;
  }
  function setSort(next: SortKey) {
    sort = next;
    page = 1;
    commit();
  }
  async function goPage(n: number) {
    page = clampPage(n, pages);
    commit();
    await tick();
    resultsEl?.focus();
  }
  // Modified clicks (new tab/window) keep the link's real href.
  const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  const pageHref =(n: number) => `${location.pathname}${writeQueryParam(location.search, query, sort, n)}${location.hash}`;

  function onInput() {
    open = true;
    active = -1;
    page = 1;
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
        commit();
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
    readUrl();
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

  const liveText = $derived(
    status !== 'ready'
      ? ''
      : `${results.length} ${results.length === 1 ? 'crate' : 'crates'} found`,
  );
</script>

<svelte:window onkeydown={onGlobalKey} onpopstate={onPopState} />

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
      onblur={commit}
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
        onchange={(e) => setSort(e.currentTarget.value as SortKey)}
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
    <div bind:this={resultsEl} tabindex="-1" class="focus-visible:ring-ring rounded-sm outline-none focus-visible:ring-2" aria-label="Results, page {curPage} of {pages}" role="group">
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
          {#if c.description}<p class="text-foreground text-sm" data-user-content>{c.description}</p>{/if}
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
    </div>
    {#if pages > 1}
      <nav aria-label="Pagination" class="flex flex-wrap items-center gap-2 text-sm" data-testid="pagination">
        {#if curPage > 1}
          <a href={pageHref(curPage - 1)} rel="prev" class="border-border rounded border px-3 py-1.5 underline" onclick={(e) => plain(e) && (e.preventDefault(), goPage(curPage - 1))}>Previous</a>
        {:else}
          <span class="border-border text-muted-foreground rounded border px-3 py-1.5" aria-disabled="true">Previous</span>
        {/if}
        <ol class="flex flex-wrap items-center gap-1">
          {#each pageItems(curPage, pages) as it, i (i)}
            {#if it.kind === 'gap'}
              <li aria-hidden="true" class="text-muted-foreground px-1">…</li>
            {:else}
              <li>
                <a
                  href={pageHref(it.n)}
                  aria-label="Page {it.n}"
                  aria-current={it.n === curPage ? 'page' : undefined}
                  class="rounded border px-3 py-1.5 underline {it.n === curPage ? 'border-primary font-bold' : 'border-border'}"
                  onclick={(e) => plain(e) && (e.preventDefault(), goPage(it.n))}>{it.n}</a
                >
              </li>
            {/if}
          {/each}
        </ol>
        {#if curPage < pages}
          <a href={pageHref(curPage + 1)} rel="next" class="border-border rounded border px-3 py-1.5 underline" onclick={(e) => plain(e) && (e.preventDefault(), goPage(curPage + 1))}>Next</a>
        {:else}
          <span class="border-border text-muted-foreground rounded border px-3 py-1.5" aria-disabled="true">Next</span>
        {/if}
      </nav>
    {/if}
  {/if}
</div>
{/if}
