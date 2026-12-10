<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Input } from '../../lib/components/ui/input/index.ts';
  import {
    allDocs,
    parseQueryFull,
    loadIndex,
    withoutSortQualifier,
    readQueryParam,
    effectiveSort,
    parseQuery,
    readSortParam,
    search,
    writeQueryParam,
    type CrateDoc,
    type SortKey,
  } from '../../lib/search/grammar.ts';
  import { computeFacets, facetLabel, facetTerm, hasTerm, toggleTerm, type FacetGroup } from '../../lib/search/facets.ts';

  let {
    indexUrl,
    base = './',
    staticListId = 'crates-static',
    facets = true,
    action = `${base}crates.html`,
    compact = false,
    header = false,
    initialQuery = '',
    autofocus = false,
    initialSelection = undefined,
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
  } = $props();
  // The page variant (neither compact nor header) is THE crates page (/crates.html, which replaced the search page): the box is a plain
  // search field (role searchbox, no suggestion dropdown, the results are listed right below it), every match is on ONE page (no
  // pagination), with the facets and the sort. Performance of the unpaginated list: the build ships it as static HTML (no-JS fallback), the
  // island removes that copy once the index is loaded and renders each result with content-visibility: auto, so the browser skips
  // layout and paint of everything off screen (docs/crates-page/README.md has the measured numbers).
  // compact = the home page variant: only the autocomplete box. No result list, sort, facets or ?q= history; Enter without
  // a selected suggestion opens `action` (the crates page) with the query, exactly like the no-JS form does.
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
  const dropdown = $derived(ms && lite && dropQuery.trim() !== '' ? search(ms, docs, dropQuery, lite ? 'relevance' : sort).slice(0, DROPDOWN_MAX) : []);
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
    commit();
  }
  // Filters panel: open from md up, a closed disclosure below it so the results start on the first screen (UX audit S2).
  let filtersOpen = $state(true);
  const activeFilters = $derived.by(() => {
    const p = parseQueryFull(query);
    return p.tags.length + p.is.length + p.targets.length + p.states.length + p.os.length;
  });
  // The terms of the query that narrow the result and can be dropped one by one from the empty state (#tag, @login, is:, os: ...).
  const removable = $derived(query.trim().split(/\s+/).filter((t) => t !== '' && /^(-?#|@|[a-z]+:)/.test(t)));
  function dropTerm(term: string) {
    query = query.trim().split(/\s+/).filter((t) => t !== term).join(' ');
    commit();
  }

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
    if (lite) return;
    const next = writeQueryParam(location.search, query, sort, 1); // 1: an old ?page=N link is dropped by the next write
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
  // Home variant: hand the query to the crates page (?q=, read there with the full grammar).
  function openSearch() {
    const q = query.trim();
    if (q) location.assign(`${action}${writeQueryParam('', q)}`);
  }
  function readUrl() {
    if (lite) return;
    query = readQueryParam(location.search);
    sort = readSortParam(location.search) ?? 'relevance';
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
    commit();
  }

  function clearQuery() {
    query = '';
    open = false;
    active = -1;
    commit();
    inputEl?.focus();
  }

  function onInput() {
    open = true;
    active = -1;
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

  // JS took over: drop the no-JS fallback list (halves the DOM of the unpaginated page) WITHOUT losing the reader's place. The link the
  // reader is on (focused, else the first one in view) is found again in the island list: focus moves to its twin (or to the results region
  // when the query filtered it out) and the page is scrolled so the twin sits where the old link was.
  async function swapOutStaticList() {
    const el = document.getElementById(staticListId);
    if (!el) return;
    const focused = el.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    const anchor = focused?.closest('a') ?? [...el.querySelectorAll('a')].find((a) => a.getBoundingClientRect().bottom > 0) ?? null;
    const href = anchor?.getAttribute('href') ?? null;
    const top = anchor?.getBoundingClientRect().top ?? 0;
    await tick(); // the island rows exist before the old ones go
    el.remove();
    const twin = href ? [...document.querySelectorAll<HTMLAnchorElement>('[data-testid="results"] a')].find((a) => a.getAttribute('href') === href) : undefined;
    if (focused) (twin ?? document.querySelector<HTMLElement>('[data-testid="results-region"]'))?.focus({ preventScroll: true });
    if (twin) {
      // rows are content-visibility:auto: their real height replaces the estimate as they get near the viewport, so re-anchor for a few frames
      const anchorTwin = () => window.scrollBy(0, twin.getBoundingClientRect().top - top);
      let stop = false; // the reader takes over as soon as they scroll, click or press a key
      for (const ev of ['wheel', 'touchstart', 'mousedown', 'keydown']) window.addEventListener(ev, () => { stop = true; }, { once: true, passive: true });
      const t0 = performance.now();
      const follow = () => { if (stop || performance.now() - t0 > 800) return; anchorTwin(); requestAnimationFrame(follow); };
      follow();
    }
  }

  onMount(async () => {
    readUrl();
    if (header && initialQuery) query = initialQuery;
    dropQuery = query;
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) mod = '⌘/';
    mounted = true;
    live = true;
    filtersOpen = window.matchMedia('(min-width: 48rem)').matches;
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
      await swapOutStaticList();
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
      role={lite ? 'combobox' : 'searchbox'}
      aria-label={header ? 'Search crates (header)' : 'Search crates'}
      data-site-search={header ? '' : undefined}
      aria-expanded={lite ? showPanel : undefined}
      aria-controls={lite ? listId : undefined}
      aria-autocomplete={lite ? 'list' : undefined}
      aria-activedescendant={lite && showPanel && active >= 0 ? optId(active) : undefined}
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
    {#if lite}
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
          class="px-3 py-2 text-sm {i === active
            ? 'bg-code text-foreground shadow-[inset_4px_0_0_var(--primary)]'
            : ''}"
          onmousedown={(e) => e.preventDefault()}
          onclick={() => location.assign(href(c.name))}
          onmousemove={() => (active = i)}
        >
          <div class="flex items-baseline justify-between gap-3">
            <span class="font-medium">{c.name}</span>
            <span class="font-mono text-xs opacity-80">{c.version}</span>
          </div>
          {#if c.description}<p class="truncate text-xs opacity-80" data-user-content>{c.description}</p>{/if}
          {#if c.tags.length}
            <p class="mt-0.5 truncate font-mono text-xs opacity-80">{#each c.tags.slice(0, 4) as t, ti (t)}{ti > 0 ? ' ' : ''}#{t}{/each}</p>
          {/if}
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
    {#if results.length > 0}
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
    {/if}
  </div>

  <div class={showFacets ? 'grid gap-8 md:grid-cols-[16rem_minmax(0,1fr)]' : ''}>
  {#if facetData && showFacets}
    <section aria-labelledby="facets-h">
    <details bind:open={filtersOpen} class="space-y-4 max-md:border-border max-md:rounded-md max-md:border max-md:px-3 max-md:py-2" data-testid="facets">
      <summary class="text-lg font-semibold md:pointer-events-none md:list-none md:[&::-webkit-details-marker]:hidden"><h2 id="facets-h" class="inline">Filters{#if activeFilters > 0}<span class="text-muted-foreground ml-1.5 text-sm font-normal">({activeFilters} active)</span>{/if}</h2></summary>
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
    </details>
    </section>
  {/if}
  <div class="min-w-0 space-y-4">

  {#if status === 'loading'}
    <p class="text-muted-foreground" aria-busy="true">Loading crates…</p>
  {:else if status === 'error'}
    <p class="text-foreground" role="alert">Search is unavailable right now. The full crate list is shown below.</p>
  {:else if results.length === 0}
    <div class="bg-card border-border space-y-3 rounded-md border p-6" data-testid="no-results">
      <p class="text-foreground">No crates found matching “{query}”.</p>
      <p class="text-muted-foreground text-sm">Check the spelling{removable.length > 0 ? ', or remove a term' : ''}. Free text matches a crate's name and description.</p>
      {#if removable.length > 0}
        <ul class="flex flex-wrap gap-2" aria-label="Terms of the search">
          {#each removable as t, ti (`${ti}:${t}`)}
            <li><button type="button" onclick={() => dropTerm(t)} class="pill border-border bg-code text-foreground focus-visible:ring-ring gap-1 border outline-none focus-visible:ring-2">{t} <span aria-hidden="true">×</span><span class="sr-only"> (remove this term)</span></button></li>
          {/each}
        </ul>
      {/if}
      <p class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <button type="button" onclick={clearQuery} class="border-border bg-background text-foreground focus-visible:ring-ring min-h-8 rounded-md border px-3 outline-none focus-visible:ring-2">Clear search</button>
        <a class="link" href={`${base}tags.html`}>Browse the tags</a>
      </p>
    </div>
  {:else}
    <div aria-label="Results" role="group" tabindex="-1" data-testid="results-region" class="outline-none">
    <ul class="divide-border divide-y" data-testid="results">
      {#each results as c (c.name)}
        <li class="space-y-1 py-3 [contain-intrinsic-size:auto_6.5rem] [content-visibility:auto]">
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
                  class="pill pill-link bg-code text-foreground focus-visible:ring-ring outline-none focus-visible:ring-2"
                  >#{t}</a
                >
              {/each}
              {#each c.logins as l (l)}
                <a
                  href={chip('@', l)}
                  class="pill pill-link bg-code text-foreground focus-visible:ring-ring outline-none focus-visible:ring-2"
                  >@{l}</a
                >
              {/each}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    </div>
  {/if}
  </div>
  </div>
  {/if}
</div>
{/if}
