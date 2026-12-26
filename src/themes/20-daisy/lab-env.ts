// Theme 20 · daisyUI lab: build-time helpers of the pages. LAB is on under `astro dev` and with ALIRE_LAB=1 (a built preview with the lab,
// e.g. for a phone); off, the pages render the variants of config.ts only and the lab is not emitted at all.
// The gate's unit tests render the real templates through a dev Vite server (import.meta.env.DEV is true there), but they assert the
// production output (D1): a process started by the Node test runner (NODE_TEST_CONTEXT, set for every test file) is not the lab.
import config from './config.ts';
import { valueOf, variantAttr } from './layout.ts';

export const LAB: boolean =
  process.env.ALIRE_LAB === '1' || (import.meta.env.DEV && process.env.NODE_TEST_CONTEXT === undefined);

/** The production value of a layout option. */
export const cfgValue = (key: string) => valueOf(config.layout, key);

/** Render this variant? Always in the lab (CSS shows the chosen one), else only when config.ts chose one of `values`. */
export const show = (key: string, ...values: string[]) => LAB || values.includes(cfgValue(key));

/** The attribute that lets the lab's CSS hide this variant until one of `values` is chosen; nothing in production. */
export const variant = (key: string, ...values: string[]): Record<string, string> => (LAB ? { 'data-v': variantAttr(key, values) } : {});

export { config };
