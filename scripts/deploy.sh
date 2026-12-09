#!/usr/bin/env bash
# Deploy this fork of MindSpark to Cloudflare.
#
# The Worker serves public/ as static assets and worker/oauth-worker.js as the
# API, both described by wrangler.jsonc. Pushing to main does not deploy
# anything, so this script is the deploy step: run it after the merge.
#
# Usage:
#   scripts/deploy.sh               # check the tree, run tests, deploy, smoke test
#   scripts/deploy.sh --dry-run     # everything except the upload
#   scripts/deploy.sh --skip-tests  # deploy only
#   scripts/deploy.sh --sync        # fast-forward main from fork/main first
#
# It refuses to run unless HEAD is main and main matches fork/main, so what goes
# out is exactly what was merged, and it stops on a dirty tree.

set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

BRANCH=main
REMOTE=fork
DOMAIN=https://mindspark.forwhy.dpdns.org
WORKERS_DEV=https://mindspark.kute369.workers.dev

DRY_RUN=0
RUN_TESTS=1
SYNC=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --skip-tests) RUN_TESTS=0 ;;
    --sync) SYNC=1 ;;
    -h|--help) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

say() { printf '\n== %s\n' "$1"; }
die() { printf 'error: %s\n' "$1" >&2; exit 1; }

say "repository"
/usr/bin/git rev-parse --git-dir >/dev/null 2>&1 || die "not a git repository: $ROOT"
echo "root: $ROOT"

say "branch"
current=$(/usr/bin/git rev-parse --abbrev-ref HEAD)
[ "$current" = "$BRANCH" ] || die "on '$current'; deploy runs from '$BRANCH' only. Switch with: git switch $BRANCH"
echo "branch: $current"

say "working tree"
if [ -n "$(/usr/bin/git status --porcelain)" ]; then
  /usr/bin/git status --short
  die "uncommitted changes. Commit or stash them, then run again"
fi
echo "clean"

say "merge state"
if /usr/bin/git remote | grep -qx "$REMOTE"; then
  /usr/bin/git fetch --quiet "$REMOTE"
  local_sha=$(/usr/bin/git rev-parse HEAD)
  remote_sha=$(/usr/bin/git rev-parse "$REMOTE/$BRANCH")
  if [ "$local_sha" != "$remote_sha" ]; then
    if [ "$SYNC" -eq 1 ]; then
      /usr/bin/git merge --ff-only "$REMOTE/$BRANCH"
      local_sha=$(/usr/bin/git rev-parse HEAD)
    else
      printf 'local  %s\nremote %s\n' "${local_sha:0:7}" "${remote_sha:0:7}"
      die "main is not at $REMOTE/$BRANCH. Run: git switch main && git pull --ff-only $REMOTE $BRANCH (or rerun with --sync)"
    fi
  fi
  echo "main = $REMOTE/$BRANCH at ${local_sha:0:7}"
else
  echo "warn: no '$REMOTE' remote; deploying whatever HEAD holds" >&2
  local_sha=$(/usr/bin/git rev-parse HEAD)
fi
/usr/bin/git log -1 --pretty='head: %h %s'

WRANGLER="$ROOT/node_modules/.bin/wrangler"
if [ -x "$WRANGLER" ]; then
  :
elif command -v npx >/dev/null 2>&1; then
  WRANGLER="npx --yes wrangler"
else
  die "wrangler not found. Run: npm install"
fi
echo "wrangler: $WRANGLER"

if [ "$RUN_TESTS" -eq 1 ]; then
  say "tests"
  node --test "test/*.test.mjs"
else
  say "tests"
  echo "skipped (--skip-tests)"
fi

if [ "$DRY_RUN" -eq 1 ]; then
  say "dry run"
  $WRANGLER deploy --dry-run --outdir "${TMPDIR:-/tmp}/mindspark-dry"
  echo
  echo "dry run complete. Nothing was uploaded."
  exit 0
fi

say "deploy"
$WRANGLER deploy

say "smoke test"
# This machine may not resolve the zone (restricted DNS), so fall back to the
# authoritative name server and pin the address for the curl.
# expect is a space-separated list of acceptable codes: GitHub answers 401 for
# a bad credential and 403 when the caller is anonymous and rate limited, and
# both prove the request reached the API.
probe() {
  local url=$1 expect=$2 code host ip
  code=$(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$url" 2>/dev/null || true)
  case " $expect " in *" $code "*)
    printf 'ok    %s -> %s\n' "$url" "$code"
    return 0 ;;
  esac
  host=$(printf '%s' "$url" | sed -E 's#^https?://([^/]+).*#\1#')
  ip=$(dig +short @sharon.ns.cloudflare.com "$host" 2>/dev/null | head -1 || true)
  if [ -n "$ip" ]; then
    code=$(curl -sS -m 20 --resolve "$host:443:$ip" -o /dev/null -w '%{http_code}' "$url" 2>/dev/null || true)
    case " $expect " in *" $code "*)
      printf 'ok    %s -> %s (pinned %s)\n' "$url" "$code" "$ip"
      return 0 ;;
    esac
  fi
  printf 'warn  %s -> %s (expected %s)\n' "$url" "${code:-no answer}" "$expect" >&2
  return 1
}

status=0
probe "$DOMAIN/" 200 || status=1
probe "$DOMAIN/app.js" 200 || status=1
probe "$DOMAIN/callback" 200 || status=1
probe "$DOMAIN/api/session" 405 || status=1
probe "$DOMAIN/api/gh/user" "401 403" || status=1
printf '\nworkers.dev entry: %s\n' "$WORKERS_DEV"

say "done"
echo "deployed ${local_sha:0:7} to $DOMAIN"
if [ "$status" -ne 0 ]; then
  echo "some probes failed; check the Worker logs before announcing this release" >&2
  exit 1
fi
