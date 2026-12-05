// README bytes -> sanitized HTML, in a worker thread with a timeout. The parser and the sanitizer are the ones of
// src/lib/markdown.ts (remark, raw HTML turned into text, rehype-sanitize); this file only adds the isolation.
import { Worker } from 'node:worker_threads';
import { renderReadmeMarkdownFull, renderReadmeText, type ReadmeImageAsset } from '../../src/lib/markdown.ts';

/** Largest HTML a single README may produce (the source is capped at 512 KB; a pathological table could multiply it). */
export const HTML_MAX_BYTES = 2 * 1024 * 1024;
export const RENDER_TIMEOUT_MS = 5000;

export interface RenderJob {
  text: string;
  /** 'markdown' for .md/.markdown; anything else is shown as escaped preformatted text */
  kind: 'markdown' | 'text';
  /** pinned-commit blob URL prefix, ending with "/" (relative links and images are resolved under it) */
  base: string;
  /** self-hosted copies of relative images, keyed by pinned URL (markdown only); the others stay links */
  images?: Record<string, ReadmeImageAsset>;
}
/** `refs`: the pinned image URLs the document references (document order, once each; empty for plain text). */
export type RenderResult = { html: string; refs?: string[] } | { error: string };

/** Synchronous render (also what the worker runs). Throws on parser/stack errors; callers treat that as `sanitizer_rejected`. */
export function renderJobFull(job: RenderJob): { html: string; refs: string[] } {
  if (job.text.includes('\u0000')) throw new Error('binary content (NUL byte)');
  const r = job.kind === 'markdown' ? renderReadmeMarkdownFull(job.text, job.base, job.images) : { html: renderReadmeText(job.text), refs: [] };
  if (Buffer.byteLength(r.html) > HTML_MAX_BYTES) throw new Error(`rendered output over ${HTML_MAX_BYTES} bytes`);
  return r;
}
export const renderJob = (job: RenderJob): string => renderJobFull(job).html;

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
