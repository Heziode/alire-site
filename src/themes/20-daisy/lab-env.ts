// Theme 20 · daisyUI lab: build-time helpers of the pages. The lab is on ONLY with the explicit opt-in ALIRE_LAB=1 (the dev server
// started with it, or a built preview with the lab, e.g. for a phone); otherwise the pages render the variants of config.ts only and
// the lab is not emitted at all (D1). No implicit switch: `astro dev` alone, and the test runners, never turn it on.
import config from './config.ts';
import { valueOf, variantAttr } from './layout.ts';

// astro.config.mjs defines __ALIRE_LAB__ from ALIRE_LAB: a constant the build folds, so the lab's modules (imported under LAB only) leave a
// production bundle. A process without that definition (a dev server started before it existed) reads ALIRE_LAB itself.
declare const __ALIRE_LAB__: boolean | undefined;
export const LAB: boolean = typeof __ALIRE_LAB__ === 'boolean' ? __ALIRE_LAB__ : process.env.ALIRE_LAB === '1';

/** The production value of a layout option. */
export const cfgValue = (key: string) => valueOf(config.layout, key);

/** Render this variant? Always in the lab (CSS shows the chosen one), else only when config.ts chose one of `values`. */
export const show = (key: string, ...values: string[]) => LAB || values.includes(cfgValue(key));

/** The attribute that lets the lab's CSS hide this variant until one of `values` is chosen; nothing in production. */
export const variant = (key: string, ...values: string[]): Record<string, string> => (LAB ? { 'data-v': variantAttr(key, values) } : {});

export { config };
