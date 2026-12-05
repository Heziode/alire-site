// Number formatting for the home statistics. Pure, deterministic (locale pinned to 'en'). Erasable TS only.

const COMPACT = new Intl.NumberFormat('en', { notation: 'compact' });

/**
 * Compact count with a "+" when the figure is not exact. Same rule as the prototype, quoted from
 * alire-website/.vitepress/components/StatsDisplay.vue:22-29:
 *
 *     const formatted = new Intl.NumberFormat('en', { notation: 'compact' }).format(value);
 *     const lastChar = formatted.slice(-1);
 *     if (['K', 'M', 'B', 'T'].includes(lastChar) && value % 1000 !== 0) { return `${formatted}+`; }
 *     return formatted;
 *
 * So 999 -> "999", 1000 -> "1K", 1234 -> "1.2K+". The rule is "+" on any non-multiple of 1000 with a suffix, even when
 * ICU rounds (1049 -> "1K+", 999999 -> "1M+"): kept as is; callers show the exact count in a tooltip.
 */
export function compactCount(value: number): string {
  const formatted = COMPACT.format(value);
  return ['K', 'M', 'B', 'T'].includes(formatted.slice(-1)) && value % 1000 !== 0 ? `${formatted}+` : formatted;
}
