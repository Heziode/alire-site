// README bytes -> sanitized HTML, in a worker thread with a timeout. The parser and the sanitizer are the ones of
// src/lib/markdown.ts (remark, rehype-raw, rehype-sanitize); this file only adds the isolation.
import { Worker } from 'node:worker_threads';
import { sortedCounts } from '../../src/lib/highlight.ts';
import { renderReadmeMarkdown, renderReadmeText } from '../../src/lib/markdown.ts';

/** Largest HTML a single README may produce (the source is capped at 512 KB; a pathological table could multiply it). */
export const HTML_MAX_BYTES = 2 * 1024 * 1024;
export const RENDER_TIMEOUT_MS = 5000;

export interface RenderJob {
  text: string;
  /** 'markdown' for .md/.markdown; anything else is shown as escaped preformatted text */
  kind: 'markdown' | 'text';
  /** pinned-commit blob URL prefix, ending with "/" (relative links and images are resolved under it) */
  base: string;
  /** the forge's raw-file prefix at the pinned commit (relative images are rewritten under it), or null: they stay links */
  imageBase?: string | null;
}
/** `unknownLanguages`: count per code-fence language without a grammar (those blocks stay plain), sorted by id. */
export type RenderResult = { html: string; unknownLanguages?: Record<string, number> } | { error: string };

/** Synchronous render (also what the worker runs). Throws on parser/stack errors; callers treat that as `sanitizer_rejected`. */
export function renderJob(job: RenderJob): { html: string; unknownLanguages: Record<string, number> } {
  if (job.text.includes('\u0000')) throw new Error('binary content (NUL byte)');
  const unknown = new Map<string, number>();
  const html = job.kind === 'markdown' ? renderReadmeMarkdown(job.text, job.base, job.imageBase ?? null, unknown) : renderReadmeText(job.text);
  if (Buffer.byteLength(html) > HTML_MAX_BYTES) throw new Error(`rendered output over ${HTML_MAX_BYTES} bytes`);
  return { html, unknownLanguages: sortedCounts(unknown) };
}

export class RenderPool {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private readonly timeoutMs: number;
  constructor(timeoutMs: number = RENDER_TIMEOUT_MS) { this.timeoutMs = timeoutMs; }

  private start(): Promise<void> {
    const w = new Worker(new URL('./readme-worker.mts', import.meta.url));
    this.worker = w;
    return (this.ready = new Promise<void>((resolve, reject) => {
      w.once('message', () => resolve());
      w.once('error', reject);
      w.once('exit', () => reject(new Error('worker exited before it was ready')));
    }));
  }

  private async kill(): Promise<void> {
    const w = this.worker;
    this.worker = null;
    this.ready = null;
    if (w) await w.terminate();
  }

  /** The timeout covers the render only (not the worker's start). After a timeout or crash the next call starts a fresh worker. */
  async render(job: RenderJob, timeoutMs: number = this.timeoutMs): Promise<RenderResult> {
    try { await (this.ready ?? this.start()); } catch (e) { await this.kill(); return { error: `worker failed to start: ${(e as Error).message}` }; }
    const w = this.worker!;
    const res = await new Promise<RenderResult>((resolve) => {
      const done = (r: RenderResult) => { clearTimeout(timer); w.off('message', onMsg); w.off('error', onErr); w.off('exit', onExit); resolve(r); };
      const onMsg = (m: RenderResult) => done(m);
      const onErr = (e: Error) => done({ error: `worker error: ${e.message}` });
      const onExit = () => done({ error: 'worker exited' });
      const timer = setTimeout(() => done({ error: `timeout after ${timeoutMs} ms` }), timeoutMs);
      w.on('message', onMsg); w.on('error', onErr); w.on('exit', onExit);
      w.postMessage(job);
    });
    if ('error' in res) await this.kill();
    return res;
  }

  async close(): Promise<void> { await this.kill(); }
}
