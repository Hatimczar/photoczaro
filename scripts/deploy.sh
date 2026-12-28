#!/bin/sh
# Publish photoczaro.com from a clean copy of the files tracked by git, so that
# .env and internal files can never be uploaded. Never run wrangler from the repo root.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
build=$(mktemp -d); trap 'rm -rf "$build"' EXIT
mkdir "$build/site"
cd "$root"
git ls-files -z -- . ':!.env*' ':!.gitignore' ':!.claude' ':!models-site' ':!docs' ':!scripts' \
  ':!functions' ':!wrangler.toml' ':!README.md' ':!*.py' | rsync -a --from0 --files-from=- . "$build/site/"
cp -R functions "$build/functions"
sed 's|^pages_build_output_dir.*|pages_build_output_dir = "site"|' wrangler.toml > "$build/wrangler.toml"
# Safety net: a silently-empty file list (a broken pipeline stage, a bad
# pathspec) must never reach production as an empty or near-empty deploy.
if find "$build/site" \( -name '.env*' -o -name 'wrangler.toml' -o -name 'README.md' \) | grep -q .; then
  echo "refusing: internal file in build" >&2; exit 1
fi
if [ -z "$(ls -A "$build/site")" ]; then echo "refusing: site build directory is empty" >&2; exit 1; fi
if [ -z "$(ls -A "$build/functions")" ]; then echo "refusing: functions build directory is empty" >&2; exit 1; fi
if [ ! -s "$build/wrangler.toml" ]; then echo "refusing: wrangler.toml missing or empty in build" >&2; exit 1; fi
site_file_count=$(find "$build/site" -type f | wc -l | tr -d ' ')
if [ "$site_file_count" -lt 20 ]; then echo "refusing: only $site_file_count files in site build (expected far more)" >&2; exit 1; fi
set -a; . ./.env; set +a
export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
cd "$build"
npx -y wrangler pages deploy --project-name photoczaro --branch "${1:-main}" \
  --commit-hash "$(git -C "$root" rev-parse HEAD)" --commit-message "$(git -C "$root" log -1 --format=%s)" </dev/null
