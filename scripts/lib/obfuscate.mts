// Anti-harvesting friction (NOT security). encode: reverse (code points) -> base64(UTF-8) -> rot18.
// rot18 = rot13 on ASCII letters + rot5 on digits; base64 '+/=' pass through. rot18 is self-inverse.

import { scanEmails } from './emails.mts';

function rot18(s: string): string {
  return s.replace(/[A-Za-z0-9]/g, (ch) => {
    const c = ch.charCodeAt(0);
    if (c >= 48 && c <= 57) return String.fromCharCode(48 + ((c - 48 + 5) % 10));
    const base = c >= 97 ? 97 : 65;
    return String.fromCharCode(base + ((c - base + 13) % 26));
  });
}

export function encodeEmail(addr: string): string {
  return rot18(Buffer.from([...addr].reverse().join(''), 'utf8').toString('base64'));
}

/** Inverse of encodeEmail; returns null on invalid input, never throws. */
export function decodeEmail(obf: string): string | null {
  try {
    if (typeof obf !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(obf)) return null;
    const bytes = Buffer.from(rot18(obf), 'base64');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return [...text].reverse().join('');
  } catch {
    return null;
  }
}

export interface Maintainer {
  name: string | null;
  email_obf: string | null;
}

/**
 * An address embedded in a NAME ("Contact a@b.org", "Name (a@b.org)", any form the shared detector knows) is cut out of the
 * name; the first one is returned (the people list publishes one address per entry), the others are dropped with a warning.
 */
function scrubName(name: string, warn: (msg: string) => void): { name: string | null; addr: string | null } {
  const spans = scanEmails(name);
  if (spans.length === 0) return { name, addr: null };
  let out = '', last = 0;
  for (const s of spans) { out += name.slice(last, s.start); last = s.end; }
  out += name.slice(last);
  const addrs = spans.flatMap((s) => s.addrs);
  out = out.replace(/[<(\[]\s*[>)\]]/g, ' ').replace(/\s+/g, ' ').trim();
  if (addrs.length > 1) warn(`maintainer "${out}": ${addrs.length} addresses in the name, only the first is kept`);
  return { name: out === '' ? null : out, addr: addrs[0]! };
}

/** "Name <addr>" | "addr" | "Name" | "Name addr" (an address inside the name). Never throws, never drops the entry. */
export function parseMaintainer(raw: string, warn: (msg: string) => void = console.warn): Maintainer {
  const m = /^\s*(.*?)\s*<([^<>]*)>\s*$/.exec(raw);
  let name: string | null;
  let addr: string | null;
  if (m) {
    name = m[1] ? m[1] : null;
    addr = m[2]!.trim() || null;
  } else if (/^\S+@\S+$/.test(raw.trim())) {
    name = null;
    addr = raw.trim();
  } else {
    name = raw;
    addr = null;
  }
  if (name !== null) {
    const s = scrubName(name, warn);
    name = s.name;
    addr ??= s.addr;
  }
  if (addr === null) return { name, email_obf: null };
  try {
    return { name, email_obf: encodeEmail(addr) };
  } catch (e) {
    warn(`maintainer "${name ?? ''}": could not encode address (${(e as Error).message})`);
    return { name, email_obf: null };
  }
}
