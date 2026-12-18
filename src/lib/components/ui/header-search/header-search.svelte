<!-- Kit B7-1 `HeaderSearch`: the SearchField in suggestion mode, for a page header (CDC G4). A field and its "Search" button JOINED in one
     frame (the focus ring surrounds both), the button ALWAYS visible. Without JS: a GET form to crates.html?q=. With JS: the first focus,
     pointer press or key in it loads the suggestions (public/assets/site.js imports the header-search chunk, src/lib/header-search.ts,
     which mounts the CrateSearch island in its place: the same frame and button, plus the listbox "Crate suggestions"); Enter or the button
     opens crates.html?q=, a suggestion opens its crate.
     Use it as is in a theme's Shell (no marker to copy): <HeaderSearch base={r} />. `base` = the root prefix of the page; `class` sizes the
     box in the header row (full width on a phone; from sm it fills the free width up to --header-search-max). One per page (the "/" shortcut and the upgrade find it).
     Server-rendered only (it reads the demo set of the build): never import it into an island. -->
<script lang="ts">
  import { cn } from '../../../utils.ts';
  import { SearchField } from '../search-field/index.ts';
  import { Input } from '../input/index.ts';
  import { DEMO, DEMO_NAMES, CURRENT_SITE } from '../../../demo.ts';

  let { base, class: className = undefined }: { base: string; class?: string } = $props();
</script>

<form
  role="search"
  method="get"
  action={`${base}crates.html`}
  data-slot="header-search"
  class={cn('flex min-w-0 flex-1 sm:max-w-(--header-search-max)', className)}
  data-search-index={`${base}api/v1/search-minisearch.json`}
  data-search-base={base}
  data-search-module="__HEADER_SEARCH_MODULE__"
  data-demo-names={DEMO_NAMES?.join(' ')}
  data-demo-site={DEMO ? CURRENT_SITE : undefined}
>
  <SearchField class="bg-background h-9 w-full items-center" button="Search" buttonClass="h-full px-3 text-sm" data-js-hides-button="">
    <label for="site-search" class="sr-only">Search crates</label>
    <Input grouped id="site-search" name="q" type="search" placeholder="Search crates ( / )" data-site-search autocomplete="off"
           class="px-3 py-1.5 text-sm md:text-sm" />
  </SearchField>
</form>
