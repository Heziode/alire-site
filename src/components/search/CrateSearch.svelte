<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Input } from '../../lib/components/ui/input/index.ts';
  import { SearchField } from '../../lib/components/ui/search-field/index.ts';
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
  import { MIGRATION_CUTOFF } from '../../lib/dates.ts';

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
    demo = undefined,
    cardMeta = [],
    dependents = {},
  }: {
    indexUrl: string;
    /** B2-6 (search.cardMeta of the theme): `dependents` adds each row's direct dependents (`data-meta`). Empty = none (the default). */
    cardMeta?: string[];
    dependents?: Record<string, number>;
    base?: string;
    staticListId?: string;
    facets?: boolean;
    action?: string;
    compact?: boolean;
    header?: boolean;
    initialQuery?: string;
    autofocus?: boolean;
    initialSelection?: [number, number];
    /** Demo mode only (src/lib/demo.ts): the crates this build renders and the current site's URL, where every other crate opens. */
    demo?: { names: string[]; site: string };
  } = $props();
  // The page variant (neither compact nor header) is THE crates page (/crates.html, which replaced the search page): the box is a plain
  // search field (role searchbox, no suggestion dropdown, the results are listed right below it), every match is on ONE page (no
  // pagination), with the facets and the sort. The list itself is server-rendered (StaticList.astro, also the no-JS page) and adopted in
  // place (see adoptRows); its rows are content-visibility: auto, so the browser skips layout and paint of everything off screen
  // (docs/crates-page/README.md has the measured numbers). The page variant's root is display: contents: its parts are items of the
  // page grid (src/pages/crates/index.astro) that also holds the list, so the filters column sits beside it from md up.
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
  // B7-2 b: each group's list (owner: "the expanded tag lists scroll and can be searched, rather than lengthen the page") has a bounded
  // height and scrolls; a group of more than FACET_SEARCH_MIN values has a text field that narrows its list ("Filter tags…"). A value
  // already in the query always stays listed (it can be un-pressed). No "Show all" any more.
  const FACET_SEARCH_MIN = 8;
  // At most this many values of a group are in the page at once (the most used first, plus every value in the query): the Tags group has
  // over a thousand, and every one of them as a button weighed on each keystroke and on assistive tech. The field reaches the others.
  const FACET_RENDER_MAX = 100;
  // every key set: a bind:value to a bindable prop with a fallback must never be undefined (Svelte 5)
  let facetFilter = $state<Record<FacetGroup, string>>({ tags: '', is: '', target: '', os: '', state: '' });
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
  const showFacets = $derived(!!facetData && GROUPS.some((g) => facetData[g.key].length > 0));
  // The values of a group that match its filter text (case-insensitive, on the shown label), plus every value already in the query.
  const shownFacets = (g: FacetGroup) => {
    const all = facetData ? facetData[g] : [];
    const needle = (facetFilter[g] ?? '').trim().toLowerCase();
    if (needle === '') return all;
    return all.filter((f) => facetLabel(g, f.value).toLowerCase().includes(needle) || hasTerm(query, facetTerm(g, f.value)));
  };
  function toggleFacet(g: FacetGroup, value: string) {
    query = toggleTerm(query, facetTerm(g, value));
    commit();
  }
  // Filters panel: open from md up, a closed disclosure below it so the results start on the first screen (UX audit S2). The width is
  // followed, not sampled once: crossing md (resize, rotation) re-applies the rule, and from md up the panel cannot stay closed (its summary
  // is not clickable there, so a closed panel would be unreachable by pointer).
  let filtersOpen = $state(true);
  const DESKTOP = '(min-width: 48rem)';
  // On the element, not the state: bind:open also listens to `toggle` and may run after this handler.
  function keepFiltersOpenOnDesktop(e: Event) {
    const d = e.currentTarget as HTMLDetailsElement;
    if (!d.open && window.matchMedia(DESKTOP).matches) d.open = true;
  }
  const activeFilters = $derived.by(() => {
    const p = parseQueryFull(query);
    return p.tags.length + p.is.length + p.targets.length + p.states.length + p.os.length;
  });
  // Results column of the page grid (index.astro, group/crates): column 2 from md up once the filters column exists. Same class as the list's.
  const RIGHT = 'min-w-0 md:group-has-[[data-facets]]/crates:col-start-2';
  // The terms of the query that narrow the result and can be dropped one by one from the empty state (#tag, @login, is:, os: ...).
  const removable = $derived(query.trim().split(/\s+/).filter((t) => t !== '' && /^(-?#|@|[a-z]+:)/.test(t)));
  function dropTerm(term: string) {
    query = query.trim().split(/\s+/).filter((t) => t !== term).join(' ');
    commit();
  }

  const offDemo = (name: string) => !!demo && !demo.names.includes(name);
  const href = (name: string) => `${offDemo(name) ? demo!.site : base}crates/${name}.html`;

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
    else if (header) location.assign(action); // the header's Search button with an empty box: the crates page, as the no-JS form does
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

  // The result list is NOT rendered here: it is the server-rendered list (StaticList.astro, id `staticListId`), every crate as a full row,
  // which is also the no-JS page. Once the index is loaded the island adopts those rows and shows a result set by detaching the rows that
  // do not match and moving the out-of-place ones; it never re-creates a server row. So nothing changes when the index arrives with no query (the
  // list already is every crate A-Z): focus and scroll stay by construction, and the browser's scroll anchoring keeps the reader's place
  // when the list does change. Only a row that leaves the list can lose focus: it then goes to the results region, or to the empty state.
  let rows: Map<string, Element> | null = null;
  let region: HTMLElement | null = null;
  let list: HTMLUListElement | null = null;
  function adoptRows() {
    region = document.getElementById(staticListId);
    list = region?.querySelector('ul') ?? null;
    if (list) rows = new Map([...list.children].map((li) => [(li as HTMLElement).dataset.name ?? '', li]));
  }
  // A crate the index has but this HTML lacks (a cached page older than the index): built once, same markup as a server row (StaticList.astro),
  // with textContent/setAttribute only (no HTML parsing of index data).
  function makeRow(c: CrateDoc): Element {
    const el = (tag: string, text: string | null, attrs: Record<string, string> = {}) => {
      const e = document.createElement(tag);
      if (text !== null) e.textContent = text;
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    // Same shape as StaticList.astro (B1b-1): a row of three cells in the header's order; an empty description keeps its cell.
    const li = el('li', null, { 'data-name': c.name, role: 'row' });
    const name = el('div', null, { role: 'cell' });
    const link = el('a', c.name, { class: 'crate-name', href: href(c.name) });
    if (offDemo(c.name)) link.append(el('span', ' → current site', { class: 'demo-ext' })); // as components/theme/DemoMark.astro
    name.append(link);
    // R10: the version links to its release page, the same markup as the server row (demo mode: the same href rule as the crate link)
    const version = el('div', null, { role: 'cell' });
    if (c.version) version.append(el('a', c.version, { href: href(c.name).replace(/\.html$/, `/${c.version}.html`) }));
    // B7-2 c: the date of the latest release, as the server row (releaseDate, src/lib/dates.ts: the same day as `updated`, the key of the
    // sort "Recently released"; none before the index migration)
    const day = c.version && c.updated ? c.updated.slice(0, 10) : null;
    if (day && day >= MIGRATION_CUTOFF) version.append(el('time', day));
    const info = el('div', null, { role: 'cell' });
    if (c.description) info.append(el('p', c.description, { 'data-user-content': '' }));
    if (c.tags.length || c.logins.length) {
      // R12: the same as StaticList.astro: five tags and five maintainers, the others in a native disclosure
      const tagChip = (t: string) => el('a', `#${t}`, { href: `?q=${encodeURIComponent('#' + t)}` });
      const loginChip = (l: string) => el('a', `@${l}`, { href: `?q=${encodeURIComponent('@' + l)}` });
      const chips = el('div', null, { class: 'chips' });
      for (const t of c.tags.slice(0, 5)) chips.append(tagChip(t));
      for (const l of c.logins.slice(0, 5)) chips.append(loginChip(l));
      if (c.tags.length > 5 || c.logins.length > 5) {
        const more = Math.max(c.tags.length - 5, 0) + Math.max(c.logins.length - 5, 0);
        const det = el('details', null, { class: 'inline' });
        det.append(el('summary', `Show ${more} more tags and maintainers`, { class: 'link cursor-pointer' }));
        for (const t of c.tags.slice(5)) det.append(tagChip(t));
        for (const l of c.logins.slice(5)) det.append(loginChip(l));
        chips.append(det);
      }
      info.append(chips);
    }
    // B2-6 / B3-2: the same metadata as StaticList.astro: its own cell after the description, empty when the crate has no count.
    const cells = [name, version, info];
    const n = dependents[c.name];
    if (cardMeta.includes('dependents')) {
      cells.push(n === undefined
        ? el('div', null, { role: 'cell' })
        : el('div', `${n}`, { role: 'cell', 'data-meta': 'dependents', ...(n === 1 ? { 'data-one': '' } : {}) }));
    }
    li.append(...cells);
    rows!.set(c.name, li);
    return li;
  }
  function applyResults(shown: CrateDoc[]) {
    if (!rows || !list || !region) return;
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && region.contains(active) ? active : null;
    const want = shown.map((c) => rows!.get(c.name) ?? makeRow(c));
    const keep = new Set(want);
    for (const li of [...list.children]) if (!keep.has(li)) li.remove();
    let at = list.firstElementChild; // minimal moves: a row already in place is not touched
    for (const li of want) {
      if (li === at) at = li.nextElementSibling;
      else list.insertBefore(li, at);
    }
    region.hidden = want.length === 0;
    if (focused && document.activeElement !== focused) {
      // still listed (only moved by a sort): the same link again, scrolled into view only if the move took it out of view; dropped: the
      // results region, or the empty state when nothing matches
      if (focused.isConnected) focused.focus();
      else (want.length > 0 ? region : document.querySelector<HTMLElement>('[data-testid="no-results"]'))?.focus();
    }
  }
  // $effect runs after this component's DOM update, so the empty state already exists when focus has to move to it.
  $effect(() => {
    if (status === 'ready' && !lite) applyResults(results);
  });

  // Page and home variants: the form is the server one, adopted (see the markup). Mounted, it never navigates by itself: the crates page
  // commits the query in place, the home box opens the crates page with it (as Enter does).
  function onSubmit(e: SubmitEvent) {
    e.preventDefault();
    commit();
    open = false;
    active = -1;
    if (lite) openSearch();
  }

  onMount(async () => {
    // The reader edited the server-rendered box before this mount (data-dirty, set by assets/theme-init.js on any input event; the node is
    // the same): their last edit wins over ?q=, even an empty one (then no filter, and the URL drops q). Untouched box: ?q= as usual.
    const typed = !header && inputEl?.hasAttribute('data-dirty') ? inputEl.value : null;
    readUrl();
    if (typed !== null) query = typed;
    if (header && initialQuery) query = initialQuery;
    dropQuery = query;
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) mod = '⌘/';
    mounted = true;
    live = true;
    if (typed !== null) {
      open = document.activeElement === inputEl; // home box: the suggestions for the typed text, as if typed now
      scheduleSync(); // crates page: the URL follows, like any typing
    }
    const desktop = window.matchMedia(DESKTOP);
    filtersOpen = desktop.matches;
    desktop.addEventListener('change', (e) => (filtersOpen = e.matches));
    if (!lite) adoptRows();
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

<!-- Page and home variants: the server renders a plain GET form that works without JS, and hydration ADOPTS that form and its input (the
     same nodes, never a replacement), so focus, caret and text typed before the island mounts stay; onMount makes typed text the query.
     Only what needs JS appears once mounted (`live`). The header variant is mounted client-side (src/lib/header-search.ts), always live. -->
<!-- B7-1: the header variant is a form too, so its Search button (always shown) submits like Enter does. -->
<form
  method="get"
  {action}
  onsubmit={onSubmit}
  data-needs-js={lite ? undefined : ''}
  data-slot={header ? 'header-search' : undefined}
  class={compact ? 'mx-auto mt-8 max-w-xl text-left' : header ? 'flex min-w-0 flex-1' : 'contents'}
  role={lite ? 'search' : undefined}
  onfocusout={onFocusOut}
>
  <div class={compact ? 'flex' : header ? 'flex min-w-0 flex-1' : 'col-span-full flex'}>
  <!-- Header box below sm: not positioned, so the listbox is placed against the (sticky, full-width) site header and spans the viewport. -->
  <div class="relative min-w-0 flex-1 {header ? 'max-sm:static' : ''}">
    <!-- B6-2/B6-3: the field and its submit button are ONE SearchField (kit): the focus ring surrounds both. The button is the home's
         (compact) or, on the list page, the no-JS one, hidden once the list follows the box as you type (live). -->
    <!-- B7-1: the header box keeps its Search button at all times (same frame and size as the kit's HeaderSearch it replaces). -->
    <SearchField
      class={compact ? 'bg-card' : header ? 'bg-background h-9 w-full items-center sm:w-72' : 'bg-background h-10 items-center'}
      button={compact || header || !live ? 'Search' : ''}
      buttonClass={compact ? 'bg-solid text-solid-foreground [--state-fill:var(--solid-hover)] border-0 py-2.5' : header ? 'h-full px-3 text-sm' : ''}
    >
    <Input
      grouped
      bind:ref={inputEl}
      bind:value={query}
      name="q"
      type="text"
      role={lite ? (live ? 'combobox' : undefined) : 'searchbox'}
      aria-label={header ? 'Search crates (header)' : 'Search crates'}
      data-site-search={header ? '' : undefined}
      aria-expanded={lite && live ? showPanel : undefined}
      aria-controls={lite && live ? listId : undefined}
      aria-autocomplete={lite && live ? 'list' : undefined}
      aria-activedescendant={lite && showPanel && active >= 0 ? optId(active) : undefined}
      autocomplete="off"
      spellcheck="false"
      placeholder="Search crates, #tag, @maintainer"
      class={compact ? 'h-auto px-4 py-2.5 text-base md:text-base' : header ? 'px-3 py-1.5 text-sm md:text-sm' : ''}
      oninput={onInput}
      onkeydown={onKeydown}
      onfocus={() => (open = true)}
      onblur={commit}
    />
    <!-- Shown only while the box is empty (no clear button): the hint gives way to the x as soon as there is text. -->
    {#if !header && live && query === ''}
    <span class="text-muted-foreground mr-3 hidden self-center text-xs md:inline-flex" data-testid="shortcut-hint"><kbd class="font-mono">{mod}</kbd></span>
    {/if}
    {#if query !== ''}
      <button
        type="button"
        aria-label="Clear search"
        class="text-muted-foreground hover:text-foreground focus-ring state-control mr-2 inline-flex size-7 shrink-0 items-center justify-center self-center rounded-sm"
        onmousedown={(e) => e.preventDefault()}
        onclick={clearQuery}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" class="size-4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
      </button>
    {/if}
    </SearchField>
    {#if lite && live}
    <ul
      id={listId}
      role="listbox"
      aria-label="Crate suggestions"
      tabindex="-1"
      hidden={!showPanel}
      class="bg-popover text-popover-foreground border-border absolute left-0 z-20 mt-1 {header ? 'w-full max-sm:inset-x-2 max-sm:w-auto sm:w-[22rem]' : 'right-0'} max-h-80 overflow-auto rounded-md border shadow-md"
    >
      {#each dropdown as c, i (c.name)}
        <li
          id={optId(i)}
          role="option"
          aria-selected={i === active}
          class="px-3 py-2 text-sm {i === active
            ? 'bg-active text-foreground indicator-l'
            : ''}"
          onmousedown={(e) => e.preventDefault()}
          onclick={() => location.assign(href(c.name))}
          onmousemove={() => (active = i)}
        >
          <div class="flex items-baseline justify-between gap-3">
            <span class="font-medium">{c.name}{#if offDemo(c.name)}<span class="demo-ext">{' → current site'}</span>{/if}</span>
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
  </div>

  <div class="sr-only" role="status" aria-live="polite">{liveText}</div>

  {#if !lite}
  <!-- Nothing above the list changes size when the island mounts or the index arrives (no layout shift, B7-2 a): this line and the Filters
       column are SERVER-rendered (hidden without JS with the whole form, [data-needs-js]), so the page grid has its two columns from the first
       paint. The line is as tall as the sort select before it appears and says "Loading" in place of the count; the Filters disclosure is
       filled once the index is ready. -->
  <div class="col-span-full flex min-h-9 flex-wrap items-center justify-between gap-3">
    <p class="text-muted-foreground text-sm" data-testid="result-count" aria-busy={status === 'loading'}>
      {#if status === 'ready'}{results.length} {results.length === 1 ? 'crate' : 'crates'}{:else if status === 'loading' && live}Loading crates…{/if}
    </p>
    {#if results.length > 0}
    <label class="text-muted-foreground flex items-center gap-2 text-sm">
      Sort
      <select
        value={shownSort}
        onchange={(e) => setSort(e.currentTarget.value as SortKey)}
        class="border-border bg-background text-foreground focus-ring h-9 rounded-md border px-2"
      >
        <option value="relevance" disabled={!relevanceAvailable}>Relevance</option>
        <option value="name-asc">Name A–Z</option>
        <option value="name-desc">Name Z–A</option>
        <option value="updated">Recently released</option>
      </select>
    </label>
    {/if}
  </div>

  <!-- From md up the page grid gets its filters column as soon as this section exists ([data-facets]); it spans the status row and the list. -->
  {#if status === 'loading' || (facetData && showFacets)}
    <!-- named (a region "Filters") once the values are there: the server-rendered placeholder only holds the place of the column -->
    <section aria-labelledby={facetData ? 'facets-h' : undefined} aria-busy={facetData ? undefined : 'true'} data-facets class="md:col-start-1 md:row-span-2">
    <details bind:open={filtersOpen} ontoggle={keepFiltersOpenOnDesktop} class="space-y-4 max-md:border-border max-md:rounded-md max-md:border max-md:px-3 max-md:py-2" data-testid="facets">
      <summary class="text-lg font-semibold md:pointer-events-none md:list-none md:[&::-webkit-details-marker]:hidden"><h2 id="facets-h" class="inline">Filters{#if activeFilters > 0}<span class="text-muted-foreground ml-1.5 text-sm font-normal">({activeFilters} active)</span>{/if}</h2></summary>
      {#if facetData}
      {#each GROUPS as g (g.key)}
        {#if facetData[g.key].length > 0}
          {@const all = facetData[g.key]}
          {@const shown = shownFacets(g.key)}
          {@const listed = shown.length > FACET_RENDER_MAX ? shown.filter((f, i) => i < FACET_RENDER_MAX || hasTerm(query, facetTerm(g.key, f.value))) : shown}
          <!-- the whole list of the group, in a box of bounded height that scrolls (never a longer page), with its filter field -->
          <div data-facet-group={g.key}>
            <h3 class="text-muted-foreground mb-1 text-sm font-medium">{g.label}</h3>
            {#if all.length > FACET_SEARCH_MIN}
              <Input
                type="search"
                aria-label={`Filter ${g.label.toLowerCase()}`}
                placeholder={`Filter ${g.label.toLowerCase()}…`}
                autocomplete="off"
                spellcheck="false"
                bind:value={facetFilter[g.key]}
                onkeydown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                class="mt-1.5 h-8 text-xs md:text-xs"
              />
            {/if}
            <!-- bounded and scrolling; the padding keeps the focus ring of the first and last chips inside the scrollport -->
            <ul class="mt-1.5 flex max-h-60 flex-wrap content-start gap-1.5 overflow-y-auto overscroll-contain p-0.5" aria-label={`${g.label} values`}>
              {#each listed as f (f.value)}
                {@const on = hasTerm(query, facetTerm(g.key, f.value))}
                <li>
                  <button
                    type="button"
                    aria-pressed={on}
                    onclick={() => toggleFacet(g.key, f.value)}
                    data-slot="tag"
                    class="focus-ring state-tag rounded-tag min-h-6 border px-2.5 py-0.5 text-xs {on
                      ? 'border-primary bg-code text-foreground font-semibold'
                      : 'border-border text-muted-foreground hover:text-foreground'}"
                    >{facetLabel(g.key, f.value)} <span class="font-mono">{f.count}<span class="sr-only">{' '}crates</span></span></button
                  >
                </li>
              {/each}
            </ul>
            {#if shown.length === 0}
              <p class="text-muted-foreground mt-1 text-xs">No {g.label.toLowerCase()} match “{facetFilter[g.key]}”.</p>
            {:else if listed.length < shown.length}
              <p class="text-muted-foreground mt-1 text-xs" data-facet-more>The {FACET_RENDER_MAX} most used of {shown.length}; type in the field to find the others.</p>
            {/if}
          </div>
        {/if}
      {/each}
      {/if}
    </details>
    </section>
  {/if}

  <!-- The list is not rendered here: it is the server-rendered #staticListId that follows this island in the page grid (see adoptRows). -->
  {#if status === 'error'}
    <p class="text-foreground {RIGHT}" role="alert">Search is unavailable right now. The full crate list is shown below.</p>
  {:else if status === 'ready' && results.length === 0}
    <div tabindex="-1" class="bg-card border-border space-y-3 rounded-md border p-6 outline-none {RIGHT}" data-testid="no-results">
      <p class="text-foreground">No crates found matching “{query}”.</p>
      <p class="text-muted-foreground text-sm">Check the spelling{removable.length > 0 ? ', or remove a term' : ''}. Free text matches a crate's name and description.</p>
      {#if removable.length > 0}
        <ul class="flex flex-wrap gap-2" aria-label="Terms of the search">
          {#each removable as t, ti (`${ti}:${t}`)}
            <li><button type="button" onclick={() => dropTerm(t)} data-slot="tag" class="pill border-border bg-code text-foreground focus-ring state-tag gap-1 border">{t} <span aria-hidden="true">×</span><span class="sr-only"> (remove this term)</span></button></li>
          {/each}
        </ul>
      {/if}
      <p class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <button type="button" onclick={clearQuery} class="border-border bg-background text-foreground focus-ring state-control min-h-8 rounded-md border px-3">Clear search</button>
        <a class="link" href={`${base}tags.html`}>Browse the tags</a>
      </p>
    </div>
  {/if}
  {/if}
</form>
