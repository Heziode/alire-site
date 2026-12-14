// Entry module of the header search box, loaded by public/assets/site.js on the FIRST interaction with the plain header
// form (focus, pointerdown, keydown, or the "/" / Cmd+/ / Ctrl+/ shortcut) and by nothing else: reading pages download no
// framework JS and no search index until then. Emitted content-hashed (_astro/header-search.<hash>.js, URL written into the page) by src/integrations/header-search.mjs.
// It replaces the plain GET form with the same CrateSearch island the home page uses (header variant); the text typed
// before the upgrade (with its selection) and the focus move over to the new input. site.js defers the call while an IME composition is active.
import { mount } from 'svelte';
import CrateSearch from '../components/search/CrateSearch.svelte';

export function upgrade(form: HTMLFormElement): void {
  const input = form.querySelector<HTMLInputElement>('input[name="q"]');
  if (!input) throw new Error('header search: no q input in the form');
  const target = document.createElement('div');
  target.className = form.className; // same box in the header row (full width below sm), so the upgrade does not shift the layout
  const props = {
    header: true,
    indexUrl: form.dataset.searchIndex ?? '',
    base: form.dataset.searchBase ?? './',
    action: form.getAttribute('action') ?? 'crates.html',
    initialQuery: input.value,
    initialSelection: [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length] as [number, number],
    autofocus: document.activeElement === input,
    // demo mode only (src/lib/demo.ts, Base.astro): suggestions outside the demo set open on the current site
    ...(form.dataset.demoSite ? { demo: { names: (form.dataset.demoNames ?? '').split(' '), site: form.dataset.demoSite } } : {}),
  };
  form.replaceWith(target);
  mount(CrateSearch, { target, props });
}
