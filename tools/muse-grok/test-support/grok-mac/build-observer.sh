#!/bin/sh
# Build into a new app bundle so an existing Accessibility identity is never replaced.
set -eu
umask 077
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
app=${1:?"Supply a new path ending in .app"}
case "$app" in *.app) ;; *) echo "Choose an .app path." >&2; exit 2 ;; esac
mkdir "$app"
mkdir -p "$app/Contents/MacOS"
/usr/bin/swiftc -O "$src/main.swift" "$src/SavedPublisherScreen.swift" -o "$app/Contents/MacOS/ObserveSavedPublisher"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.agentpolyfill.grok.public-discovery</string>
<key>CFBundleDisplayName</key><string>AgentPolyfill Grok Discovery</string>
<key>CFBundleName</key><string>AgentPolyfill Grok Discovery</string>
<key>CFBundleExecutable</key><string>ObserveSavedPublisher</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
/usr/bin/codesign --sign - "$app"
/usr/bin/codesign --verify --strict "$app"
echo "$app/Contents/MacOS/ObserveSavedPublisher"
