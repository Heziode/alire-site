// Worker thread of RenderPool (scripts/lib/readme-render.mts): parses and sanitizes ONE README per message. It lives in its own
// thread so that a hostile document that hangs the parser can be killed after a timeout without taking the build down.
import { parentPort } from 'node:worker_threads';
import { renderJob, type RenderJob } from './readme-render.mts';

parentPort!.on('message', (job: RenderJob) => {
  try {
    parentPort!.postMessage({ html: renderJob(job) });
  } catch (e) {
    parentPort!.postMessage({ error: `${(e as Error)?.name ?? 'Error'}: ${String((e as Error)?.message ?? e).slice(0, 200)}` });
  }
});
parentPort!.postMessage({ ready: true });
