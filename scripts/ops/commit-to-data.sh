#!/usr/bin/env bash
# Commit files to the `data` branch as github-actions[bot] (creates the branch on first use) and push it.
#   usage: scripts/ops/commit-to-data.sh <commit-message> <file>...     (files are copied to the branch root by name)
# Needs a checkout with credentials (persist-credentials: true) and `contents: write`. Files must live outside the work tree.
set -euo pipefail
[ $# -ge 2 ] || { echo "usage: $0 <message> <file>..." >&2; exit 2; }
msg=$1; shift
for f in "$@"; do [ -f "$f" ] || { echo "commit-to-data: $f is not a file" >&2; exit 2; }; done
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
rc=0
git ls-remote --exit-code --heads origin data >/dev/null || rc=$?
case "$rc" in
  0) git fetch --quiet --depth 1 origin data && git switch --quiet -C data FETCH_HEAD ;;
  2) git switch --quiet --orphan data && git rm -rfq . ;;
  *) echo "git ls-remote failed with $rc" >&2; exit "$rc" ;;
esac
names=()
for f in "$@"; do cp "$f" .; names+=("$(basename "$f")"); done
git add -- "${names[@]}"
if git diff --cached --quiet; then echo "nothing to commit"; else git commit -q -m "$msg"; fi
git push origin data
