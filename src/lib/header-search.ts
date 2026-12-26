// Entry module of the header search box, loaded by public/assets/site.js on the FIRST interaction with the plain header
// form (focus, pointerdown, keydown, or the "/" / Cmd+/ / Ctrl+/ shortcut) and by nothing else: reading pages download no
// framework JS and no search index until then. Emitted content-hashed (_astro/header-search.<hash>.js, URL written into the page) by src/integrations/header-search.mjs.
// It replaces the plain GET form with the same CrateSearch island the home page uses (header variant), in the form's place: the island's
// own <form> is mounted right before the server form in the same row, and the server form is removed, so no wrapper stays between the
// header row and the box. The island takes the server form's classes (rootClass), its placeholder (site.js has already set the touch
// variant on it) and the server input's box rules; the text typed before the upgrade (with its selection) and the focus move over to the
// new input. site.js defers the call while an IME composition is active.
import { mount } from 'svelte';
import CrateSearch from '../components/search/CrateSearch.svelte';

export function upgrade(form: HTMLFormElement): void {
  const input = form.querySelector<HTMLInputElement>('input[name="q"]');
  if (!input) throw new Error('header search: no q input in the form');
  const row = form.parentElement;
  if (!row) throw new Error('header search: the form has no parent');
  const props = {
    header: true,
    rootClass: form.className,
    placeholder: input.placeholder,
    indexUrl: form.dataset.searchIndex ?? '',
    base: form.dataset.searchBase ?? './',
    action: form.getAttribute('action') ?? 'crates.html',
    initialQuery: input.value,
    initialSelection: [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length] as [number, number],
    autofocus: document.activeElement === input,
    // demo mode only (src/lib/demo.ts, Base.astro): suggestions outside the demo set open on the current site
    ...(form.dataset.demoSite ? { demo: { names: (form.dataset.demoNames ?? '').split(' '), site: form.dataset.demoSite } } : {}),
  };
  mount(CrateSearch, { target: row, anchor: form, props });
  form.remove();
}
