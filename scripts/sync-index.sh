#!/usr/bin/env bash
# Clone or fetch the alire-index with FULL history, then record WHEN that sync succeeded (meta.json index_synced_at, D15).
#   usage: scripts/sync-index.sh <dir> <branch> [url]
# Full history (no --depth) so every crate gets a last-updated date and tombstones are detected beyond any window.
# <dir> absent: clone of <branch>. <dir> already a clone: fetch <branch> (an existing shallow clone is deepened to full
# history with --unshallow) and check it out (the clone is a cache: local changes are discarded). Only after git
# succeeds is <dir>/.alire-synced-at written (RFC 3339 UTC seconds, atomically via rename); a failed sync leaves the
# previous marker, so the site never claims a sync that did not happen. scripts/lib/git.mts readIndexSync reads the
# marker; docs/data-model.md documents it. Read-only against the remote (fetch/clone only).
set -euo pipefail

if [ $# -lt 2 ] || [ $# -gt 3 ]; then
  echo "usage: $0 <dir> <branch> [url]" >&2
  exit 2
fi
dir=$1
branch=$2
url=${3:-https://github.com/alire-project/alire-index.git}

if [ -d "$dir/.git" ]; then
  if [ "$(git -C "$dir" rev-parse --is-shallow-repository)" = true ]; then
    git -C "$dir" fetch --quiet --unshallow "$url" "$branch"
  else
    git -C "$dir" fetch --quiet "$url" "$branch"
  fi
  git -C "$dir" checkout --quiet -B "$branch" FETCH_HEAD
  git -C "$dir" reset --quiet --hard FETCH_HEAD
else
  git clone --quiet --branch "$branch" "$url" "$dir"
fi

marker="$dir/.alire-synced-at"
# Keep the marker out of the clone's `git status`.
mkdir -p "$dir/.git/info"
grep -qxF '/.alire-synced-at' "$dir/.git/info/exclude" 2>/dev/null || echo '/.alire-synced-at' >> "$dir/.git/info/exclude"
date -u +%Y-%m-%dT%H:%M:%SZ > "$marker.tmp"
mv -f "$marker.tmp" "$marker"
echo "sync-index: $dir @ $(git -C "$dir" rev-parse --short HEAD) ($branch, full history, shallow=$(git -C "$dir" rev-parse --is-shallow-repository)), synced at $(cat "$marker")"
