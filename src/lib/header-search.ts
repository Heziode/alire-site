// Entry module of the header search box, loaded by public/assets/site.js on the FIRST interaction with the plain header
// form (focus, pointerdown, keydown, or the "/" / Cmd+/ / Ctrl+/ shortcut) and by nothing else: reading pages download no
// framework JS and no search index until then. Emitted at the fixed URL assets/header-search.js by src/integrations/header-search.mjs.
// It replaces the plain GET form with the same CrateSearch island the home page uses (header variant); the text typed
// before the upgrade and the focus move over to the new input.
import { mount } from 'svelte';
import CrateSearch from '../components/search/CrateSearch.svelte';

export function upgrade(form: HTMLFormElement): void {
  const input = form.querySelector<HTMLInputElement>('input[name="q"]');
  if (!input) throw new Error('header search: no q input in the form');
  const target = document.createElement('div');
  const props = {
    header: true,
    indexUrl: form.dataset.searchIndex ?? '',
    base: form.dataset.searchBase ?? './',
    action: form.getAttribute('action') ?? 'search.html',
    initialQuery: input.value,
    autofocus: document.activeElement === input,
  };
  form.replaceWith(target);
  mount(CrateSearch, { target, props });
}
