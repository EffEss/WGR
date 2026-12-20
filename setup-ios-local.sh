#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

# Simulator builds only need Xcode. Leave an existing signing override alone.
if [[ "${1:-}" == "--device" && ! -f ios/Local.xcconfig ]]; then
  cp ios/Local.xcconfig.template ios/Local.xcconfig
  echo "Set DRIZZLE_DEVELOPMENT_TEAM in ios/Local.xcconfig before building for a device."
fi
open ios/iDrizzle.xcodeproj
