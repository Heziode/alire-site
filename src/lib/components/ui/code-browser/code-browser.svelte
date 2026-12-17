<!-- Kit F2 `CodeBrowser`: the Code page of a crate (lot F2). Static markup, rendered on the server; the behaviour is
     src/lib/code-browser/mount.ts, loaded by the route /crates/<name>/code.html only (never by the README page). A theme's CrateCode
     template places it where it wants; the route's script mounts every [data-code-browser] of the page.
     Without JS: the provenance sentence and a note with the links to the forge and to the archive ([data-no-js]); the frame is hidden
     ([data-needs-js]). With JS: one frame, a path bar on top (the path, View on <forge>, Download the archive), then the file tree beside
     the panel (side by side when the frame is at least 44 rem wide, stacked below). Rules: src/styles/global.css, "Code browser".
     Props: `crate`, `version` (the latest release), `code` (CrateData.code: source and the compact origins), `base` (root prefix),
     `level` of the heading (2). Example: <CodeBrowser crate={c.name} version={c.version} code={data.code} base={data.base} /> -->
<script lang="ts">
  import { FORGE_LABEL, describeSource, type CodeSource, type CompactOrigin } from '../../../code-browser/source.ts';

  let { crate, version, code, base, level = 2 }: {
    crate: string;
    version: string;
    code: { source: CodeSource; origins: CompactOrigin[] };
    base: string;
    level?: 2 | 3;
  } = $props();
  const src = code.source;
  const label = FORGE_LABEL[src.forge];
  const d = describeSource(src, crate, version);
</script>

<section data-slot="code-browser" data-code-browser data-req="code-browser" data-crate={crate} data-version={version} data-base={base}
  data-origins={JSON.stringify(code.origins)} aria-labelledby="code-title">
  <svelte:element this={`h${level}`} id="code-title" class="text-lg subheading-weight">Source code</svelte:element>
  <p class="mt-1 text-sm [overflow-wrap:anywhere]" data-code-source>{d.line}</p>
  {#if d.note}<p class="mt-1 text-sm text-muted-foreground" data-code-note>{d.note}</p>{/if}
  <p class="mt-4 text-sm" data-no-js data-code-nojs>
    The code browser needs JavaScript: your browser reads the files from {label} itself.
    <a class="link" href={src.webUrl}>View the code on {label}</a> or <a class="link" href={src.downloadUrl}>download the archive</a>.
  </p>
  <div data-needs-js data-slot="code-frame" class="card-frame mt-4">
    <div data-slot="code-head">
      <nav aria-label="File path" data-code-crumbs><ol><li><span aria-current="page">{crate}</span></li></ol></nav>
      <p data-code-actions><a href={src.webUrl} data-code-forge>View on {label}</a><a href={src.downloadUrl} data-code-download>Download the archive</a></p>
    </div>
    <div data-slot="code-body">
      <nav aria-label="Files" data-slot="code-tree" data-code-tree><p class="code-muted">Loading the file list…</p></nav>
      <div data-slot="code-panel">
        <p role="status" aria-live="polite" class="sr-only" data-code-status>Loading the file list from {label}…</p>
        <div data-code-content><p class="code-muted code-pad">Loading the file list from {label}…</p></div>
      </div>
    </div>
  </div>
</section>
