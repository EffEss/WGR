#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
watch="ios/iDrizzleWatch Watch App"
mkdir -p build/watch-tests
cp "$watch/WeatherMaps.json" build/watch-tests/
xcrun swiftc -swift-version 5 "$watch"/WindService.swift tests/WatchWindTests.swift -o build/watch-tests/wind
build/watch-tests/wind
xcrun swiftc -swift-version 5 "$watch"/Regional*.swift tests/WatchRegionalTests.swift -o build/watch-tests/regional
build/watch-tests/regional "$@"
xcrun swiftc -swift-version 5 "$watch"/{Regional*,RadarService,GIFImage,WeatherMap}.swift \
    tests/WatchCacheTests.swift -o build/watch-tests/cache
build/watch-tests/cache
