#!/bin/sh
# Signiert die Mac-App ad hoc (ohne Apple-Entwicklerkonto).
# Nötig, weil das Verpacken Electrons Signatur ungültig macht; Macs mit Apple-Chip
# starten eine App mit kaputter Signatur gar nicht ("beschädigt").
# Auf dem Mac mit codesign, unter Linux/Windows mit rcodesign (crates.io: apple-codesign).
#   sh scripts/sign-mac.sh release/Lernbegleiter-darwin-arm64/Lernbegleiter.app
set -eu
app="${1:?Pfad zur Lernbegleiter.app fehlt}"
[ -d "$app/Contents/MacOS" ] || { echo "Keine Mac-App: $app" >&2; exit 1; }
if [ "$(uname)" = Darwin ]; then
  codesign --force --deep --sign - "$app"
  codesign --verify --deep --strict "$app"
else
  rcodesign sign "$app"
  # rcodesign verify hält Ad-hoc-Signaturen für fehlerhaft; deshalb die Signatur direkt ansehen.
  rcodesign print-signature-info "$app/Contents/MacOS/Lernbegleiter" 2>/dev/null | grep -q "ADHOC" || { echo "Signatur fehlt" >&2; exit 1; }
  [ -f "$app/Contents/_CodeSignature/CodeResources" ] || { echo "CodeResources fehlt" >&2; exit 1; }
fi
echo "Ad hoc signiert: $app"
