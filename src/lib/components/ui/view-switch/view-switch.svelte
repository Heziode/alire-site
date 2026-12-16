<!-- Kit B7-2 d `ViewSwitch`: a segmented control (Cards | Table) made of native radios, so it works without JS and its state is announced
     ("Cards, radio button, checked, 1 of 2" in the group named by `legend`). The radio dot is not drawn: each radio covers its segment, the
     checked segment takes the pressed fill (--active-bg) and its indicator, the keyboard focus an inner ring (global.css, "ViewSwitch").
     A joined group (`data-joined`): the frame takes --radius and clips the segments. `name` groups the radios; the page's CSS reads the
     checked value (the socle's list: `.crate-results:has(input[value="table"]:checked)`).
     Example: <ViewSwitch name="crates-view" legend="View" options={[{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} value="cards" /> -->
<script lang="ts">
  import { cn } from '../../../utils.ts';

  let {
    name,
    legend = 'View',
    options,
    value,
    class: className = undefined,
    ...restProps
  }: {
    name: string;
    legend?: string;
    options: { value: string; label: string }[];
    value: string;
    class?: string;
    [key: string]: unknown;
  } = $props();
</script>

<fieldset data-slot="view-switch" class={cn(className)} {...restProps}>
  <legend>{legend}</legend>
  <span data-slot="view-switch-group" data-joined>{#each options as o (o.value)}<label><input type="radio" {name} value={o.value} checked={o.value === value} />{o.label}</label>{/each}</span>
</fieldset>
