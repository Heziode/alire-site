// The help "Query syntax" of the list page as DATA (lot F1-6): every term of the grammar (src/lib/search/grammar.ts), a clickable
// example of each and its meaning. Exposed to the templates as CratesIndexData.syntax (src/lib/theme-data.ts), so a theme renders the
// same help without copying it. Pure, erasable TS (tests/unit/search-serialize.test.mts checks that every qualifier has its line).
import { IS_FLAGS, STATES, TARGET_TAGS } from './derive.ts';
import { SORT_TOKEN, SORT_KEYS, VIEW_KEYS, writeQueryParam } from './grammar.ts';

export type SyntaxEntry = {
  /** The term as the help names it (`#tag`, `depends:crate`, `sort:key`…). */
  term: string;
  /** A real query using it (the example is computed from the index where it names a tag, a login or a crate). */
  example: string;
  /** Link to the list page with that query (relative to the list page: `?q=…`). */
  href: string;
  /** What the term means, one sentence. */
  text: string;
};

/** Examples taken from the data: the most used tag, the maintainer of the most crates, the crate with the most direct dependents. */
export type SyntaxExamples = { tag: string; login: string; crate: string };

const entry = (term: string, example: string, text: string): SyntaxEntry => ({ term, example, href: writeQueryParam('', example), text });

export function querySyntax(ex: SyntaxExamples): SyntaxEntry[] {
  return [
    entry('#tag', `#${ex.tag}`, 'Has the tag. Several tags must all match.'),
    entry('-#tag', `-#${ex.tag}`, 'Does not have the tag.'),
    entry('@login', `@${ex.login}`, 'Is maintained by a login that contains this text; several logins match any of them.'),
    entry('depends:crate', `depends:${ex.crate}`, 'Directly depends on the crate (latest release).'),
    entry('target:target', 'target:arm', `Targets ${TARGET_TAGS.join(', ')}, or a bare-metal architecture of a gnat_<arch>_elf toolchain.`),
    entry('os:os', 'os:linux', "Is declared available on that operating system by the latest release's manifest (its names, in lower case)."),
    entry('is:flag', 'is:library', `Is ${IS_FLAGS.join(', ')}.`),
    entry('state:state', 'state:stable', `Is ${STATES.join(', ')}, or active (stable or prerelease).`),
    entry('sort:key', 'sort:dependents', `Orders by ${SORT_KEYS.map((k) => SORT_TOKEN[k]).join(', ')} (new: latest release first; dependents: most direct dependents first).`),
    entry('view:view', 'view:table', `Shows the list as ${VIEW_KEYS.join(' or ')}.`),
    entry('text', 'json', 'Anything else, including an unknown qualifier, is free text: it matches the name and the description.'),
  ];
}
