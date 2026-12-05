// Shared plumbing for the dist/ linters (doc 11:324-336, 283-287). Contract of every linter:
//   exit 0 = clean, exit 1 = violations (printed as `file:line: rule: message`), exit 2 = operational error
//   (missing directory, unreadable file, nothing to scan). A linter that cannot look must never look "green".
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parse } from 'parse5';

export class OperationalError extends Error {}

/** All files under `dir` (sorted, forward-slash relative paths) whose name matches `re`. */
export function walk(dir, re) {
  let st;
  try { st = statSync(dir); } catch (e) { throw new OperationalError(`cannot read ${dir}: ${e.code ?? e.message}`); }
  if (!st.isDirectory()) throw new OperationalError(`${dir} is not a directory`);
  const out = [];
  const rec = (d) => {
    for (const ent of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(d, ent.name);
      if (ent.isDirectory()) rec(p);
      else if (ent.isFile() && re.test(ent.name)) out.push(p);
    }
  };
  rec(dir);
  return out;
}

export const rel = (root, file) => relative(root, file).split(sep).join('/');

export function readText(file) {
  try { return readFileSync(file, 'utf8'); } catch (e) { throw new OperationalError(`cannot read ${file}: ${e.code ?? e.message}`); }
}

export function parseHtml(file) {
  return parse(readText(file), { sourceCodeLocationInfo: true });
}

/** Depth-first walk over parse5 nodes (template contents included). `visit(node, ancestors)`; return false to skip children. */
export function visitNodes(node, visit, ancestors = []) {
  if (visit(node, ancestors) === false) return;
  const kids = node.content ? node.content.childNodes : node.childNodes;
  if (!kids) return;
  const next = [...ancestors, node];
  for (const k of kids) visitNodes(k, visit, next);
}

export const attr = (el, name) => el.attrs?.find((a) => a.name === name)?.value;
export const hasAttr = (el, name) => !!el.attrs?.some((a) => a.name === name);
export const classes = (el) => (attr(el, 'class') ?? '').split(/\s+/).filter(Boolean);
export const line = (node) => node.sourceCodeLocation?.startLine ?? 1;

/** Run a linter's `lint(roots)` -> violations[{file, line, rule, message}]; shared CLI behaviour. Returns the exit code. */
export function runCli(name, lint, roots, { out = console.log, err = console.error } = {}) {
  try {
    const violations = lint(roots);
    for (const v of violations) out(`${v.file}:${v.line}: ${v.rule}: ${v.message}`);
    if (violations.length) err(`${name}: ${violations.length} violation(s)`);
    else out(`${name}: ok`);
    return violations.length ? 1 : 0;
  } catch (e) {
    if (e instanceof OperationalError) { err(`${name}: operational error: ${e.message}`); return 2; }
    throw e;
  }
}

/** Main-module guard so the same file is importable by tests and runnable as a CLI. */
export function isMain(metaUrl) {
  return process.argv[1] && new URL(metaUrl).pathname === process.argv[1];
}

export function htmlFiles(root) {
  const files = walk(root, /\.html?$/i);
  if (files.length === 0) throw new OperationalError(`no HTML files under ${root}`);
  return files;
}
