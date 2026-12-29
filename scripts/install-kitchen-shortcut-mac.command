#!/bin/bash
# Signs the bundled, credential-free Add to Kitchen Shortcut and opens it for
# import. Reads only files in this folder; contacts Apple for signing.
set -euo pipefail
if [[ "$(uname -s)" != Darwin ]]; then
  echo "Run this installer in Terminal on your Mac."
  exit 1
fi
bundle_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
shortcut_input="$bundle_dir/Add to Kitchen.unsigned.shortcut"
if [[ ! -f "$shortcut_input" ]]; then
  echo "Keep the installer and the unsigned Shortcut file together in the extracted folder."
  exit 1
fi
setup_dir=$(mktemp -d "${TMPDIR:-/tmp}/macro-engine-shortcut.XXXXXX")
/usr/bin/plutil -lint "$shortcut_input"
echo "Signing Add to Kitchen with Apple, then opening it for import."
/usr/bin/shortcuts sign --mode anyone \
  --input "$shortcut_input" \
  --output "$setup_dir/Add to Kitchen.shortcut"
/usr/bin/open "$setup_dir/Add to Kitchen.shortcut"
echo "Signed file: $setup_dir/Add to Kitchen.shortcut"
echo "When asked for the authorization header, paste the line Sync Macro Engine uses."
