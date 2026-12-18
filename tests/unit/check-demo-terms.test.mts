// sameTerms (scripts/check-demo.mjs), the comparison of the demo gate's cards/table check: since lot F1 the view is a term of the query.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameTerms } from '../../scripts/check-demo.mjs';

test('sameTerms: same terms in any order and spacing', () => {
  assert.equal(sameTerms('sparknacl #crypto view:cards', ' view:cards  sparknacl #crypto'), true);
  assert.equal(sameTerms('', '  '), true);
});

test('sameTerms: a lost, added or doubled term is a difference', () => {
  assert.equal(sameTerms('sparknacl view:cards', 'sparknacl #crypto view:cards'), false); // the filter was lost
  assert.equal(sameTerms('sparknacl #crypto', 'sparknacl #crypto view:cards'), false); // the view term is missing
  assert.equal(sameTerms('sparknacl #crypto view:cards view:cards', 'sparknacl #crypto view:cards'), false);
  assert.equal(sameTerms('sparknacl #crypto view:table', 'sparknacl #crypto view:cards'), false);
});
