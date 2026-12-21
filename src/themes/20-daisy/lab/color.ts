// Theme 20 · daisyUI lab (browser only): any CSS colour (oklch, hex, rgb, named) to RGB through a 1×1 canvas, hex for <input type=color>,
// WCAG contrast ratio, and the readable content colour (black or white) for a background.
let ctx: CanvasRenderingContext2D | null = null;

export function toRgb(css: string): [number, number, number] | null {
  if (!css || css.includes('var(')) return null;
  ctx ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000';
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

export function toHex(css: string): string {
  const rgb = toRgb(css);
  return rgb ? `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}` : '#000000';
}

const lum = ([r, g, b]: [number, number, number]) => {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

export function contrast(a: string, b: string): number | null {
  const x = toRgb(a), y = toRgb(b);
  if (!x || !y) return null;
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/** Black-ish or white-ish, whichever reads better on `bg`. */
export function readableOn(bg: string): string {
  const w = contrast('#ffffff', bg) ?? 0, k = contrast('#111111', bg) ?? 0;
  return w >= k ? '#ffffff' : '#111111';
}
