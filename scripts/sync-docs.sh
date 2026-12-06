#!/usr/bin/env bash
# Refresh the cached copy of the alire user documentation, the way legacy update-gh-pages.sh does it:
#   git clone --depth=1 --single-branch --branch "$DOC_BRANCH" <alire repo>, then
#   `alr --no-tty settings --builtins-doc` appended to doc/settings.md.
#   usage: scripts/sync-docs.sh <dir>        (build default: ../.cache/alire-docs)
# Env: DOC_BRANCH (default release/2.1), DOC_REPO_URL (default the public alire repo), ALR_BIN (default alr).
# The workflows set ALR_BIN to the pinned alr of scripts/install-alr.sh (keep DOC_BRANCH on the release line of that pin).
# Result layout in <dir>:
#   doc/            the documentation (builtins already appended), replaced atomically only on full success
#   status.json     facts about the last SUCCESSFUL sync: branch, commit, synced_at, builtins
#   degraded.json   present only when the LAST sync failed: {at, reason}; removed by the next success.
# Failure policy: if the clone (or alr, when installed, as in the legacy script) fails and a previous doc/ exists, the
# cached copy stays in use, degraded.json is written (dated) and the exit code is 0 after a loud warning on stderr.
# With no cache the script exits 1. `alr` absent: the builtins append is skipped and status.json says so (never silent).
set -euo pipefail

if [ $# -ne 1 ]; then echo "usage: $0 <dir>" >&2; exit 2; fi
dir=$1
branch=${DOC_BRANCH:-release/2.1}
url=${DOC_REPO_URL:-https://github.com/alire-project/alire.git}
alr=${ALR_BIN:-alr}
case $branch in *[!A-Za-z0-9._/-]*|'') echo "sync-docs: invalid DOC_BRANCH '$branch'" >&2; exit 2 ;; esac

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
mkdir -p "$dir"
work=$(mktemp -d "${TMPDIR:-/tmp}/alire-docs-sync.XXXXXX")
trap 'rm -rf "$work"' EXIT

fail() { # $1 = reason; falls back to the cache or exits 1
  local reason
  reason=$(printf '%s' "$1" | tr -c 'A-Za-z0-9 ._:/=,()-' '?' | cut -c1-300)
  if [ -d "$dir/doc" ] && [ -f "$dir/status.json" ]; then
    printf '{"at":"%s","reason":"%s"}\n' "$(now)" "$reason" > "$dir/degraded.json.tmp"
    mv -f "$dir/degraded.json.tmp" "$dir/degraded.json"
    echo "sync-docs: WARNING docs sync failed ($reason); using the cached copy in $dir/doc, recorded in degraded.json" >&2
    exit 0
  fi
  echo "sync-docs: docs sync failed ($reason) and there is no cached copy in $dir" >&2
  exit 1
}

git clone --quiet --depth=1 --single-branch --branch "$branch" "$url" "$work/alire" 2> "$work/err" \
  || fail "git clone of $branch failed: $(tr '\n' ' ' < "$work/err")"
commit=$(git -C "$work/alire" rev-parse HEAD)
[ -d "$work/alire/doc" ] || fail "branch $branch has no doc/ directory"

if command -v "$alr" > /dev/null 2>&1; then
  # run from the scratch dir so alr cannot touch a workspace, with its settings dir there too (it would create
  # ~/.config/alire otherwise). No network and no index are needed for --builtins-doc.
  (cd "$work" && ALIRE_SETTINGS_DIR="$work/alr-settings" "$alr" --no-tty settings --builtins-doc >> "$work/alire/doc/settings.md") 2> "$work/err" \
    || fail "alr settings --builtins-doc failed: $(tr '\n' ' ' < "$work/err")"
  builtins=appended
else
  builtins=skipped-alr-not-found
  echo "sync-docs: alr not found ($alr): settings builtins NOT appended to settings.md" >&2
fi

rm -rf "$dir/doc.new"
mv "$work/alire/doc" "$dir/doc.new"
rm -rf "$dir/doc"
mv "$dir/doc.new" "$dir/doc"
printf '{"branch":"%s","commit":"%s","synced_at":"%s","builtins":"%s"}\n' "$branch" "$commit" "$(now)" "$builtins" > "$dir/status.json.tmp"
mv -f "$dir/status.json.tmp" "$dir/status.json"
rm -f "$dir/degraded.json"
echo "sync-docs: $dir @ ${commit:0:12} ($branch), builtins: $builtins"
