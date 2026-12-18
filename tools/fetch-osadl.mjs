// Lot L1: refresh the versioned OSADL snapshot (data/osadl/). NOT part of the build: the build only reads data/osadl/ (offline, deterministic).
// Source: the explained export of the OSADL license compatibility matrix (https://www.osadl.org/?id=3115), CC-BY-4.0 (OSADL and its
// contributors; the adaptation is said on the site). Run by hand, then commit the two files together:
//   npm run osadl:fetch
// Writes data/osadl/matrix.json (the export, verbatim) and data/osadl/meta.json (URL, export timestamp, sha256, licence, fetch date).
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'data', 'osadl');
const SOURCE = 'https://www.osadl.org/fileadmin/checklists/matrixseqexpl.json';
const PAGE = 'https://www.osadl.org/?id=3115';

const res = await fetch(SOURCE, { headers: { 'user-agent': 'alire-site-build (license data refresh)' } });
if (!res.ok) throw new Error(`OSADL export: HTTP ${res.status} for ${SOURCE}`);
const text = await res.text();
const json = JSON.parse(text); // refuses an HTML error page
if (!Array.isArray(json.licenses) || typeof json.timestamp !== 'string') throw new Error('OSADL export: unexpected shape (no licenses[] / timestamp)');

// Stable bytes: the export is written as received, so the sha256 in meta.json verifies the file committed.
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'matrix.json'), text);
const meta = {
  source: SOURCE,
  page: PAGE,
  exportTimestamp: json.timestamp,
  // OSADL describes this matrix as work in progress; the site repeats that (LicensesView.astro, lot L4).
  licence: 'CC-BY-4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
  attribution: 'OSADL and its contributors',
  fetchedAt: new Date().toISOString().slice(0, 10),
  sha256: createHash('sha256').update(readFileSync(join(dir, 'matrix.json'))).digest('hex'),
  bytes: Buffer.byteLength(text),
  distributions: json.licenses.length,
};
writeFileSync(join(dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
console.log(`osadl: ${meta.distributions} distribution licenses, export ${meta.exportTimestamp}, sha256 ${meta.sha256}`);
