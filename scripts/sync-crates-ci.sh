#!/usr/bin/env bash
# Fetch the `results` branch of alire-crates-ci (crate-CI results) read-only into <dir> and record WHICH snapshot it is.
#   usage: scripts/sync-crates-ci.sh <dir> [url]
# Shallow (depth 1, one branch) and sparse: only status/**/*.yaml is checked out. The branch also holds the raw log of every
# run (status/**/*.yaml.log, about half of the data), which the site never reads, so those blobs are not downloaded
# (--filter=blob:none + non-cone sparse checkout). Read-only against the remote (clone/fetch only; no token needed).
# <dir> absent: clone. <dir> already a clone: fetch the branch (depth 1) and check it out (the clone is a cache: local changes
# are discarded). Only after git succeeds is <dir>/.alire-ci-snapshot-at written: the COMMITTER DATE of the fetched head as
# RFC 3339 UTC seconds (atomic rename). It is the "snapshot date" of the data: cells are aged against it, never against the
# build clock (scripts/lib/crate-ci.mts). A failed sync exits non-zero and leaves the previous tree and marker untouched, so
# the site never claims a snapshot it does not have; the workflow treats that failure as non-fatal (last good copy or none).
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "usage: $0 <dir> [url]" >&2
  exit 2
fi
dir=$1
url=${2:-https://github.com/alire-project/alire-crates-ci.git}
branch=results

if [ -d "$dir/.git" ]; then
  git -C "$dir" fetch --quiet --depth 1 --filter=blob:none "$url" "$branch"
  git -C "$dir" checkout --quiet --force -B "$branch" FETCH_HEAD
else
  git clone --quiet --depth 1 --single-branch --branch "$branch" --filter=blob:none --no-checkout "$url" "$dir"
  git -C "$dir" sparse-checkout set --no-cone '/status/**/*.yaml'
  git -C "$dir" checkout --quiet "$branch"
fi

at=$(TZ=UTC git -C "$dir" log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ)
marker="$dir/.alire-ci-snapshot-at"
mkdir -p "$dir/.git/info"
grep -qxF '/.alire-ci-snapshot-at' "$dir/.git/info/exclude" 2>/dev/null || echo '/.alire-ci-snapshot-at' >> "$dir/.git/info/exclude"
printf '%s\n' "$at" > "$marker.tmp"
mv -f "$marker.tmp" "$marker"
echo "sync-crates-ci: $dir @ $(git -C "$dir" rev-parse --short HEAD) ($branch, depth 1, sparse status/**/*.yaml), snapshot $at"
