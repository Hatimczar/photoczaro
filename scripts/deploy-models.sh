#!/bin/sh
# Publish models.photoczaro.com (Cloudflare Pages project "photoczaro-models")
# from a clean copy of the git-tracked files under models-site/, so that
# wrangler.toml (leaks KV namespace IDs and the R2 bucket name), README.md
# (internal docs), and any .env never get uploaded. Never deploy the
# models-site/ folder directly: its local .wrangler/ dir can hold cached
# applicant data.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
build="$tmp/build"; mkdir "$build"
cd "$root"
# Copy with the models-site/ prefix kept, then flatten, so the exclude
# patterns (which must match git's own path spelling) stay simple.
git ls-files -z -- models-site ':!models-site/.env*' ':!models-site/wrangler.toml' ':!models-site/README.md' \
  | rsync -a --from0 --files-from=- . "$tmp/raw/"
rsync -a "$tmp/raw/models-site/" "$build/"
if find "$build" \( -name '.env*' -o -name 'wrangler.toml' -o -name 'README.md' \) | grep -q .; then
  echo "refusing: internal file in build" >&2; exit 1
fi
if [ -z "$(ls -A "$build")" ]; then echo "refusing: build directory is empty" >&2; exit 1; fi
set -a; . ./.env; set +a
export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
cd "$build"
npx -y wrangler pages deploy . --project-name photoczaro-models --branch "${1:-main}" \
  --commit-hash "$(git -C "$root" rev-parse HEAD)" --commit-message "$(git -C "$root" log -1 --format=%s)" </dev/null
