#!/usr/bin/env bash
# Install the pinned alr release, checksum-verified, for scripts/sync-docs.sh (`alr settings --builtins-doc` appends the
# built-in settings to the settings reference; without alr they are skipped and the build records a `docs` degradation).
#   usage: scripts/install-alr.sh <dir>     prints the absolute path of the alr binary (for ALR_BIN) on stdout
# Linux x86_64 only (the GitHub-hosted runners of build.yml). Exit codes (build.yml acts on them):
#   0  installed; the path is on stdout
#   3  DOWNLOAD failed (network / HTTP error): nothing printed, nothing unpacked. An upstream outage, not tampering: the
#      build continues without alr and sync-docs.sh records `skipped-alr-not-found` (a `docs` degradation, S6).
#   1  CHECKSUM MISMATCH, or the verified zip does not hold an executable bin/alr: possible tampering, FATAL.
#   2  usage or platform error.
# ALR_DOWNLOAD_URL overrides the release URL (tests, mirrors); the sha256 below is checked whatever the source.
# `alr settings --builtins-doc` needs no network and no index; sync-docs.sh runs it in its scratch dir with
# ALIRE_SETTINGS_DIR in that scratch dir, so nothing is written to $HOME.
#
# Bumping alr: set ALR_VERSION and ALR_SHA256 together. The sha256 is the `digest` GitHub publishes for the asset
#   gh api repos/alire-project/alire/releases/tags/v<version> \
#     --jq '.assets[] | select(.name == "alr-<version>-bin-x86_64-linux.zip") | .digest'
# cross-checked with `sha256sum` of the downloaded zip. Keep DOC_BRANCH of scripts/sync-docs.sh (release/<major>.<minor>)
# on the same release line, so the built-in settings match the documentation they are appended to.
set -euo pipefail

ALR_VERSION=2.1.1
ALR_SHA256=09c66bcd8c35dd4b97b72c3d9b76e44caa6964a2db35aba069f396f00f1f64c7

if [ $# -ne 1 ]; then echo "usage: $0 <dir>" >&2; exit 2; fi
if [ "$(uname -sm)" != "Linux x86_64" ]; then echo "install-alr: only for Linux x86_64 (got $(uname -sm))" >&2; exit 2; fi
mkdir -p "$1"
dir=$(cd "$1" && pwd)
url=${ALR_DOWNLOAD_URL:-"https://github.com/alire-project/alire/releases/download/v${ALR_VERSION}/alr-${ALR_VERSION}-bin-x86_64-linux.zip"}
zip="$dir/alr-${ALR_VERSION}.zip"
dest="$dir/alr-${ALR_VERSION}"

# Bounded: a server that accepts and stalls ends as a download failure (curl exit 28 -> 3), never a job-long hang.
# Worst case about 15 min: 3 attempts of at most 300 s each (--retry-max-time stops new retries after 600 s).
# Any curl error is a download failure, even after partial bytes: the partial file is deleted here and is never unzipped or
# executed, so it carries no integrity risk; and whoever can make curl fail can already cause an outage, which degrades the docs.
if ! curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --tlsv1.2 \
    --connect-timeout 20 --max-time 300 --retry 2 --retry-connrefused --retry-max-time 600 -o "$zip" "$url"; then
  rm -f "$zip"
  echo "install-alr: download failed: $url (continuing without alr is the caller's choice)" >&2
  exit 3
fi
if ! echo "${ALR_SHA256}  ${zip}" | sha256sum --check --status -; then
  echo "install-alr: CHECKSUM MISMATCH for $url: expected ${ALR_SHA256}, got $(sha256sum "$zip" | cut -d' ' -f1)" >&2
  rm -f "$zip"
  exit 1
fi
rm -rf "$dest"
unzip -q "$zip" -d "$dest" || { echo "install-alr: the verified zip cannot be unpacked" >&2; rm -f "$zip"; exit 1; }
rm -f "$zip"
bin="$dest/bin/alr"
[ -x "$bin" ] || { echo "install-alr: $bin missing or not executable after unzip" >&2; exit 1; }
"$bin" --no-tty --version >&2 || { echo "install-alr: $bin does not run" >&2; exit 1; }
echo "$bin"
