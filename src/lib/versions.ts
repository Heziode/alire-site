// B7-4: grouping of a crate's releases on the Versions sub-page. Pure, erasable TS (tested by node:test, tests/unit/b7-pure.test.mts).

/** More releases than this are grouped by major version. */
export const VERSION_GROUP_AT = 10;

/** The major version of a release: "8" of 8.2.1; below 1.0 the minor is the breaking part (Alire's caret ^ rule): "0.6" of 0.6.0. */
export function majorOf(version: string): string {
  const [maj, min] = version.split(/[.+-]/);
  return maj === '0' && min !== undefined && /^\d+$/.test(min) ? `0.${min}` : maj || version;
}
