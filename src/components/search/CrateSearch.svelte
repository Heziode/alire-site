<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Input } from '../../lib/components/ui/input/index.ts';
  import {
    allDocs,
    parseQueryFull,
    loadIndex,
    withoutSortQualifier,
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
  import { computeFacets, facetLabel, facetTerm, hasTerm, toggleTerm, type FacetGroup } from '../../lib/search/facets.ts';
  import { PAGE_SIZE, clampPage, pageItems, totalPages } from '../../lib/pagination.ts';

  let {
    indexUrl,
    base = './',
    staticListId = 'crates-static',
    facets = false,
    action = `${base}crates.html`,
    compact = false,
    header = false,
    initialQuery = '',
    autofocus = false,
    initialSelection = undefined,
    listAll = false,
  }: {
    indexUrl: string;
    base?: string;
    staticListId?: string;
    facets?: boolean;
    action?: string;
    compact?: boolean;
    header?: boolean;
    initialQuery?: string;
    autofocus?: boolean;
    initialSelection?: [number, number];
    listAll?: boolean;
  } = $props();
  // listAll = the crate list page (/crates.html): every match on ONE page (no pagination) and no suggestion dropdown, since the
  // results are already listed right below the box. The box is then a plain search field (role searchbox), not a combobox.
  // compact = the home page variant: only the autocomplete box. No result list, sort, facets or ?q= history; Enter without
  // a selected suggestion opens `action` (the search page) with the query, exactly like the no-JS form does.
  // header = the site-header box, mounted client-side on first interaction by src/lib/header-search.ts (never server-rendered, so
  // `live` starts true): same behaviour as compact, smaller chrome. `initialQuery` is the text typed in the plain form before the
  // upgrade and `autofocus` says the plain input had focus: the new input takes both over. The shortcut is NOT handled here for the
  // header box: public/assets/site.js owns "/" and Cmd/Ctrl+/ on every page without a page-level island (see onGlobalKey).
  const lite = $derived(compact || header);

  const DROPDOWN_MAX = 8;

  let docs = $state.raw<CrateDoc[]>([]);
  let ms = $state.raw<ReturnType<typeof loadIndex> | null>(null);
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
  let live = $state(header);
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The suggestions follow this query, updated by the 250 ms debounce (or at once by a commit / Arrow / Enter), so the
  // list does not re-rank on every keystroke. Result list, facets and counts follow `query` directly.
  let dropQuery = $state('');
  // Shortcut hint text: decided after mount (SSR cannot know the platform).
  let mod = $state('Ctrl+/');
  // History model (see writeUrl): true while the current history entry was created by typing and may still be replaced.
  let entryOpen = false;

  const uid = Math.random().toString(36).slice(2, 8);
  const listId = `crate-listbox-${uid}`;
  const optId = (i: number) => `crate-opt-${uid}-${i}`;

  // Same function feeds dropdown and page list, so their order is identical.
  const results = $derived(ms && !lite ? search(ms, docs, query, sort) : []);
  const dropdown = $derived(ms && !listAll && dropQuery.trim() !== '' ? search(ms, docs, dropQuery, lite ? 'relevance' : sort).slice(0, DROPDOWN_MAX) : []);
  const pages = $derived(listAll ? 1 : totalPages(results.length));
  // ?page beyond the last page shows the last page (the URL is only rewritten on the next commit).
  const curPage = $derived(clampPage(page, pages));
  const shown = $derived(listAll ? results : results.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE));
  // Options are shown (and so selectable by click, hover or Enter) only while they were computed from the text now in the input.
  const showPanel = $derived(open && query.trim() !== '' && query === dropQuery && status === 'ready' && dropdown.length > 0);
  const hasText = $derived(query.trim() !== '');
  // Filter-only/empty queries are always A-Z: show that instead of a misleading 'Relevance'.
  const relevanceAvailable = $derived(parseQuery(query).text !== '');
  const shownSort = $derived(effectiveSort(query, sort));

  // Facet counts over the whole current result set (not just the visible page); a click edits the query string.
  const GROUPS: { key: FacetGroup; label: string }[] = [
    { key: 'tags', label: 'Tags' },
    { key: 'is', label: 'Type' },
    { key: 'target', label: 'Target' },
    { key: 'os', label: 'OS (declared)' },
    { key: 'state', label: 'State' },
  ];
  const FACET_LIMIT = 12;
  let expanded = $state<Record<string, boolean>>({});
  const rawFacets = $derived(facets && status === 'ready' ? computeFacets(results) : null);
  // Values already in the query always render (pressed, count 0 when no result has them), so an empty result set
  // never takes the controls away: the user can always un-press.
  const facetData = $derived.by(() => {
    if (!rawFacets) return null;
    const p = parseQueryFull(query);
    const chosen: Record<FacetGroup, string[]> = { tags: p.tags, is: p.is, target: p.targets, state: p.states, os: p.os };
    const out = {} as typeof rawFacets;
    for (const g of GROUPS) {
      const list = [...rawFacets[g.key]];
      for (const v of new Set(chosen[g.key])) {
        if (hasTerm(query, facetTerm(g.key, v)) && !list.some((f) => f.value === v)) list.push({ value: v, count: 0 });
      }
      out[g.key] = list;
    }
    return out;
  });
  // The first FACET_LIMIT values plus every value already in the query; the rest is behind "Show all".
  const showFacets = $derived(!!facetData && GROUPS.some((g) => facetData[g.key].length > 0));
  const shownFacets = (g: FacetGroup) => {
    const all = facetData ? facetData[g] : [];
    if (expanded[g] || all.length <= FACET_LIMIT) return all;
    return all.filter((f, i) => i < FACET_LIMIT || hasTerm(query, facetTerm(g, f.value)));
  };
  function toggleFacet(g: FacetGroup, value: string) {
    query = toggleTerm(query, facetTerm(g, value));
    page = 1;
    commit();
  }

  const href = (name: string) => `${base}crates/${name}.html`;
  const pill = (prefix: string, v: string) => `?q=${encodeURIComponent(prefix + v)}`;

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
    if (lite) return;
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
  // 250 ms after the last keystroke: refresh the suggestions and (search pages) the URL.
  function scheduleSync() {
    if (!mounted) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      dropQuery = query;
      writeUrl(false);
    }, 250);
  }
  function commit() {
    clearTimeout(timer);
    dropQuery = query;
    writeUrl(true);
  }
  // Home variant: hand the query to the search page (?q=, read there with the full grammar).
  function openSearch() {
    const q = query.trim();
    if (q) location.assign(`${action}${writeQueryParam('', q)}`);
  }
  function readUrl() {
    if (lite) return;
    query = readQueryParam(location.search);
    sort = readSortParam(location.search) ?? 'relevance';
    page = listAll ? 1 : readPageParam(location.search); // an old ?page=N link shows the one full list; the next write drops it
  }
  function onPopState() {
    clearTimeout(timer);
    entryOpen = false;
    readUrl();
    dropQuery = query;
    open = false;
    active = -1;
  }
  function setSort(next: SortKey) {
    query = withoutSortQualifier(query); // a sort: term in the query would override the select
    sort = next;
    page = 1;
    commit();
  }
  async function goPage(n: number) {
    page = clampPage(n, pages);
    commit();
    await tick();
    // The pager sits below the list: bring the top of the new page into view (instant, never smooth: no motion to opt out of;
    // html scroll-padding-top keeps it clear of the sticky header), then move focus there without a second scroll.
    resultsEl?.focus({ preventScroll: true });
    resultsEl?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  // Modified clicks (new tab/window) keep the link's real href.
  const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  const pageHref =(n: number) => `${location.pathname}${writeQueryParam(location.search, query, sort, n)}${location.hash}`;

  function clearQuery() {
    query = '';
    page = 1;
    open = false;
    active = -1;
    commit();
    inputEl?.focus();
  }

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
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      dropQuery = query; // arrows act on what the input says now, not on a list one debounce behind
      const n = dropdown.length;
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
        if (lite) openSearch();
      }
    } else if (e.key === 'Escape') {
      open = false;
      active = -1;
    }
  }

  function onGlobalKey(e: KeyboardEvent) {
    if (header) return; // site.js owns the shortcut for the header box
    const isSlash = e.key === '/';
    if (!isSlash) return;
    const t = e.target as HTMLElement | null;
    const editable = !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
    // Cmd+/ (Mac) and Ctrl+/ work from anywhere, even inside another field; a bare "/" never hijacks typing.
    const chord = (e.metaKey || e.ctrlKey) && !e.altKey;
    if (!chord && (editable || e.altKey)) return;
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
    if (header && initialQuery) query = initialQuery;
    dropQuery = query;
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) mod = '⌘/';
    mounted = true;
    live = true;
    if (header && autofocus) {
      open = true;
      await tick();
      inputEl?.focus();
      const [s, e] = initialSelection ?? [query.length, query.length];
      inputEl?.setSelectionRange(Math.min(s, query.length), Math.min(e, query.length));
    }
    try {
      const res = await fetch(indexUrl);
      if (!res.ok) throw new Error(String(res.status));
      const index = loadIndex(await res.text()); // prebuilt at build time: no indexing in the browser
      docs = allDocs(index);
      ms = index;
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
      : lite
        ? showPanel
          ? `${dropdown.length} ${dropdown.length === 1 ? 'suggestion' : 'suggestions'}`
          : ''
        : `${results.length} ${results.length === 1 ? 'crate' : 'crates'} found`,
  );
</script>

<svelte:window onkeydown={onGlobalKey} onpopstate={onPopState} />

{#if !live && compact}
  <form role="search" method="get" {action} class="mx-auto mt-8 flex max-w-xl gap-2">
    <label for="hero-search" class="sr-only">Search crates</label>
    <input id="hero-search" name="q" type="search" placeholder="Search crates, #tag, @maintainer"
           class="border-border bg-card placeholder:text-muted-foreground min-w-0 flex-1 rounded-md border px-4 py-2.5 text-base" />
    <button type="submit" class="bg-foreground text-background dark:bg-primary dark:text-primary-foreground rounded-md px-4 py-2.5 font-semibold hover:opacity-90">Search</button>
  </form>
{:else if !live}
  <form method="get" {action} class="flex gap-2">
    <Input type="search" name="q" aria-label="Search crates" placeholder="Search crates, #tag, @maintainer" />
    <button type="submit" class="border-border bg-card text-foreground focus-visible:ring-ring h-9 rounded-md border px-4 outline-none focus-visible:ring-2">Search</button>
  </form>
{:else}
<div class={compact ? 'mx-auto mt-8 max-w-xl text-left' : header ? '' : 'space-y-4'} role={lite ? 'search' : undefined} onfocusout={onFocusOut}>
  <div class={compact ? 'flex gap-2' : ''}>
  <!-- Header box below sm: not positioned, so the listbox is placed against the (sticky, full-width) site header and spans the viewport. -->
  <div class="relative min-w-0 flex-1 {header ? 'max-sm:static' : ''}">
    <div
      class="border-border focus-within:ring-ring flex items-center rounded-md border shadow-xs focus-within:ring-2 {compact
        ? 'bg-card'
        : header
          ? 'bg-background h-9 w-full sm:w-64'
          : 'bg-background h-10'}"
    >
    <Input
      bind:ref={inputEl}
      bind:value={query}
      type="text"
      role={listAll ? 'searchbox' : 'combobox'}
      aria-label={header ? 'Search crates (header)' : 'Search crates'}
      data-site-search={header ? '' : undefined}
      aria-expanded={listAll ? undefined : showPanel}
      aria-controls={listAll ? undefined : listId}
      aria-autocomplete={listAll ? undefined : 'list'}
      aria-activedescendant={!listAll && showPanel && active >= 0 ? optId(active) : undefined}
      autocomplete="off"
      spellcheck="false"
      placeholder="Search crates, #tag, @maintainer"
      class="h-full flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0 {compact ? 'h-auto px-4 py-2.5 text-base md:text-base' : header ? 'px-3 py-1.5 text-sm md:text-sm' : ''}"
      oninput={onInput}
      onkeydown={onKeydown}
      onfocus={() => (open = true)}
      onblur={commit}
    />
    <!-- Shown only while this is the last child (no clear button): the hint gives way to the x as soon as there is text. -->
    {#if !header}
    <span class="text-muted-foreground mr-3 hidden text-xs md:last:inline-flex" data-testid="shortcut-hint"><kbd class="font-mono">{mod}</kbd></span>
    {/if}
    {#if query !== ''}
      <button
        type="button"
        aria-label="Clear search"
        class="text-muted-foreground hover:text-foreground focus-visible:ring-ring mr-2 inline-flex size-7 shrink-0 items-center justify-center rounded-sm outline-none focus-visible:ring-2"
        onmousedown={(e) => e.preventDefault()}
        onclick={clearQuery}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" class="size-4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
      </button>
    {/if}
    </div>
    {#if !listAll}
    <ul
      id={listId}
      role="listbox"
      aria-label="Crate suggestions"
      tabindex="-1"
      hidden={!showPanel}
      class="bg-card border-border absolute left-0 z-20 mt-1 {header ? 'w-full max-sm:inset-x-2 max-sm:w-auto sm:w-[22rem]' : 'right-0'} max-h-80 overflow-auto rounded-md border shadow-md"
    >
      {#each dropdown as c, i (c.name)}
        <li
          id={optId(i)}
          role="option"
          aria-selected={i === active}
          class="text-sm {i === active
            ? 'bg-code text-foreground shadow-[inset_4px_0_0_var(--primary)]'
            : ''}"
          onmousedown={(e) => e.preventDefault()}
          onmousemove={() => (active = i)}
        >
          <!-- A real link (UX audit S5): middle/Cmd-click opens a tab and the URL previews; focus stays on the combobox (tabindex -1). -->
          <a href={href(c.name)} tabindex="-1" class="block px-3 py-2 no-underline">
          <div class="flex items-baseline justify-between gap-3">
            <span class="font-medium">{c.name}</span>
            <span class="font-mono text-xs opacity-80">{c.version}</span>
          </div>
          {#if c.description}<p class="truncate text-xs opacity-80" data-user-content>{c.description}</p>{/if}
          {#if c.tags.length}
            <p class="mt-0.5 truncate font-mono text-xs opacity-80">{#each c.tags.slice(0, 4) as t, ti (t)}{ti > 0 ? ' ' : ''}#{t}{/each}</p>
          {/if}
          </a>
        </li>
      {/each}
    </ul>
    {/if}
  </div>
  {#if compact}
    <button
      type="button"
      class="bg-foreground text-background dark:bg-primary dark:text-primary-foreground focus-visible:ring-ring rounded-md px-4 py-2.5 font-semibold outline-none hover:opacity-90 focus-visible:ring-2"
      onclick={() => (commit(), openSearch())}>Search</button
    >
  {/if}
  </div>

  <div class="sr-only" role="status" aria-live="polite">{liveText}</div>

  {#if !lite}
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
        <option value="updated">Recently released</option>
      </select>
    </label>
  </div>

  <div class={showFacets ? 'grid gap-8 md:grid-cols-[16rem_minmax(0,1fr)]' : ''}>
  {#if facetData && showFacets}
    <section aria-labelledby="facets-h" class="space-y-4" data-testid="facets">
      <h2 id="facets-h" class="text-lg font-semibold">Filters</h2>
      {#each GROUPS as g (g.key)}
        {#if facetData[g.key].length > 0}
          <div>
            <h3 class="text-muted-foreground mb-1 text-sm font-medium">{g.label}</h3>
            <ul class="flex flex-wrap gap-1.5">
              {#each shownFacets(g.key) as f (f.value)}
                {@const on = hasTerm(query, facetTerm(g.key, f.value))}
                <li>
                  <button
                    type="button"
                    aria-pressed={on}
                    onclick={() => toggleFacet(g.key, f.value)}
                    class="focus-visible:ring-ring min-h-6 rounded-full border px-2.5 py-0.5 text-xs outline-none focus-visible:ring-2 {on
                      ? 'border-primary bg-code text-foreground font-semibold'
                      : 'border-border text-muted-foreground hover:text-foreground'}"
                    >{facetLabel(g.key, f.value)} <span class="font-mono">{f.count}<span class="sr-only">{' '}crates</span></span></button
                  >
                </li>
              {/each}
            </ul>
            {#if facetData[g.key].length > FACET_LIMIT}
              <button
                type="button"
                aria-expanded={!!expanded[g.key]}
                onclick={() => (expanded[g.key] = !expanded[g.key])}
                class="focus-visible:ring-ring text-muted-foreground mt-1 rounded-sm text-xs underline outline-none focus-visible:ring-2"
                >{expanded[g.key] ? `Show fewer ${g.label.toLowerCase()}` : `Show all ${facetData[g.key].length} ${g.label.toLowerCase()}`}</button
              >
            {/if}
          </div>
        {/if}
      {/each}
    </section>
  {/if}
  <div class="min-w-0 space-y-4">

  {#if status === 'loading'}
    <p class="text-muted-foreground" aria-busy="true">Loading crates…</p>
  {:else if status === 'error'}
    <p class="text-foreground" role="alert">Search is unavailable right now. The full crate list is shown below.</p>
  {:else if results.length === 0}
    <div class="bg-card border-border rounded-md border p-6">
      <p class="text-foreground">No crates found matching “{query}”</p>
    </div>
  {:else}
    <div bind:this={resultsEl} tabindex="-1" class="focus-visible:ring-ring rounded-sm outline-none focus-visible:ring-2" aria-label={listAll ? 'Results' : `Results, page ${curPage} of ${pages}`} role="group">
    <ul class="divide-border divide-y" data-testid="results">
      {#each shown as c (c.name)}
        <li class="space-y-1 py-3">
          <div class="flex flex-wrap items-baseline gap-x-3">
            <a
              href={href(c.name)}
              class="text-foreground dark:text-primary focus-visible:ring-ring min-w-0 rounded-sm text-lg font-semibold underline outline-none [overflow-wrap:anywhere] focus-visible:ring-2"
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
                  class="pill pill-link bg-code text-muted-foreground focus-visible:ring-ring outline-none focus-visible:ring-2"
                  >#{t}</a
                >
              {/each}
              {#each c.logins as l (l)}
                <a
                  href={chip('@', l)}
                  class="pill pill-link bg-code text-muted-foreground focus-visible:ring-ring outline-none focus-visible:ring-2"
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
  </div>
  {/if}
</div>
{/if}
