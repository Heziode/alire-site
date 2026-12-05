// Display form of a ManifestDiff. EVERY text shown on a release page (key names, old/new values, dependency names and
// constraints, nested or raw values) goes through the shared e-mail detector (scripts/lib/emails.mts scanEmails, the one
// the /docs/ renderer and the dist gate use): an address becomes a click-to-reveal part (rot18+reverse+base64, as
// scripts/lib/obfuscate.mts). Exception: people lists (maintainers/authors) are passed as parsed records
// ({name, email_obf}); a NAME may still hold an address ("Contact a@b.org" parses as a name only), so every template
// renders a person's name through toParts (Parts.astro `text`) and puts only maskAttr(name) in screen-reader text.
import { maskEmails, scanEmails } from './emails.mts';
import { encodeEmail, type Maintainer } from './obfuscate.mts';
import { canonicalJson, constraintText, type ManifestDiff } from './manifest-diff.mts';
import type { Dependency } from './deps.mts';

/** Text, or an obfuscated e-mail address (rendered as a "Show email" button). */
export type Part = string | { email_obf: string };

/** Stand-in for an address where no button can go (attribute values, <title>, <meta>, screen-reader text, feed). */
export const EMAIL_HIDDEN = '[email hidden]';
/** `text` with every address (any form the shared detector knows) replaced by EMAIL_HIDDEN. */
export const maskAttr = (text: string): string => maskEmails(text, EMAIL_HIDDEN);
/** True when `text` holds an address in any form (then it must not become a URL or an attribute as is). */
export const hasEmail = (text: string): boolean => scanEmails(text).length > 0;

/** Splits `text` into plain text and obfuscated addresses (one part per address a span stands for). */
export function toParts(text: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const s of scanEmails(text)) {
    if (s.start > last) out.push(text.slice(last, s.start));
    // a span always stands for >= 1 address; if it somehow stands for none, it is still hidden, never printed
    if (s.addrs.length === 0) out.push(EMAIL_HIDDEN);
    s.addrs.forEach((a, i) => { if (i > 0) out.push(' '); out.push({ email_obf: encodeEmail(a) }); });
    last = s.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export interface ChangeView {
  /** The manifest key, as shown. */
  label: Part[];
  /** The key as an HTML attribute value, only when it holds no address (else null). */
  attr: string | null;
  /** maintainers/authors: people lists (names + obfuscated addresses); a name is rendered through toParts (see header). */
  people: { from: Maintainer[]; to: Maintainer[] } | null;
  from: Part[];
  to: Part[];
  /** Length of the shown text (parts count as their obfuscated form: they are short), decides collapsing. */
  length: number;
}
export interface DiffView {
  added: Part[][];
  removed: Part[][];
  changed: ChangeView[];
  dependencies: {
    added: Part[][];
    removed: Part[][];
    changed: { name: Part[]; from: Part[]; to: Part[] }[];
  };
}

const cond = (c?: { on: string; is: string }[]) => (c && c.length ? ` (when ${c.map((x) => `${x.on} = ${x.is}`).join(' and ')})` : '');
const depText = (d: Dependency) => `${d.name}${constraintText(d) ? ` ${constraintText(d)}` : ''}${cond(d.condition)}`;
const plainLen = (p: Part[]) => p.reduce((n, x) => n + (typeof x === 'string' ? x.length : 1), 0);

const labelOf = (key: string) => { const label = toParts(key); return { label, attr: label.length === 1 && typeof label[0] === 'string' ? key : null }; };

export function toView(d: ManifestDiff, peopleKeys: readonly string[]): DiffView {
  return {
    added: d.added.map(toParts),
    removed: d.removed.map(toParts),
    changed: d.changed.map((c) => {
      if (peopleKeys.includes(c.key) && Array.isArray(c.from) && Array.isArray(c.to)) {
        return { ...labelOf(c.key), people: { from: c.from as Maintainer[], to: c.to as Maintainer[] }, from: [], to: [], length: 0 };
      }
      const from = toParts(canonicalJson(c.from)), to = toParts(canonicalJson(c.to));
      return { ...labelOf(c.key), people: null, from, to, length: Math.max(plainLen(from), plainLen(to)) };
    }),
    dependencies: {
      added: d.dependencies.added.map((x) => toParts(depText(x))),
      removed: d.dependencies.removed.map((x) => toParts(depText(x))),
      changed: d.dependencies.changed.map((x) => ({ name: toParts(`${x.name}${cond(x.condition)}`), from: toParts(x.from), to: toParts(x.to) })),
    },
  };
}

export const isEmptyView = (v: DiffView): boolean =>
  v.added.length + v.removed.length + v.changed.length + v.dependencies.added.length + v.dependencies.removed.length + v.dependencies.changed.length === 0;

