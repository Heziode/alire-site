<script lang="ts">
  // Theme 20 · daisyUI lab panel (DEV ONLY: pages/Shell.astro mounts it when LAB). Picks the light and dark themes (35 daisyUI built-ins
  // + the Alire themes), edits every daisyUI variable and the lab's type/shadow extensions, switches every layout option of layout.ts,
  // and exports the result as config.ts / CSS. State in localStorage 'dz-lab'; lab/boot.js re-applies it before the first paint.
  // Shortcuts (outside a field): ` panel · [ ] previous/next theme · m light/dark · x swap A/B · r random theme.
  import { onMount } from 'svelte';
  import { THEMES, themeByName, resolvedVars, type ThemeDef } from '../themes';
  import { themeCss, daisyPluginCss, modeVars, type ThemeChoice } from '../theme-css';
  import { LAYOUT_OPTIONS, HOME_SECTIONS, layoutAttrs, type LayoutConfig, type SectionState } from '../layout';
  import config from '../config';
  import { toHex, contrast, readableOn } from './color';

  type Mode = 'light' | 'dark';
  type Overrides = { light: Record<string, string>; dark: Record<string, string>; both: Record<string, string> };
  interface LabState {
    theme: { light: string; dark: string; overrides: Overrides };
    layout: LayoutConfig;
    target: 'auto' | Mode;
    edit: Mode | 'both';
    pair: boolean;
    ab: [ThemeChoice | null, ThemeChoice | null];
  }
  const KEY = 'dz-lab';
  // the reference look of each Alire family (presets/NN-family.json: { label, theme, layout }), one click away in the Themes tab
  const REFS = Object.entries(import.meta.glob<{ default: { label?: string; theme: unknown; layout: unknown } }>('../presets/*.json', { eager: true }))
    .map(([path, m]) => ({ id: path.replace(/^.*\/|\.json$/g, ''), ...m.default }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
  const emptyOverrides = (): Overrides => ({ light: {}, dark: {}, both: {} });
  function fromConfig(): LabState {
    const sections = clone(config.layout.sections) as SectionState[];
    for (const s of HOME_SECTIONS) if (!sections.some((x) => x.id === s.id)) sections.push({ id: s.id, on: false, full: false });
    return {
      theme: { light: config.theme.light, dark: config.theme.dark, overrides: { ...emptyOverrides(), ...clone(config.theme.overrides ?? {}) } as Overrides },
      layout: { values: clone(config.layout.values), sections },
      target: 'auto', edit: 'both', pair: true, ab: [null, null],
    };
  }
  function merge(base: LabState, s: any): LabState {
    return {
      ...base, ...s,
      theme: { ...base.theme, ...(s.theme ?? {}), overrides: { ...emptyOverrides(), ...(s.theme?.overrides ?? {}) } },
      layout: { ...base.layout, ...(s.layout ?? {}), values: { ...base.layout.values, ...(s.layout?.values ?? {}) } },
    };
  }
  function load(): LabState {
    const base = fromConfig();
    // URL shortcuts for tests and links: ?dzpreset=<presets/ id> (theme + layout), ?dztheme=<theme name> (with its pair), ?dzmode=light|dark,
    // ?dzset=<option>:<value>,… (layout options on top of the preset, e.g. dzset=home.heroBleed:on,list.azIndex:top)
    const qs = new URLSearchParams(location.search);
    const pre = REFS.find((p) => p.id === qs.get('dzpreset'));
    const named = qs.get('dztheme') ? THEMES.find((t) => t.name === qs.get('dztheme')) : undefined;
    const set = (qs.get('dzset') ?? '').split(',').map((x) => x.split(':'))
      .filter(([k, v]) => v && LAYOUT_OPTIONS.some((o) => o.key === k && o.options.some((p) => p.value === v)));
    if (pre || named || set.length) {
      let s = pre ? merge(base, clone(pre)) : base;
      if (named) {
        const pair = named.pair ? themeByName(named.pair) : undefined;
        s = { ...s, theme: { ...s.theme, [named.scheme]: named.name, ...(pair ? { [pair.scheme]: pair.name } : {}) } };
      }
      if (set.length) s = merge(s, { layout: { values: Object.fromEntries(set) } });
      return s;
    }
    try {
      const h = location.hash.match(/dzlab=([^&]+)/);
      const raw = h ? decodeURIComponent(escape(atob(h[1]))) : localStorage.getItem(KEY);
      if (raw) return merge(base, JSON.parse(raw));
    } catch { /* fall back to config.ts */ }
    return base;
  }

  let st: LabState = $state(load());
  let open = $state(false);
  let tab = $state<'themes' | 'colors' | 'shape' | 'layout' | 'export'>('themes');
  let mode = $state<Mode>('light');
  let preview = $state<string | null>(null);
  let hoverPreview = $state(true);
  let fSource = $state<'all' | 'alire' | 'daisy'>('all');
  let fScheme = $state<'all' | Mode>('all');
  let q = $state('');
  let importText = $state('');
  let presetName = $state('');
  let presets = $state<Record<string, { theme: LabState['theme']; layout: LayoutConfig }>>({});
  let toast = $state('');

  const list = $derived(THEMES.filter((t) => (fSource === 'all' || t.source === fSource) && (fScheme === 'all' || t.scheme === fScheme) && (!q || `${t.name} ${t.label}`.toLowerCase().includes(q.toLowerCase()))));
  const slotOf = (t: ThemeDef): Mode => (st.target === 'auto' ? t.scheme : st.target);
  const effective = $derived.by((): ThemeChoice => {
    if (!preview) return st.theme;
    const t = themeByName(preview);
    if (!t) return st.theme;
    return { ...st.theme, [slotOf(t)]: t.name };
  });
  const editMode: Mode = $derived(st.edit === 'both' ? mode : st.edit);
  const vars = $derived(modeVars(st.theme)[editMode]);
  const overrideCount = $derived(Object.keys(st.theme.overrides.light).length + Object.keys(st.theme.overrides.dark).length + Object.keys(st.theme.overrides.both).length);

  // ---- apply to the page ----
  function apply(choice: ThemeChoice, layout: LayoutConfig) {
    const d = document.documentElement;
    // `html:root` outranks baked.css (`:root…`) whatever the order of the style elements Vite injects
    const css = themeCss(choice).replaceAll(':root', 'html:root');
    let el = document.getElementById('dz-lab-theme');
    if (!el) { el = document.createElement('style'); el.id = 'dz-lab-theme'; document.head.appendChild(el); }
    el.textContent = css;
    const attrs = layoutAttrs(layout);
    for (const [k, v] of Object.entries(attrs)) d.setAttribute(k, v);
    const order: Record<string, number> = {};
    layout.sections.forEach((s, i) => { order[s.id] = i; d.style.setProperty(`--o-${s.id}`, String(i)); });
    const skins = { light: themeByName(choice.light)?.skin ?? '', dark: themeByName(choice.dark)?.skin ?? '' };
    const boot = { css, attrs, skins, order };
    (window as any).__dzBoot?.(boot);
    // S3-4: the home blocks in the DOM in this order (tab order = visual order), and the first pair marked (home.pairRatio)
    (window as any).__dzArrange?.();
    return boot;
  }
  $effect(() => {
    const snapshot = JSON.stringify(st);
    const boot = apply(effective, st.layout);
    try {
      localStorage.setItem(KEY, snapshot);
      if (!preview) localStorage.setItem('dz-lab-boot', JSON.stringify(boot));
    } catch { /* storage full or blocked */ }
  });

  function setMode(m: Mode) {
    const d = document.documentElement;
    d.setAttribute('data-theme', m);
    d.setAttribute('data-theme-pref', m);
    try { localStorage.setItem('alire-theme', m); } catch { /* ignore */ }
    mode = m;
  }
  function assign(t: ThemeDef) {
    const s = slotOf(t);
    st.theme[s] = t.name;
    if (st.pair && t.pair && st.target === 'auto') {
      const p = themeByName(t.pair);
      if (p) st.theme[p.scheme] = p.name;
    }
    preview = null;
    setMode(s);
  }
  function cycle(step: number) {
    const cur = st.theme[mode];
    const pool = list.filter((t) => st.target !== 'auto' || t.scheme === mode);
    if (!pool.length) return;
    const i = pool.findIndex((t) => t.name === cur);
    assign(pool[(i + step + pool.length) % pool.length]);
  }
  function random() { if (list.length) assign(list[Math.floor(Math.random() * list.length)]); }
  function flash(msg: string) { toast = msg; setTimeout(() => (toast = ''), 1600); }

  // ---- variable edits ----
  function setVar(k: string, v: string) { st.theme.overrides[st.edit][k] = v; }
  function resetVar(k: string) { delete st.theme.overrides[st.edit][k]; }
  const isOver = (k: string) => k in st.theme.overrides[st.edit];
  const COLOR_GROUPS = ['base', 'primary', 'secondary', 'accent', 'neutral', 'info', 'success', 'warning', 'error'];
  const PAIRS: [string, string, string][] = [
    ['Text on base-100', '--color-base-content', '--color-base-100'], ['Text on base-200', '--color-base-content', '--color-base-200'],
    ['Text on base-300', '--color-base-content', '--color-base-300'], ['Primary as text', '--color-primary', '--color-base-100'],
    ...['primary', 'secondary', 'accent', 'neutral', 'info', 'success', 'warning', 'error'].map((c) => [`${c}-content on ${c}`, `--color-${c}-content`, `--color-${c}`] as [string, string, string]),
  ];
  const FONTS: [string, string][] = [
    ['Schibsted Grotesk', '"Schibsted Grotesk", ui-sans-serif, system-ui, sans-serif'],
    ['Archivo', '"Archivo", ui-sans-serif, "Helvetica Neue", Arial, sans-serif'],
    ['Libre Franklin', '"Libre Franklin", ui-sans-serif, Arial, sans-serif'],
    ['Barlow', '"Barlow", ui-sans-serif, system-ui, sans-serif'],
    ['Jost', '"Jost", ui-sans-serif, system-ui, sans-serif'],
    ['Source Sans 3', '"Source Sans 3", ui-sans-serif, system-ui, sans-serif'],
    ['Source Serif 4', '"Source Serif 4", Georgia, serif'],
    ['Doto (display)', '"Doto", ui-monospace, monospace'],
    ['System sans', 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'],
    ['Georgia serif', 'Georgia, "Iowan Old Style", Charter, Cambria, serif'],
    ['JetBrains Mono', '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'],
    ['IBM Plex Mono', '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace'],
    ['Courier Prime', '"Courier Prime", "Courier New", monospace'],
    ['System mono', 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'],
  ];
  const fontLabel = (stack: string) => FONTS.find(([, s]) => s === stack)?.[0] ?? 'theme font';
  const SHADOWS: [string, string][] = [
    ['None', 'none'], ['Soft', '0 1px 2px rgb(0 0 0 / .06), 0 8px 24px -12px rgb(0 0 0 / .28)'],
    ['Hard 3px', '3px 3px 0 var(--dz-rule)'], ['Hard 6px', '6px 6px 0 var(--dz-rule)'], ['Glow', '0 0 0 3px color-mix(in oklab, var(--color-primary) 35%, transparent)'],
  ];

  // ---- layout ----
  function moveSection(i: number, d: number) {
    const s = st.layout.sections; const j = i + d;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const sectionLabel = (id: string) => HOME_SECTIONS.find((s) => s.id === id)?.label ?? id;
  const valueOfOpt = (key: string, first: string) => st.layout.values[key] ?? first;

  // ---- export / import / presets ----
  const exportConfig = $derived(`const config: DaisyConfig = ${JSON.stringify({ theme: st.theme, layout: st.layout }, null, 2)};`);
  const exportCss = $derived(themeCss(st.theme));
  const exportPlugin = $derived(daisyPluginCss(st.theme));
  async function copy(text: string, what: string) { try { await navigator.clipboard.writeText(text); flash(`${what} copied`); } catch { flash('Clipboard refused'); } }
  function shareUrl() {
    const data = btoa(unescape(encodeURIComponent(JSON.stringify({ theme: st.theme, layout: st.layout }))));
    copy(`${location.origin}${location.pathname}#dzlab=${data}`, 'Share link');
  }
  function doImport() {
    try {
      const text = importText.trim().replace(/^[^{]*/, '').replace(/;\s*$/, '');
      st = merge(st, JSON.parse(text));
      flash('Imported');
    } catch { flash('Not valid JSON'); }
  }
  function savePreset() {
    const n = presetName.trim();
    if (!n) return;
    presets[n] = clone({ theme: st.theme, layout: st.layout });
    localStorage.setItem('dz-lab-presets', JSON.stringify(presets));
    flash(`Preset “${n}” saved`); presetName = '';
  }
  function loadPreset(n: string) { const p = presets[n]; if (p) { st = merge(st, clone(p)); flash(`Preset “${n}”`); } }
  function deletePreset(n: string) { delete presets[n]; localStorage.setItem('dz-lab-presets', JSON.stringify(presets)); }
  function resetAll() { st = fromConfig(); preview = null; flash('Back to config.ts'); }
  function pinAB(i: 0 | 1) { st.ab[i] = clone(st.theme); flash(`Pinned as ${i ? 'B' : 'A'}`); }
  function swapAB() {
    const [a, b] = st.ab;
    if (!a || !b) { flash('Pin A and B first'); return; }
    const isA = st.theme.light === a.light && st.theme.dark === a.dark && JSON.stringify(st.theme.overrides) === JSON.stringify(a.overrides);
    st.theme = clone(isA ? b : a) as LabState['theme']; flash(isA ? 'B' : 'A');
  }

  onMount(() => {
    const d = document.documentElement;
    mode = d.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const qm = new URLSearchParams(location.search).get('dzmode');
    if (qm === 'light' || qm === 'dark') setMode(qm);
    const mo = new MutationObserver(() => { mode = d.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; });
    mo.observe(d, { attributes: true, attributeFilter: ['data-theme'] });
    try { presets = JSON.parse(localStorage.getItem('dz-lab-presets') || '{}'); } catch { presets = {}; }
    try { open = sessionStorage.getItem('dz-lab-open') === '1'; } catch { /* ignore */ }
    if (location.hash.includes('dzlab=')) history.replaceState(null, '', location.pathname + location.search);
    const onKey = (e: KeyboardEvent) => {
      // the panel is in a shadow root: there e.target is its host; the field typed in is the first node of the composed path
      const t = e.composedPath()[0] as HTMLElement | null;
      if (t && t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '`') { open = !open; e.preventDefault(); }
      else if (e.key === ']') cycle(1);
      else if (e.key === '[') cycle(-1);
      else if (e.key === 'm') setMode(mode === 'dark' ? 'light' : 'dark');
      else if (e.key === 'x') swapAB();
      else if (e.key === 'r' && open) random();
    };
    addEventListener('keydown', onKey);
    return () => { mo.disconnect(); removeEventListener('keydown', onKey); };
  });
  // docked: on a wide screen the page shrinks beside the panel instead of being covered by it
  let dock = $state(true);
  $effect(() => {
    document.documentElement.classList.toggle('dzlab-docked', open && dock);
    try { sessionStorage.setItem('dz-lab-open', open ? '1' : '0'); } catch { /* ignore */ }
  });

  const sw = (t: ThemeDef) => resolvedVars(t);
  const ratioBadge = (r: number | null) => (r === null ? 'badge-ghost' : r >= 7 ? 'badge-success' : r >= 4.5 ? 'badge-info' : r >= 3 ? 'badge-warning' : 'badge-error');
  const TABS: [typeof tab, string][] = [['themes', 'Themes'], ['colors', 'Colours'], ['shape', 'Shape & type'], ['layout', 'Layout'], ['export', 'Export']];
</script>

<button type="button" class="dzlab-fab btn btn-circle btn-primary btn-lg" aria-expanded={open} aria-controls="dzlab-panel" title="daisyUI lab ( ` )" onclick={() => (open = !open)}>
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A5.7 5.7 0 0 0 22 9.7C22 5.4 17.5 2 12 2z"/></svg>
  <span class="sr-only">daisyUI lab</span>
</button>

{#if open}
<aside id="dzlab-panel" class="dzlab" aria-label="daisyUI lab">
  <header class="dzlab-head">
    <div class="flex items-center gap-2">
      <strong class="text-base">daisyUI lab</strong>
      <span class="badge badge-sm badge-soft">dev only</span>
      {#if overrideCount}<span class="badge badge-sm badge-warning" title="Variables edited on top of the themes">{overrideCount} edits</span>{/if}
    </div>
    <div class="flex items-center gap-1">
      <div class="join">
        <button class="btn btn-xs join-item" class:btn-active={mode === 'light'} onclick={() => setMode('light')}>Light</button>
        <button class="btn btn-xs join-item" class:btn-active={mode === 'dark'} onclick={() => setMode('dark')}>Dark</button>
      </div>
      <button class="btn btn-ghost btn-xs" class:btn-active={dock} title="Shrink the page beside the panel (wide screens)" onclick={() => (dock = !dock)}>Dock</button>
      <button class="btn btn-ghost btn-xs btn-square" aria-label="Close the lab" onclick={() => (open = false)}>✕</button>
    </div>
  </header>
  <div class="dzlab-current">
    <span>Light: <b>{themeByName(st.theme.light)?.label}</b></span>
    <span>Dark: <b>{themeByName(st.theme.dark)?.label}</b></span>
  </div>
  <div role="tablist" class="tabs tabs-box tabs-xs dzlab-tabs">
    {#each TABS as [id, label]}
      <button role="tab" class="tab" class:tab-active={tab === id} aria-selected={tab === id} onclick={() => (tab = id)}>{label}</button>
    {/each}
  </div>

  <div class="dzlab-body">
    {#if tab === 'themes'}
      <div class="grid gap-2">
        {#if REFS.length}
          <div class="flex flex-wrap items-center gap-1 text-xs">
            <span class="opacity-70" title="Theme + layout that reproduce the family's reference site">Reference looks:</span>
            {#each REFS as p (p.id)}<button class="btn btn-xs" onclick={() => { st = merge(st, clone(p)); preview = null; flash(`${p.label ?? p.id}: theme + layout`); }}>{p.label ?? p.id}</button>{/each}
          </div>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
          <label class="input input-xs grow"><span class="opacity-60">Search</span><input type="search" bind:value={q} placeholder="name…" /></label>
          <button class="btn btn-xs" onclick={random} title="Random theme (r)">Random</button>
        </div>
        <div class="flex flex-wrap gap-2 text-xs">
          <div class="join">
            {#each [['all', 'All'], ['alire', 'Alire'], ['daisy', 'daisyUI']] as [v, l]}<button class="btn btn-xs join-item" class:btn-active={fSource === v} onclick={() => (fSource = v as typeof fSource)}>{l}</button>{/each}
          </div>
          <div class="join">
            {#each [['all', 'Any'], ['light', 'Light'], ['dark', 'Dark']] as [v, l]}<button class="btn btn-xs join-item" class:btn-active={fScheme === v} onclick={() => (fScheme = v as typeof fScheme)}>{l}</button>{/each}
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span class="opacity-70">Click assigns to</span>
          <select class="select select-xs w-auto" bind:value={st.target}>
            <option value="auto">its own scheme</option><option value="light">the light slot</option><option value="dark">the dark slot</option>
          </select>
          <label class="label cursor-pointer gap-1"><input type="checkbox" class="toggle toggle-xs" bind:checked={st.pair} /> pair Alire light/dark</label>
          <label class="label cursor-pointer gap-1"><input type="checkbox" class="toggle toggle-xs" bind:checked={hoverPreview} /> preview on hover</label>
        </div>
        <div class="flex flex-wrap items-center gap-1 text-xs">
          <span class="opacity-70">A/B:</span>
          <button class="btn btn-xs" onclick={() => pinAB(0)}>Pin A{st.ab[0] ? ' ✓' : ''}</button>
          <button class="btn btn-xs" onclick={() => pinAB(1)}>Pin B{st.ab[1] ? ' ✓' : ''}</button>
          <button class="btn btn-xs btn-primary" onclick={swapAB}>Swap (x)</button>
          <span class="ml-auto opacity-60">[ ] cycle · m mode</span>
        </div>
      </div>
      <ul class="dzlab-grid" onmouseleave={() => (preview = null)}>
        {#each list as t (t.name)}
          {@const v = sw(t)}
          <li>
            <button class="dzlab-swatch" class:is-sel={st.theme.light === t.name || st.theme.dark === t.name}
              style={`background:${v['--color-base-100']};color:${v['--color-base-content']};border-radius:${v['--radius-box']};font-family:${v['--dz-font-sans']}`}
              onclick={() => assign(t)} onmouseenter={() => { if (hoverPreview) preview = t.name; }} onfocus={() => { if (hoverPreview) preview = t.name; }}
              title={`${t.label} · ${t.scheme} · ${t.source}`}>
              <span class="dzlab-swatch-name">{t.label}{#if t.source === 'alire'}<span class="dzlab-tag">alire</span>{/if}</span>
              <span class="dzlab-dots">
                {#each ['primary', 'secondary', 'accent', 'neutral'] as c}<span style={`background:${v[`--color-${c}`]};color:${v[`--color-${c}-content`]}`}>A</span>{/each}
              </span>
              <span class="dzlab-slot">{st.theme.light === t.name ? '☀ light ' : ''}{st.theme.dark === t.name ? '☾ dark' : ''}</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else if tab === 'colors' || tab === 'shape'}
      <div class="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <span class="opacity-70">Edit</span>
        <div class="join">
          {#each [['both', 'Both modes'], ['light', 'Light'], ['dark', 'Dark']] as [v, l]}<button class="btn btn-xs join-item" class:btn-active={st.edit === v} onclick={() => (st.edit = v as LabState['edit'])}>{l}</button>{/each}
        </div>
        <span class="opacity-60">showing {editMode}: {themeByName(st.theme[editMode])?.label}</span>
        {#if overrideCount}<button class="btn btn-xs btn-ghost ml-auto" onclick={() => (st.theme.overrides = emptyOverrides())}>Clear all edits</button>{/if}
      </div>
      {#if tab === 'colors'}
        <div class="grid gap-1.5">
          {#each COLOR_GROUPS as g}
            {@const main = g === 'base' ? '--color-base-100' : `--color-${g}`}
            {@const content = `--color-${g}-content`}
            <div class="dzlab-color-row">
              <span class="w-16 text-xs font-semibold">{g}</span>
              {#each (g === 'base' ? ['--color-base-100', '--color-base-200', '--color-base-300', '--color-base-content'] : [main, content]) as k}
                <label class="dzlab-color" class:is-over={isOver(k)} title={`${k}: ${vars[k]}`}>
                  <input type="color" value={toHex(vars[k])} oninput={(e) => setVar(k, (e.target as HTMLInputElement).value)} />
                  <span class="text-[10px]">{k.replace('--color-', '').replace(`${g}-`, '')}</span>
                  {#if isOver(k)}<button class="dzlab-x" aria-label={`Reset ${k}`} onclick={(e) => { e.preventDefault(); resetVar(k); }}>×</button>{/if}
                </label>
              {/each}
              {#if g !== 'base'}
                {@const r = contrast(vars[content], vars[main])}
                <span class={`badge badge-xs ${ratioBadge(r)}`} title="Contrast of the content colour on its colour">{r ? r.toFixed(1) : '?'}</span>
                <button class="btn btn-ghost btn-xs" title="Content colour: black or white, whichever reads better" onclick={() => setVar(content, readableOn(vars[main]))}>auto</button>
              {/if}
            </div>
          {/each}
          <div class="dzlab-color-row">
            <span class="w-16 text-xs font-semibold">rules</span>
            <label class="dzlab-color" class:is-over={isOver('--dz-rule')}>
              <input type="color" value={toHex(vars['--dz-rule'].includes('var(') ? vars['--color-base-300'] : vars['--dz-rule'])} oninput={(e) => setVar('--dz-rule', (e.target as HTMLInputElement).value)} />
              <span class="text-[10px]">frames &amp; borders</span>
            </label>
          </div>
        </div>
        <h3 class="dzlab-h3">Contrast (WCAG)</h3>
        <ul class="grid gap-1 text-xs">
          {#each PAIRS as [label, fg, bg]}
            {@const r = contrast(vars[fg], vars[bg])}
            <li class="flex items-center justify-between gap-2 rounded px-2 py-1" style={`background:${vars[bg]};color:${vars[fg]}`}>
              <span>{label}</span><span class={`badge badge-xs ${ratioBadge(r)}`}>{r ? `${r.toFixed(2)}:1 ${r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : 'fail'}` : '?'}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="grid gap-3 text-sm">
          {#each [['--radius-box', 'Box radius (cards, modals)'], ['--radius-field', 'Field radius (buttons, inputs, tabs)'], ['--radius-selector', 'Selector radius (badges, toggles)']] as [k, l]}
            <div>
              <div class="flex justify-between text-xs"><span class:font-bold={isOver(k)}>{l}</span><code>{vars[k]}</code></div>
              <div class="join mt-1">{#each ['0rem', '0.25rem', '0.5rem', '1rem', '2rem'] as v}<button class="btn btn-xs join-item" class:btn-active={vars[k] === v} onclick={() => setVar(k, v)}>{v.replace('rem', '')}</button>{/each}</div>
              <input type="range" class="range range-xs mt-1" min="0" max="2" step="0.0625" value={parseFloat(vars[k]) || 0} oninput={(e) => setVar(k, `${(e.target as HTMLInputElement).value}rem`)} aria-label={l} />
            </div>
          {/each}
          <div class="grid grid-cols-2 gap-2">
            {#each [['--size-field', 'Field size'], ['--size-selector', 'Selector size']] as [k, l]}
              <label class="text-xs">{l}<select class="select select-xs mt-1 w-full" value={vars[k]} onchange={(e) => setVar(k, (e.target as HTMLSelectElement).value)}>
                {#each ['0.1875rem', '0.21875rem', '0.25rem', '0.28125rem', '0.3125rem'] as v}<option value={v}>{v}</option>{/each}
              </select></label>
            {/each}
            <label class="text-xs">Border width<select class="select select-xs mt-1 w-full" value={vars['--border']} onchange={(e) => setVar('--border', (e.target as HTMLSelectElement).value)}>
              {#each ['0.5px', '1px', '1.5px', '2px', '3px', '4px'] as v}<option value={v}>{v}</option>{/each}
            </select></label>
            <div class="flex flex-col justify-end gap-1 text-xs">
              <label class="label cursor-pointer justify-start gap-2"><input type="checkbox" class="toggle toggle-xs" checked={vars['--depth'] === '1'} onchange={(e) => setVar('--depth', (e.target as HTMLInputElement).checked ? '1' : '0')} /> Depth</label>
              <label class="label cursor-pointer justify-start gap-2"><input type="checkbox" class="toggle toggle-xs" checked={vars['--noise'] === '1'} onchange={(e) => setVar('--noise', (e.target as HTMLInputElement).checked ? '1' : '0')} /> Noise</label>
            </div>
          </div>
          <h3 class="dzlab-h3">Type</h3>
          {#each [['--dz-font-sans', 'Body'], ['--dz-font-heading', 'Headings'], ['--dz-font-mono', 'Code']] as [k, l]}
            <label class="text-xs">{l} <span class="opacity-60">({fontLabel(vars[k])})</span>
              <select class="select select-xs mt-1 w-full" value={vars[k]} onchange={(e) => setVar(k, (e.target as HTMLSelectElement).value)} style={`font-family:${vars[k]}`}>
                {#if !FONTS.some(([, s]) => s === vars[k])}<option value={vars[k]}>Theme font</option>{/if}
                {#each FONTS as [n, s]}<option value={s} style={`font-family:${s}`}>{n}</option>{/each}
              </select>
            </label>
          {/each}
          <div class="grid grid-cols-2 gap-2 text-xs">
            <label>Heading weight <code>{vars['--dz-heading-weight']}</code><input type="range" class="range range-xs" min="400" max="900" step="100" value={vars['--dz-heading-weight']} oninput={(e) => setVar('--dz-heading-weight', (e.target as HTMLInputElement).value)} /></label>
            <label>Tracking <code>{vars['--dz-heading-tracking']}</code><input type="range" class="range range-xs" min="-0.06" max="0.06" step="0.005" value={parseFloat(vars['--dz-heading-tracking'])} oninput={(e) => setVar('--dz-heading-tracking', `${(e.target as HTMLInputElement).value}em`)} /></label>
            <label>Text scale <code>{vars['--dz-font-scale']}</code><input type="range" class="range range-xs" min="0.875" max="1.2" step="0.025" value={vars['--dz-font-scale']} oninput={(e) => setVar('--dz-font-scale', (e.target as HTMLInputElement).value)} /></label>
            <label>Headings case<select class="select select-xs mt-1 w-full" value={vars['--dz-heading-case']} onchange={(e) => setVar('--dz-heading-case', (e.target as HTMLSelectElement).value)}><option value="none">As written</option><option value="uppercase">UPPERCASE</option><option value="lowercase">lowercase</option></select></label>
          </div>
          <h3 class="dzlab-h3">Shadows</h3>
          {#each [['--dz-shadow', 'Cards at rest'], ['--dz-shadow-press', 'Pressable on hover']] as [k, l]}
            <div class="text-xs">{l}<div class="join mt-1 flex-wrap">{#each SHADOWS as [n, v]}<button class="btn btn-xs join-item" class:btn-active={vars[k] === v} onclick={() => setVar(k, v)}>{n}</button>{/each}</div></div>
          {/each}
        </div>
      {/if}
    {:else if tab === 'layout'}
      {#each [['global', 'Whole site'], ['home', 'Home page'], ['crate', 'Crate pages'], ['list', 'Crates list']] as [g, title]}
        <h3 class="dzlab-h3">{title}</h3>
        <div class="grid gap-2">
          {#each LAYOUT_OPTIONS.filter((o) => o.group === g) as opt (opt.key)}
            <div class="text-xs">
              <span class="flex justify-between"><span class="font-semibold">{opt.label}</span>{#if opt.help}<span class="opacity-60" title={opt.help}>ⓘ</span>{/if}</span>
              {#if opt.options.length <= 4}
                <div class="join mt-1 flex w-full">
                  {#each opt.options as o}<button type="button" class="btn btn-xs join-item flex-1 px-1" class:btn-active={valueOfOpt(opt.key, opt.options[0].value) === o.value} title={o.label} onclick={() => (st.layout.values[opt.key] = o.value)}>{o.label.length > 14 ? o.value : o.label}</button>{/each}
                </div>
              {:else}
                <select class="select select-xs mt-1 w-full" aria-label={opt.label} value={valueOfOpt(opt.key, opt.options[0].value)} onchange={(e) => (st.layout.values[opt.key] = (e.target as HTMLSelectElement).value)}>
                  {#each opt.options as o}<option value={o.value}>{o.label}</option>{/each}
                </select>
              {/if}
            </div>
          {/each}
        </div>
        {#if g === 'home'}
          <h3 class="dzlab-h3">Home blocks <span class="font-normal opacity-60">order · on · full width</span></h3>
          <ul class="grid gap-1">
            {#each st.layout.sections as s, i (s.id)}
              <li class="dzlab-sec" class:opacity-50={!s.on}>
                <input type="checkbox" class="checkbox checkbox-xs" bind:checked={s.on} aria-label={`Show ${sectionLabel(s.id)}`} />
                <span class="grow text-xs">{sectionLabel(s.id)}</span>
                <label class="label cursor-pointer gap-1 text-[10px]"><input type="checkbox" class="toggle toggle-xs" bind:checked={s.full} /> full</label>
                <button class="btn btn-ghost btn-xs btn-square" aria-label="Move up" disabled={i === 0} onclick={() => moveSection(i, -1)}>↑</button>
                <button class="btn btn-ghost btn-xs btn-square" aria-label="Move down" disabled={i === st.layout.sections.length - 1} onclick={() => moveSection(i, 1)}>↓</button>
              </li>
            {/each}
          </ul>
        {/if}
      {/each}
    {:else}
      <div class="grid gap-3 text-xs">
        <div class="flex flex-wrap gap-2">
          <button class="btn btn-xs btn-primary" onclick={() => copy(exportConfig, 'config.ts')}>Copy config.ts</button>
          <button class="btn btn-xs" onclick={() => copy(exportCss, 'Page CSS')}>Copy page CSS</button>
          <button class="btn btn-xs" onclick={() => copy(exportPlugin, 'daisyUI theme CSS')}>Copy @plugin "daisyui/theme"</button>
          <button class="btn btn-xs" onclick={shareUrl}>Copy share link</button>
        </div>
        <p class="opacity-70">Production look: paste into <code>src/themes/20-daisy/config.ts</code>, then run <code>node src/themes/20-daisy/bake.mjs</code>.</p>
        <textarea class="textarea textarea-xs h-40 w-full font-mono" readonly value={exportConfig} aria-label="config.ts"></textarea>
        <h3 class="dzlab-h3">Import</h3>
        <textarea class="textarea textarea-xs h-20 w-full font-mono" placeholder="Paste a config (JSON or the config.ts object)" bind:value={importText} aria-label="Config to import"></textarea>
        <button class="btn btn-xs w-fit" onclick={doImport}>Import</button>
        <h3 class="dzlab-h3">Presets</h3>
        <div class="join"><input class="input input-xs join-item" placeholder="preset name" bind:value={presetName} aria-label="Preset name" /><button class="btn btn-xs join-item" onclick={savePreset}>Save</button></div>
        <ul class="grid gap-1">
          {#each Object.keys(presets) as n}
            <li class="flex items-center gap-2"><button class="btn btn-xs btn-ghost grow justify-start" onclick={() => loadPreset(n)}>{n}</button><button class="btn btn-xs btn-ghost" aria-label={`Delete ${n}`} onclick={() => deletePreset(n)}>✕</button></li>
          {:else}<li class="opacity-60">No preset yet.</li>{/each}
        </ul>
        <button class="btn btn-xs btn-outline btn-error w-fit" onclick={resetAll}>Reset to config.ts</button>
      </div>
    {/if}
  </div>
  {#if toast}<div class="toast toast-bottom toast-start z-[80]"><div class="alert alert-info py-1 text-xs">{toast}</div></div>{/if}
</aside>
{/if}

