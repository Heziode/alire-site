<!-- Kit H-A `CrateCard`: ONE row of a crate list, used by /crates.html (every crate, row = true: a role=row the search island adopts by
     data-name) and by the Explore lists (row = false, same cells). Cells, in the order the table header names them: the crate name (a link,
     it breaks after "_"), the version (a link to its release page) with the release date, the description and the chips, then the direct
     dependents when the list shows them (`dependents`: undefined = no cell, null = an empty cell).
     Chips: `#tag` is a pill that filters the list on the tag; `@login` is an outlined pill with a person icon (a maintainer, not a tag).
     Both link to `<rel>crates.html?q=…` (the query of the list page). Styles: src/styles/global.css, ".crate-rows". -->
<script lang="ts">
  import { timeAttrs } from '../../../dates.ts';

  let {
    name,
    href,
    rel,
    offDemo = false,
    version = null,
    releaseHref = null,
    published = null,
    description = null,
    tags = [],
    logins = [],
    dependents = undefined,
    dependentsLabel = false,
    row = true,
  }: {
    name: string;
    /** The crate page (demo mode: the current site for a crate outside the set). */
    href: string;
    /** Root prefix of the page: the chips link to `<rel>crates.html`. */
    rel: string;
    offDemo?: boolean;
    version?: string | null;
    releaseHref?: string | null;
    published?: { iso: string; text: string } | null;
    description?: string | null;
    tags?: string[];
    logins?: string[];
    /** Direct dependents: undefined = no dependents cell; null = an empty cell (the crate has no count). */
    dependents?: number | null;
    /** Explore: the count is written in the row (the cards view of the list labels it from CSS instead). */
    dependentsLabel?: boolean;
    /** The list's rows: role=row and data-name (the island adopts them); Explore: plain list items. */
    row?: boolean;
  } = $props();

  const parts = (n: string) => n.split(/(?<=_)/);
  const chip = (prefix: string, v: string) => `${rel}crates.html?q=${encodeURIComponent(prefix + v)}`;
  const more = $derived(Math.max(tags.length - 5, 0) + Math.max(logins.length - 5, 0));
  const cell = $derived(row ? 'cell' : undefined);
</script>

<li role={row ? 'row' : undefined} data-name={row ? name : undefined}>
  <div role={cell}>
    <a class="crate-name" href={href}>{#each parts(name) as p, i}{#if i > 0}<wbr />{/if}{p}{/each}{#if offDemo}<span class="demo-ext"> → current site</span>{/if}</a>
  </div>
  <div role={cell}>
    {#if version}{#if releaseHref}<a class="crate-version" href={releaseHref}>{version}</a>{:else}<span class="crate-version">{version}</span>{/if}{/if}{#if published}<time {...timeAttrs(published.iso)}>{published.text}</time>{/if}
  </div>
  <div role={cell}>
    {#if description}<p data-user-content>{description}</p>{/if}
    {#if tags.length > 0 || logins.length > 0}
      <div class="chips">
        {#each tags.slice(0, 5) as t}<a data-slot="crate-tag" href={chip('#', t)}>#{t}</a>{/each}
        {#each logins.slice(0, 5) as l}
          <a data-slot="crate-login" href={chip('@', l)}><svg class="size-3.5 shrink-0" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="5.5" r="2.75" fill="currentColor" /><path d="M2.5 14.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5z" fill="currentColor" /></svg>@{l}</a>
        {/each}
        {#if more > 0}
          <details class="inline">
            <summary class="link cursor-pointer">Show {more} more tags and maintainers</summary>
            {#each tags.slice(5) as t}<a data-slot="crate-tag" href={chip('#', t)}>#{t}</a>{/each}
            {#each logins.slice(5) as l}
              <a data-slot="crate-login" href={chip('@', l)}><svg class="size-3.5 shrink-0" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="5.5" r="2.75" fill="currentColor" /><path d="M2.5 14.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5z" fill="currentColor" /></svg>@{l}</a>
            {/each}
          </details>
        {/if}
      </div>
    {/if}
  </div>
  {#if dependents !== undefined}
    <div role={cell} data-meta="dependents" data-one={dependents === 1 ? '' : undefined}>{#if dependents !== null}{dependents}{#if dependentsLabel}<span> {dependents === 1 ? 'direct dependent' : 'direct dependents'}</span>{/if}{/if}</div>
  {/if}
</li>
