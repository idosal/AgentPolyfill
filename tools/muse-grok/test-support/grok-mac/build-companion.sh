#!/bin/sh
set -eu
umask 077
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$src/../../../.." && pwd)
dest=${1:?"Supply a new absolute .app path"}
case "$dest" in /*.app) ;; *) echo "Choose an absolute .app path." >&2; exit 2 ;; esac
# Build privately; install with an exclusive destination only after verification.
[ ! -e "$dest" ] || { echo "Destination already exists." >&2; exit 2; }
stage=$(mktemp -d "$(dirname -- "$dest")/.companion.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
candidate="$stage/Connected Guides.app"
app="$candidate/Contents"
skills="$app/Resources/polyfills/skills"
login="$skills/grok-bot/owner-login"
mkdir -p "$app/MacOS" "$app/Helpers" "$login" "$skills/muse/plugin/dist"
cp "$root/LICENSE" "$app/Resources/LICENSE"
cp "$root/polyfills/skills/muse/plugin/THIRD_PARTY_LICENSES.txt" "$app/Resources/reader-licenses.txt"
cp "$root/polyfills/skills/muse/plugin/dist/server.mjs" "$skills/muse/plugin/dist/"
cp -R "$root/polyfills/skills/grok-bot/skills" "$skills/grok-bot/"
for file in cli.mjs clipboard.swift desktop.mjs login.mjs marketplace.mjs public-publisher.mjs registry.mjs session.mjs package.json package-lock.json; do
    cp "$root/polyfills/skills/grok-bot/owner-login/$file" "$login/$file"
done
(cd "$login" && npm ci --ignore-scripts --omit=dev --no-audit --no-fund)
/usr/bin/swiftc -O "$src/Companion.swift" -o "$app/MacOS/AgentPolyfillCompanion"
/usr/bin/swiftc -O "$src/main.swift" "$src/SavedPublisherScreen.swift" -o "$app/Helpers/ObserveSavedPublisher"
/usr/bin/swiftc -O "$login/clipboard.swift" -o "$app/Helpers/CopyConnectorKey"
cp "$src/Companion.plist" "$app/Info.plist"
/usr/bin/codesign --force --sign - "$app/Helpers/ObserveSavedPublisher"
/usr/bin/codesign --force --sign - "$app/Helpers/CopyConnectorKey"
/usr/bin/codesign --force --sign - "$candidate"
/usr/bin/codesign --verify --deep --strict "$candidate"
mkdir "$dest"
mv "$app" "$dest/Contents"
echo "$dest"
