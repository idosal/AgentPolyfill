#!/usr/bin/env bash
# Publish the five tested archives. The Pi tag contains their common package and all native workers.
set -euo pipefail
archives=$(cd "${1:?pass the archive directory}" && pwd)
version=$(node -p 'require("./polyfills/apps/pi/package.json").version')
tag="pi-mcp-apps-v$version"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
for platform in darwin-arm64 darwin-x64 linux-arm64 linux-x64 win32-x64; do
  name="mcp-apps-terminal-$version-$platform.tgz"
  mkdir "$scratch/$platform"
  tar -xzf "$archives/$name" -C "$scratch/$platform"
  file=mcp-apps-cell-worker
  if [[ "$platform" == win32-* ]]; then file+=.exe; fi
  relative="polyfills/apps/claude-code/mod/helper/bin/$platform/$file"
  test -s "$scratch/$platform/package/$relative"
  if [[ ! -d "$scratch/install" ]]; then
    cp -R "$scratch/$platform/package" "$scratch/install"
  else
    mkdir -p "$(dirname "$scratch/install/$relative")"
    cp "$scratch/$platform/package/$relative" "$scratch/install/$relative"
  fi
  chmod 755 "$scratch/install/$relative"
done
(cd "$archives" && sha256sum mcp-apps-terminal-"$version"-*.tgz > SHA256SUMS)
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
if git ls-remote --exit-code origin "refs/tags/$tag" > /dev/null; then
  git fetch -q origin "refs/tags/$tag:refs/tags/$tag"
  if [[ "$(gh release view "$tag" --json isDraft --jq .isDraft 2>/dev/null || true)" == false ]]; then exit 0; fi
  # Only resume publication of the tag created for this source revision.
  test "$(git rev-parse "$tag^")" = "$GITHUB_SHA"
else
  status=$?
  [[ "$status" == 2 ]] || exit "$status"
  export GIT_INDEX_FILE="$scratch/index"
  git --work-tree="$scratch/install" add --force --all
  tree=$(git write-tree)
  commit=$(git commit-tree "$tree" -p "$GITHUB_SHA" -m "Pi MCP Apps $version with platform workers")
  unset GIT_INDEX_FILE
  git tag "$tag" "$commit"
  git push origin "refs/tags/$tag"
fi
if gh release view "$tag" --json isDraft > /dev/null 2>&1; then
  gh release upload "$tag" "$archives"/*.tgz "$archives/SHA256SUMS" --clobber
  gh release edit "$tag" --draft=false
else
  gh release create "$tag" --verify-tag "$archives"/*.tgz "$archives/SHA256SUMS" \
    --title "MCP Apps for Pi and OpenCode $version" \
    --notes "Pi installs the Rust terminal renderer with its Git package. The platform archives include Pi and the OpenCode terminal form. Both hosts use JavaScript automatically if native rendering is unavailable."
fi
