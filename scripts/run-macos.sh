#!/bin/sh
# Cargo runs every binary through this script on macOS. The app goes into a bundle first, because
# macOS takes the name in the menu bar and the icon in the Dock from there. Tests run as they are.
set -eu

binary=$1
shift

if [ "$(basename "$binary")" != "open-robot" ]; then
  exec "$binary" "$@"
fi

root=$(cd "$(dirname "$0")/.." && pwd)
contents="$(cd "$(dirname "$binary")" && pwd)/Open Robot.app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
cp "$root/src-tauri/Info.plist" "$contents/Info.plist"
for entry in \
  "CFBundleName=Open Robot" \
  "CFBundleDisplayName=Open Robot" \
  "CFBundleIdentifier=com.openrobot.app" \
  "CFBundleExecutable=open-robot" \
  "CFBundleIconFile=icon.icns" \
  "CFBundlePackageType=APPL"; do
  plutil -replace "${entry%%=*}" -string "${entry#*=}" "$contents/Info.plist"
done
plutil -replace NSHighResolutionCapable -bool true "$contents/Info.plist"
cp "$root/src-tauri/icons/icon.icns" "$contents/Resources/icon.icns"
ln -f "$binary" "$contents/MacOS/open-robot"
exec "$contents/MacOS/open-robot" "$@"
