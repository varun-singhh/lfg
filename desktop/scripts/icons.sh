#!/bin/sh
# Generate the macOS app and tray icons from the existing LFG logo.
set -eu
cd "$(dirname "$0")/.."
npm run tauri icon ../plugin/lib/lfgcore/ui_assets/logo.svg