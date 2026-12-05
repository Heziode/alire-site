#!/usr/bin/env bash
# Clone or fetch the alire-index, then record WHEN that sync succeeded (meta.json index_synced_at, D15).
#   usage: scripts/sync-index.sh <dir> <branch> <depth> [url]
# <dir> absent: shallow clone of <branch>. <dir> already a clone: fetch <branch> at <depth> and check it out
# (the clone is a cache: local changes are discarded). Only after git succeeds is <dir>/.alire-synced-at written
# (RFC 3339 UTC seconds, atomically via rename); a failed sync leaves the previous marker, so the site never claims
# a sync that did not happen. scripts/lib/git.mts readIndexSync reads the marker; docs/data-model.md documents it.
set -euo pipefail

if [ $# -lt 3 ] || [ $# -gt 4 ]; then
  echo "usage: $0 <dir> <branch> <depth> [url]" >&2
  exit 2
fi
dir=$1
branch=$2
depth=$3
url=${4:-https://github.com/alire-project/alire-index.git}
case $depth in ''|*[!0-9]*|0) echo "sync-index: depth must be a positive integer, got '$depth'" >&2; exit 2 ;; esac

if [ -d "$dir/.git" ]; then
  git -C "$dir" fetch --quiet --depth "$depth" "$url" "$branch"
  git -C "$dir" checkout --quiet -B "$branch" FETCH_HEAD
  git -C "$dir" reset --quiet --hard FETCH_HEAD
else
  git clone --quiet --depth "$depth" --branch "$branch" "$url" "$dir"
fi

marker="$dir/.alire-synced-at"
# Keep the marker out of the clone's `git status`.
mkdir -p "$dir/.git/info"
grep -qxF '/.alire-synced-at' "$dir/.git/info/exclude" 2>/dev/null || echo '/.alire-synced-at' >> "$dir/.git/info/exclude"
date -u +%Y-%m-%dT%H:%M:%SZ > "$marker.tmp"
mv -f "$marker.tmp" "$marker"
echo "sync-index: $dir @ $(git -C "$dir" rev-parse --short HEAD) ($branch, depth $depth), synced at $(cat "$marker")"
