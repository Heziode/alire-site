// H-B: the people of a crate, one entry per person. The manifest lists maintainers and authors apart; a person who is both is
// merged on the exact name (trimmed, spaces collapsed, case-folded). Two entries that share a name but carry different addresses are
// two people (never merged: an address would be dropped). Nameless entries are never merged. The forge logins
// (`maintainers-logins`) are NOT attached to a person: the manifest does not pair them with names (see the report of lot H-B).

/** A people-list record of the index: the name (null when the entry is only an address) and the obfuscated address (null when none). */
export interface PersonRecord {
  name: string | null;
  email_obf: string | null;
}

export type PersonRole = 'author' | 'maintainer';

export interface PersonEntry {
  name: string | null;
  /** In the order they were met: `maintainer` first (the maintainers list is read first), then `author`. Never empty. */
  roles: PersonRole[];
  /** The obfuscated address, revealed on demand by the page's script; null when the entry has none. */
  email_obf: string | null;
}

const keyOf = (name: string | null): string | null => (name === null ? null : name.trim().replace(/\s+/g, ' ').toLowerCase());

/** The people of a crate record: `maintainers` and `authors` (the records of crates.json), merged on the name. */
export function peopleOf(c: { maintainers?: PersonRecord[] | null; authors?: PersonRecord[] | null }): PersonEntry[] {
  const out: PersonEntry[] = [];
  // every entry of a name, in order: a record joins the first one whose address agrees with it (or one of them has none)
  const byKey = new Map<string, PersonEntry[]>();
  const add = (p: PersonRecord, role: PersonRole) => {
    const k = keyOf(p.name);
    const sameName = k === null ? [] : (byKey.get(k) ?? []);
    const hit = sameName.find((e) => e.email_obf === null || p.email_obf === null || e.email_obf === p.email_obf);
    if (hit) {
      if (!hit.roles.includes(role)) hit.roles.push(role);
      hit.email_obf ??= p.email_obf ?? null;
      return;
    }
    const entry: PersonEntry = { name: p.name, roles: [role], email_obf: p.email_obf ?? null };
    out.push(entry);
    if (k !== null) byKey.set(k, [...sameName, entry]);
  };
  for (const m of c.maintainers ?? []) add(m, 'maintainer');
  for (const a of c.authors ?? []) add(a, 'author');
  return out;
}
