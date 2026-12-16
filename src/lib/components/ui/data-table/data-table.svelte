<!-- Kit B6-3 `DataTable`: a native table (roles row / cell / columnheader for free) built on the vendored shadcn Table, from columns and
     rows. A cell is text, or { text, href } for a link. Tokens only: --border rules, text-sm, hover fill bg-muted (= --code-bg).
     Example: <DataTable caption="Releases" columns={[{ key: 'v', label: 'Version' }, { key: 'd', label: 'Date', align: 'right' }]}
                         rows={[{ v: { text: '1.2.0', href: '…' }, d: '2026-12-01' }]} /> -->
<script lang="ts">
  import * as Table from '../table/index.ts';
  import { cn } from '../../../utils.ts';

  type Cell = string | number | { text: string; href: string };
  type Column = { key: string; label: string; align?: 'left' | 'right'; mono?: boolean };
  let { columns, rows, caption, class: className }: { columns: Column[]; rows: Record<string, Cell>[]; caption?: string; class?: string } = $props();
  const align = (c: Column) => (c.align === 'right' ? 'text-right' : 'text-left');
</script>

<Table.Root data-slot="data-table" class={className}>
  {#if caption}<Table.Caption>{caption}</Table.Caption>{/if}
  <Table.Header>
    <Table.Row>
      {#each columns as c (c.key)}<Table.Head class={align(c)}>{c.label}</Table.Head>{/each}
    </Table.Row>
  </Table.Header>
  <Table.Body>
    {#each rows as r, i (i)}
      <Table.Row>
        {#each columns as c (c.key)}
          {@const v = r[c.key]}
          <Table.Cell class={cn(align(c), c.mono && 'font-mono')}>
            {#if v !== null && typeof v === 'object'}<a class="link" href={v.href}>{v.text}</a>{:else}{v ?? ''}{/if}
          </Table.Cell>
        {/each}
      </Table.Row>
    {/each}
  </Table.Body>
</Table.Root>
