<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Input } from '../../lib/components/ui/input/index.ts';
  import { SearchField } from '../../lib/components/ui/search-field/index.ts';
  import {
    allDocs,
    parseQueryFull,
    loadIndex,
    readQueryParam,
    effectiveSort,
    readSortParam,
    search,
    writeQueryParam,
    serializeQuery,
    defaultSort,
    queryTerms,
    SORT_KEYS,
    SORT_LABELS,
    SORT_TOKEN,
    type CrateDoc,
    type FullQuery,
    type SortKey,
    type ViewKey,
  } from '../../lib/search/grammar.ts';
  import { computeFacets, decodeFacets, facetLabel, facetTerm, loginFacets, FACET_FIRST_PAINT, type ListFacetGroup } from '../../lib/search/facets.ts';
  import { acceptTerm, loginVocabulary, suggestValues, termAt } from '../../lib/search/suggest.ts';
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
    initialFacets = '',
    // header variant only: the server form's root classes and placeholder, so the island keeps the server box (header-search.ts)
    rootClass = '',
    placeholder = 'Search crates, #tag, @maintainer',
  }: {
    indexUrl: string;
    /** Lot F1-7: the Filters for the empty query, computed at build (CratesIndexData.facetsProp, encodeFacets): rendered in the first
     * HTML, replaced by the live counts once the index is loaded. '' = none (the column then waits for the index). */
    initialFacets?: string;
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
    rootClass?: string;
    placeholder?: string;
    /** Demo mode only (src/lib/demo.ts): the crates this build renders and the current site's URL, where every other crate opens. */
    demo?: { names: string[]; site: string };
  } = $props();
  // Lot F1: the QUERY is the one source of truth. Every control of the list page (a filter value, the sort, the cards/table view) writes
  // its term into the query (serializeQuery) and the URL ?q=; editing the query presses the filters, sets the sort and the view. In every
  // variant the recognised terms are coloured in the box (a mirror behind the transparent text of the input, `.query-field`), an invalid
  // one is underlined and explained (aria-describedby), and a `#tag` / `@login` term under the caret gets term suggestions (combobox).
  // The page variant (neither compact nor header) is THE crates page (/crates.html, which replaced the search page): the box is a
  // search field with no CRATE suggestions (only term suggestions inside a #/@ term; the results are listed right below it), every match is on ONE page (no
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

  // Same function feeds dropdown and page list, so their order is identical. The sort is the query's own (`sort:`, else the default).
  const parsed = $derived(parseQueryFull(query));
  const results = $derived(ms && !lite ? search(ms, docs, query) : []);
  const dropdown = $derived(ms && lite && dropQuery.trim() !== '' ? search(ms, docs, dropQuery, 'relevance').slice(0, DROPDOWN_MAX) : []);
  const hasText = $derived(query.trim() !== '');
  // Filter-only/empty queries are always A-Z: show that instead of a misleading 'Relevance'.
  const relevanceAvailable = $derived(parsed.text !== '');
  const shownSort = $derived(effectiveSort(query));
  // The sort select shows the query's order: a state bound to the select (its options are built from SORT_KEYS), set from the query.
  let sortValue = $state<SortKey>('name-asc');
  $effect.pre(() => {
    sortValue = shownSort;
  });

  // F1-5 term suggestions: the `#tag`, `-#tag` or `@login` term the caret is in (null elsewhere), its values (prefix first, then
  // substring, most used first, TERM_SUGGESTIONS_MAX), from the whole index. In such a term the panel shows them and never crates.
  let caret = $state<number | null>(null);
  const tagVocab = $derived(docs.length > 0 ? computeFacets(docs).tags : []);
  const loginVocab = $derived(docs.length > 0 ? loginVocabulary(docs) : []);
  const term = $derived(live && status === 'ready' && caret !== null ? termAt(query, caret) : null);
  const termOptions = $derived(term ? suggestValues(term.sigil === '@' ? loginVocab : tagVocab, term.prefix) : []);
  // Options are shown (and so selectable by click, hover or Enter) only while they were computed from the text now in the input.
  const showPanel = $derived(
    term
      ? open && termOptions.length > 0
      : lite && open && query.trim() !== '' && query === dropQuery && status === 'ready' && dropdown.length > 0,
  );
  const optionCount = $derived(term ? termOptions.length : dropdown.length);
  const panelLabel = $derived(term ? (term.sigil === '@' ? 'Maintainer suggestions' : 'Tag suggestions') : 'Crate suggestions');

  // F1-4 the terms of the query, coloured by kind in the mirror; an invalid one is also explained in words (aria-describedby).
  const terms = $derived(queryTerms(query));
  const segments = $derived.by(() => {
    const out: { text: string; kind: string | null }[] = [];
    let at = 0;
    for (const t of terms) {
      if (t.start > at) out.push({ text: query.slice(at, t.start), kind: null });
      out.push({ text: t.text, kind: t.kind });
      at = t.end;
    }
    if (at < query.length) out.push({ text: query.slice(at), kind: null });
    return out;
  });
  const problems = $derived(terms.filter((t) => t.kind === 'invalid').map((t) => t.message ?? ''));
  const msgId = `query-msg-${uid}`;
  // Lot G1: the coloured text must sit exactly under the caret. ONE typography source, in CSS only (no style attribute is ever written):
  // the frame (`[data-slot="search-field"]`, the SearchField below) sets the font and the horizontal/vertical padding (`--query-px`,
  // `--query-py`); the input and the mirror inherit them (global.css, `.query-field > input, .query-mirror`). A theme styles the FRAME,
  // never the input alone: a rule on the input (05 today) would split the two and C34 fails.
  let mirrorEl = $state<HTMLElement | null>(null);
  // The mirror's text moves by the input's horizontal scroll: the amount goes on the FRAME as --query-scroll (global.css, `.query-mirror > span`
  // translates the text by it). Not the mirror's own scrollLeft: the input's scroll range (its inner overflow) is not the mirror's, so a
  // scrolled mirror stopped short of the input's text (C34: 13 px at the end of a long query in the header). A custom property on the frame,
  // not a style on the input or the mirror (no style attribute on either: review r1 F1).
  function syncScroll() {
    if (!mirrorEl || !inputEl) return;
    const frame = inputEl.closest<HTMLElement>('[data-slot="search-field"]');
    frame?.style.setProperty('--query-scroll', `${inputEl.scrollLeft}px`);
  }
  // the frame's size and padding by variant (the input inherits them); literal class names, so Tailwind sees them
  const fieldClass = $derived(
    compact
      ? 'text-base md:text-base [--query-px:1rem] [--query-py:0.625rem]'
      : header
        ? 'text-sm md:text-sm [--query-px:0.75rem] [--query-py:0.375rem]'
        : 'text-base md:text-sm [--query-px:0.75rem] [--query-py:0.5rem]',
  );
  /** The caret (null with a selection or without focus), then the mirror's scroll. */
  // Review r1, F2: while an IME composes (its underline is drawn in the text colour) or a part of the text is selected, the input shows
  // its own text and the mirror is hidden: the composition and the selected glyphs are the browser's, never covered or transparent.
  let composing = $state(false);
  let selecting = $state(false);
  const coloured = $derived(live && !composing && !selecting);
  function syncCaret() {
    const el = inputEl;
    selecting = !!el && document.activeElement === el && el.selectionStart !== el.selectionEnd;
    const at = el && document.activeElement === el && el.selectionStart === el.selectionEnd ? el.selectionStart : null;
    if (at !== caret) {
      const before = term;
      caret = at;
      if (before?.start !== term?.start || before?.sigil !== term?.sigil) active = -1;
    }
    requestAnimationFrame(syncScroll);
  }
  $effect(() => {
    void query;
    requestAnimationFrame(syncScroll);
  });
  async function acceptOption(i: number) {
    const f = termOptions[i];
    if (!term || !f) return;
    const next = acceptTerm(query, term, f.value);
    query = next.query;
    active = -1;
    open = true;
    await tick();
    inputEl?.focus();
    inputEl?.setSelectionRange(next.caret, next.caret);
    syncCaret();
    scheduleSync();
  }

  // Facet counts over the whole current result set (not just the visible page); a click edits the query string.
  const GROUPS: { key: ListFacetGroup; label: string }[] = [
    { key: 'tags', label: 'Tags' },
    { key: 'logins', label: 'Maintainers' },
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
  let facetFilter = $state<Record<ListFacetGroup, string>>({ tags: '', logins: '', is: '', target: '', os: '', state: '' });
  // F1-7: until the index is loaded, the values and counts computed at build for the empty query (the same functions), so the column is
  // in the first HTML with its final size; then the live counts over the current results. On a load error: no column (the alert says why).
  const first = decodeFacets(initialFacets);
  const counting = $derived(status !== 'ready');
  type ShownFacet = { value: string; count: number | null };
  const rawFacets = $derived.by((): Record<ListFacetGroup, ShownFacet[]> | null => {
    if (!facets) return null;
    if (status === 'ready') return { ...computeFacets(results), logins: loginFacets(results, loginVocab.map((l) => l.value)) };
    if (status === 'loading' && first) return Object.fromEntries(GROUPS.map((g) => [g.key, first[g.key].values])) as Record<ListFacetGroup, ShownFacet[]>;
    return null;
  });
  /** The values of each group that the query holds (they are pressed). */
  const chosen = $derived<Record<ListFacetGroup, string[]>>({
    tags: parsed.tags, logins: parsed.logins, is: parsed.is, target: parsed.targets, state: parsed.states, os: parsed.os,
  });
  const isOn = (g: ListFacetGroup, v: string) => chosen[g].includes(v);
  // Values already in the query always render (pressed), so an empty result set never takes the controls away: the user can always
  // un-press. Their count is 0 when no result has them, and unknown (shown "…") while the build-time values stand in for the live ones.
  const facetData = $derived.by(() => {
    if (!rawFacets) return null;
    const out = {} as Record<ListFacetGroup, ShownFacet[]>;
    for (const g of GROUPS) {
      const list = [...rawFacets[g.key]];
      for (const v of chosen[g.key]) if (!list.some((f) => f.value === v)) list.push({ value: v, count: counting ? null : 0 });
      out[g.key] = list;
    }
    return out;
  });
  const showFacets = $derived(!!facetData && (parsed.notTags.length > 0 || GROUPS.some((g) => facetData[g.key].length > 0)));
  /** Number of values of a group: the live list, or the build-time total while the index loads (same filter field, same note). */
  const groupSize = (g: ListFacetGroup) => (counting && first ? Math.max(first[g].total, facetData?.[g].length ?? 0) : (facetData?.[g].length ?? 0));
  // The values of a group that match its filter text (case-insensitive, on the shown label), plus every value already in the query.
  const shownFacets = (g: ListFacetGroup) => {
    const all = facetData ? facetData[g] : [];
    const needle = (facetFilter[g] ?? '').trim().toLowerCase();
    if (needle === '') return all;
    return all.filter((f) => facetLabel(g, f.value).toLowerCase().includes(needle) || isOn(g, f.value));
  };
  /** The query with one value of a group added or removed, canonical (serializeQuery): the filters write the query. */
  function edit(change: (p: FullQuery) => void) {
    const p = parseQueryFull(query);
    change(p);
    query = serializeQuery(p);
    commit();
  }
  const flip = (xs: string[], v: string) => {
    const i = xs.indexOf(v);
    if (i >= 0) xs.splice(i, 1);
    else xs.push(v);
  };
  function toggleFacet(g: ListFacetGroup, value: string) {
    edit((p) => flip({ tags: p.tags, logins: p.logins, is: p.is, target: p.targets, state: p.states, os: p.os }[g], value));
  }
  const toggleExcluded = (tag: string) => edit((p) => flip(p.notTags, tag));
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
  const activeFilters = $derived(
    parsed.tags.length + parsed.notTags.length + parsed.logins.length + parsed.is.length + parsed.targets.length + parsed.states.length + parsed.os.length,
  );

  // F1-1 the view (CDC R9) is a term too: `view:table` / `view:cards`. The radios named `crates-view` of the page (the socle's StaticList,
  // or a theme's list that keeps the name) follow the query; checking one writes the query. The view the page renders first (its checked
  // radio, the manifest's searchDefault) is the default: choosing it drops the term.
  let viewRadios = $state.raw<HTMLInputElement[]>([]);
  let defaultView: ViewKey | null = null;
  function adoptView() {
    viewRadios = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"][name="crates-view"]')];
    defaultView = (viewRadios.find((r) => r.defaultChecked)?.value as ViewKey | undefined) ?? null;
    for (const r of viewRadios) r.addEventListener('change', () => r.checked && setView(r.value as ViewKey));
  }
  function setView(v: ViewKey) {
    const p = parseQueryFull(query);
    const want = v === defaultView ? undefined : v;
    if (p.view === want) return;
    edit((q) => (q.view = want));
  }
  $effect(() => {
    const v = parsed.view ?? defaultView;
    for (const r of viewRadios) if (r.checked !== (r.value === v)) r.checked = r.value === v;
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
    const next = writeQueryParam(location.search, query, undefined, 1); // the sort is in q; 1: an old ?page=N link is dropped by the next write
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
  /**
   * ?q= into the box. F1-2 backward compatibility: a URL of before lot F1 (`?q=…&sort=name-desc`, bookmarks, the legacy search page) keeps
   * its order: its ?sort= becomes a `sort:` term at the end of the query (unless the query has its own, which wins as before), and the URL
   * is rewritten in place (replaceState, no new history entry) without ?sort=.
   */
  function readUrl() {
    if (lite) return;
    let q = readQueryParam(location.search);
    const legacy = readSortParam(location.search);
    if (legacy && !parseQueryFull(q).sort && legacy !== defaultSort(parseQueryFull(q))) q = `${q.trim()} sort:${SORT_TOKEN[legacy]}`.trim();
    query = q;
    if (new URLSearchParams(location.search).has('sort')) {
      history.replaceState(history.state, '', `${location.pathname}${writeQueryParam(location.search, query)}${location.hash}`);
    }
  }
  function onPopState() {
    clearTimeout(timer);
    entryOpen = false;
    readUrl();
    dropQuery = query;
    open = false;
    active = -1;
  }
  /** The sort select writes `sort:` (none when it is the default order of the query). */
  function setSort(next: SortKey) {
    edit((p) => (p.sort = next === defaultSort(p) ? undefined : next));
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
    syncCaret();
    scheduleSync();
  }

  function scrollActive() {
    if (active >= 0) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' });
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!term) dropQuery = query; // arrows act on what the input says now, not on a list one debounce behind
      const n = optionCount;
      if ((term ? true : lite && hasText) && status === 'ready' && n > 0) {
        e.preventDefault();
        open = true;
        const step = e.key === 'ArrowDown' ? 1 : -1;
        active = active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n;
        queueMicrotask(scrollActive);
      }
    } else if (e.key === 'Tab' && term && showPanel && active >= 0) {
      e.preventDefault(); // Tab accepts the highlighted term (APG combobox), as Enter does
      acceptOption(active);
    } else if (e.key === 'Enter') {
      if (term && showPanel && active >= 0) {
        e.preventDefault();
        acceptOption(active);
      } else if (!term && showPanel && active >= 0 && dropdown[active]) {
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
      // The header box is type=search: the browser would clear the text on Escape. Here Escape only closes the list.
      if (header) e.preventDefault();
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
    const link = el('a', null, { class: 'crate-name', href: href(c.name) });
    // H-A: the name breaks only after "_" (CrateCard.svelte): a <wbr> after each underscore, as the server row
    c.name.split(/(?<=_)/).forEach((p, i) => { if (i > 0) link.append(el('wbr', null)); link.append(document.createTextNode(p)); });
    if (offDemo(c.name)) link.append(el('span', ' → current site', { class: 'demo-ext' })); // as components/theme/DemoMark.astro
    name.append(link);
    // R10: the version links to its release page, the same markup as the server row (demo mode: the same href rule as the crate link)
    const version = el('div', null, { role: 'cell' });
    if (c.version) version.append(el('a', c.version, { href: href(c.name).replace(/\.html$/, `/${c.version}.html`) }));
    // B7-2 c: the date of the latest release, as the server row (releaseDate, src/lib/dates.ts: the same day as `updated`, the key of the
    // sort "Recently released"; none before the index migration)
    const day = c.version && c.updated ? c.updated.slice(0, 10) : null;
    if (day && day >= MIGRATION_CUTOFF) version.append(el('time', day, { datetime: c.updated! }));
    const info = el('div', null, { role: 'cell' });
    if (c.description) info.append(el('p', c.description, { 'data-user-content': '' }));
    if (c.tags.length || c.logins.length) {
      // R12: the same as StaticList.astro: five tags and five maintainers, the others in a native disclosure
      // H-A: the same chips as CrateCard.astro: a maintainer's href carries "%40" (its icon is drawn by CSS, global.css)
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
      // H-A review r1: the cell is marked even when the count is absent (empty), as CrateCard.astro renders it
      cells.push(el('div', n === undefined ? null : `${n}`, { role: 'cell', 'data-meta': 'dependents', ...(n === 1 ? { 'data-one': '' } : {}) }));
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
    if (!lite) {
      adoptRows();
      adoptView();
    }
    if (header && autofocus) {
      open = true;
      await tick();
      inputEl?.focus();
      const [s, e] = initialSelection ?? [query.length, query.length];
      inputEl?.setSelectionRange(Math.min(s, query.length), Math.min(e, query.length));
    }
    syncCaret();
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

  // The term suggestions say what they are ("3 tag suggestions"); the crate ones keep their wording; the list page announces its count.
  const liveText = $derived(
    status !== 'ready'
      ? ''
      : showPanel && term
        ? `${termOptions.length} ${term.sigil === '@' ? 'maintainer' : 'tag'} ${termOptions.length === 1 ? 'suggestion' : 'suggestions'}`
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
  class={compact ? 'mx-auto mt-8 max-w-xl text-left' : header ? (rootClass || 'flex min-w-0 flex-1') : 'contents'}
  role={lite ? 'search' : undefined}
  onfocusout={onFocusOut}
>
  <div class={compact ? 'flex' : header ? 'flex min-w-0 flex-1' : 'col-span-full flex'}>
  <!-- Header box below sm: not positioned, so the listbox is placed against the (sticky, full-width) site header and spans the viewport. -->
  <div class="relative min-w-0 flex-1 {header ? 'max-sm:static' : ''}">
    <!-- B6-2/B6-3: the field and its submit button are ONE SearchField (kit): the focus ring surrounds both. The button is the home's
         (compact) or, on the list page, the no-JS one, hidden once the list follows the box as you type (live). -->
    <!-- H-A: the header box and the list page have NO Search button with JS (owner decision): the button is hidden from the first paint by
         data-js-hides-button (global.css), and the live box never renders it. Without JS (the SSR form) it is the GET submit. The home's
         compact box keeps its button (not in this lot). -->
    <SearchField
      class={`${compact ? 'bg-card' : header ? 'bg-background h-9 w-full items-center' : 'bg-background h-10 items-center'} ${fieldClass}`}
      button={compact || !live ? 'Search' : ''}
      data-js-hides-button={compact ? undefined : ''}
      buttonClass={compact ? 'bg-solid text-solid-foreground [--state-fill:var(--solid-hover)] border-0 py-2.5' : header ? 'h-full px-3 text-sm' : ''}
    >
    <!-- F1-4: once live, the input's text is transparent and a mirror ABOVE it (pointer-events: none, aria-hidden) draws the same text
         coloured by term (--query-token-*); the caret, the selection, IME and copy-paste stay the input's own. Without JS: a plain input. -->
    <!-- self-stretch: the box keeps the whole height of the SearchField frame (the input's h-full resolves against it), as before F1 -->
    <div class="query-field relative flex min-w-0 flex-1 self-stretch" data-highlight={coloured ? '' : undefined}>
    <Input
      grouped
      bind:ref={inputEl}
      bind:value={query}
      name="q"
      type={header ? 'search' : 'text'}
      role={live ? 'combobox' : lite ? undefined : 'searchbox'}
      aria-label={header ? 'Search crates (header)' : 'Search crates'}
      data-site-search={header ? '' : undefined}
      aria-expanded={live ? showPanel : undefined}
      aria-controls={live ? listId : undefined}
      aria-autocomplete={live ? 'list' : undefined}
      aria-activedescendant={live && showPanel && active >= 0 ? optId(active) : undefined}
      aria-describedby={live && problems.length > 0 ? msgId : undefined}
      aria-invalid={live && problems.length > 0 ? 'true' : undefined}
      autocomplete="off"
      spellcheck="false"
      {placeholder}
      class={compact ? 'h-auto' : ''}
      oninput={onInput}
      onkeydown={onKeydown}
      onkeyup={syncCaret}
      onclick={syncCaret}
      onselect={syncCaret}
      oncompositionstart={() => (composing = true)}
      oncompositionend={() => {
        composing = false;
        syncCaret();
      }}
      onscroll={syncScroll}
      onfocus={() => {
        open = true;
        syncCaret();
      }}
      onblur={() => {
        caret = null;
        selecting = false;
        commit();
      }}
    />
    {#if live}
      <div bind:this={mirrorEl} class="query-mirror" aria-hidden="true" hidden={!coloured} data-testid="query-mirror"><span>{#each segments as s, si (si)}{#if s.kind}<span data-term={s.kind}>{s.text}</span>{:else}{s.text}{/if}{/each}</span></div>
    {/if}
    </div>
    <!-- Shown only while the box is empty (no clear button): the hint gives way to the x as soon as there is text. -->
    {#if !header && live && query === ''}
    <span class="text-muted-foreground mr-3 hidden self-center text-xs md:inline-flex" data-testid="shortcut-hint"><kbd class="font-mono">{mod}</kbd></span>
    {/if}
    {#if query !== '' && !header}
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
    {#if live}
    <ul
      id={listId}
      role="listbox"
      aria-label={panelLabel}
      tabindex="-1"
      hidden={!showPanel}
      class="bg-popover text-popover-foreground border-border absolute left-0 z-20 mt-1 {header ? 'w-full max-sm:inset-x-2 max-sm:w-auto sm:w-[22rem]' : lite ? 'right-0' : 'w-full sm:w-[22rem]'} max-h-80 overflow-auto rounded-md border shadow-md"
    >
      {#if term}
      {#each termOptions as f, i (f.value)}
        <li
          id={optId(i)}
          role="option"
          aria-selected={i === active}
          class="flex items-baseline justify-between gap-3 px-3 py-2 text-sm {i === active ? 'bg-active text-foreground indicator-l' : ''}"
          onmousedown={(e) => e.preventDefault()}
          onclick={() => acceptOption(i)}
          onmousemove={() => (active = i)}
        >
          <span class="font-mono" data-term={term.sigil === '@' ? 'login' : term.sigil === '-#' ? 'not-tag' : 'tag'}>{term.sigil}{f.value}</span>{' '}
          <span class="text-muted-foreground font-mono text-xs">{f.count} {f.count === 1 ? 'crate' : 'crates'}</span>
        </li>
      {/each}
      {:else}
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
      {/if}
    </ul>
    {/if}
    <!-- F1-4: an invalid term in words (the box's aria-describedby). Header and home: a note under the box while it has the focus and no
         suggestion is open; list page: a line in the flow, under the box. -->
    {#if live && lite && problems.length > 0}
      <p id={msgId} class="query-problem bg-popover border-border absolute left-0 z-20 mt-1 w-full rounded-md border px-3 py-2 text-xs shadow-md sm:w-[22rem]" hidden={!open || showPanel}>{problems.join(' ')}</p>
    {/if}
  </div>
  </div>
  {#if live && !lite && problems.length > 0}
    <p id={msgId} class="query-problem col-span-full -mt-2 text-sm">{problems.join(' ')}</p>
  {/if}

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
        bind:value={sortValue}
        onchange={(e) => setSort(e.currentTarget.value as SortKey)}
        class="border-border bg-background text-foreground focus-ring state-control h-9 rounded-md border px-2"
      >
        {#each SORT_KEYS as k (k)}
          <option value={k} disabled={k === 'relevance' && !relevanceAvailable}>{SORT_LABELS[k]}</option>
        {/each}
      </select>
    </label>
    {/if}
  </div>

  <!-- From md up the page grid gets its filters column as soon as this section exists ([data-facets]); it spans the status row and the list. -->
  {#if status === 'loading' || (facetData && showFacets)}
    <!-- named (a region "Filters") once the values are there: the server-rendered placeholder only holds the place of the column -->
    <!-- F1-7: with the build-time values (initialFacets) the region is complete in the first HTML (aria-busy while the live counts load) -->
    <section aria-labelledby={facetData ? 'facets-h' : undefined} aria-busy={counting ? 'true' : undefined} data-facets class="md:col-start-1 md:row-span-2">
    <details bind:open={filtersOpen} ontoggle={keepFiltersOpenOnDesktop} class="space-y-4 max-md:border-border max-md:rounded-md max-md:border max-md:px-3 max-md:py-2" data-testid="facets">
      <summary class="text-lg font-semibold md:pointer-events-none md:list-none md:[&::-webkit-details-marker]:hidden"><h2 id="facets-h" class="inline">Filters{#if activeFilters > 0}<span class="text-muted-foreground ml-1.5 text-sm font-normal">({activeFilters} active)</span>{/if}</h2></summary>
      {#if facetData}
      {#each GROUPS as g (g.key)}
        {#if facetData[g.key].length > 0 || (g.key === 'tags' && parsed.notTags.length > 0)}
          {@const shown = shownFacets(g.key)}
          {@const listed = shown.length > FACET_RENDER_MAX ? shown.filter((f, i) => i < FACET_RENDER_MAX || isOn(g.key, f.value)) : shown}
          {@const size = groupSize(g.key)}
          <!-- the whole list of the group, in a box of bounded height that scrolls (never a longer page), with its filter field -->
          <div data-facet-group={g.key}>
            <h3 class="text-muted-foreground mb-1 text-sm font-medium">{g.label}</h3>
            {#if size > FACET_SEARCH_MIN}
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
            <!-- F1-7: while the build-time values stand in (fewer than the live ones), a long group's box already has its final height -->
            <ul class="mt-1.5 flex max-h-60 flex-wrap content-start gap-1.5 overflow-y-auto overscroll-contain p-0.5 {counting && size > FACET_FIRST_PAINT ? 'h-60' : ''}" aria-label={`${g.label} values`}>
              <!-- F1-1: an excluded tag (`-#tag`) is a pressed chip of the Tags group: a click takes the exclusion out of the query -->
              {#if g.key === 'tags'}
                {#each parsed.notTags as t (t)}
                  <li><button type="button" aria-pressed="true" onclick={() => toggleExcluded(t)} data-slot="tag" class="facet-chip" data-excluded>-#{t}<span class="sr-only">{' '}(excluded)</span></button></li>
                {/each}
              {/if}
              {#each listed as f (f.value)}
                <!-- `.facet-chip` (global.css): the kit's tag chip, one class (the first HTML of /crates.html carries these chips) -->
                <!-- the words after the count (" crates", " (counting)") are generated by global.css: hidden, in the accessible name -->
                <li><button type="button" aria-pressed={isOn(g.key, f.value)} onclick={() => toggleFacet(g.key, f.value)} data-slot="tag" class="facet-chip">{facetLabel(g.key, f.value)} <span data-counting={f.count === null ? '' : undefined}>{f.count ?? '…'}</span></button></li>
              {/each}
            </ul>
            {#if shown.length === 0 && facetFilter[g.key].trim() !== ''}
              <p class="text-muted-foreground mt-1 text-xs">No {g.label.toLowerCase()} match “{facetFilter[g.key]}”.</p>
            {:else if Math.max(size, shown.length) > FACET_RENDER_MAX && facetFilter[g.key].trim() === ''}
              <p class="text-muted-foreground mt-1 text-xs" data-facet-more>The {FACET_RENDER_MAX} most used of {Math.max(size, shown.length)}; type in the field to find the others.</p>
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
