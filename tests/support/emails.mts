// The dist gate's e-mail detector IS the renderer's: one module (scripts/lib/emails.mts), imported by both.
// Raw text + per-block text (inline tags stripped), each also entity- and percent-decoded; Unicode/IDN addresses;
// RFC 2606/6761 reserved example domains exempt.
export { decodeAll, decodeEntities, decodePercent, emailHits, findEmails, isReservedDomain } from '../../scripts/lib/emails.mts';
