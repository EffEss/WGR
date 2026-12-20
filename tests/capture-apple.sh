#!/bin/bash
# Run each target on a fresh simulator. The Clip needs an iPhone without the full app.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/screenshots
xcodebuild -version
xcrun simctl list runtimes

runtime() {
    # Exclude hardware-specific builds such as iOS-27-2-iPhone19-4.
    xcrun simctl list runtimes -j | jq -r --arg os "$1" '
        [.runtimes[] | select(.isAvailable and (.identifier | test("SimRuntime[.]" + $os + "(-[0-9]+)+$")))]
        | sort_by(.version | split(".") | map(tonumber)) | last.identifier // empty'
}

create() {
    local type
    # The global device list also includes hardware retired by this runtime.
    type=$(xcrun simctl list -j | jq -er --arg id "$1" --arg model "$2" '
        [.runtimes[] | select(.identifier == $id) | .supportedDeviceTypes[]?
         | select(.name | test($model)) | .identifier] as $supported
        | [.devices[$id][]? | select(.isAvailable and (.name | test($model))) | .deviceTypeIdentifier] as $installed
        | $installed[0] // $supported[0] // error("No compatible " + $model + " on " + $id)') || return 1
    echo "Creating $type on $1" >&2
    xcrun simctl create "Drizzle $3" "$type" "$1"
}

phone=$(create "$(runtime iOS)" '^iPhone 17 Pro$' Phone)
trap 'xcrun simctl delete "$phone"; if [[ -n "${watch:-}" ]]; then xcrun simctl delete "$watch"; fi' EXIT
case "${1:-}" in
    watch|watch-small)
        if [[ -z "$(runtime watchOS)" ]]; then xcodebuild -downloadPlatform watchOS; fi
        model='^Apple Watch .*49mm'
        if [[ $1 == watch-small ]]; then model='^Apple Watch Series 1[0-9] .*42mm'; fi
        watch=$(create "$(runtime watchOS)" "$model" Watch)
        xcrun simctl pair "$watch" "$phone"
        xcrun simctl boot "$phone"
        device=$watch
        scheme=iDrizzleWatch
        platform=watchOS
        app="Release-watchsimulator/iDrizzleWatch Watch App.app"
        ;;
    clip)
        device=$phone
        scheme=iDrizzleClip
        platform=iOS
        app=Release-iphonesimulator/iDrizzleClip.app
        ;;
    *) echo 'Usage: bash tests/capture-apple.sh watch|watch-small|clip' >&2; exit 2 ;;
esac

xcrun simctl bootstatus "$device" -b &
boot=$!
xcodebuild -quiet -project ios/iDrizzle.xcodeproj -scheme "$scheme" \
    -configuration Release -destination "platform=$platform Simulator,id=$device" \
    -derivedDataPath build/sim DRIZZLE_DEVELOPMENT_TEAM="" CODE_SIGNING_ALLOWED=NO build
app="build/sim/Build/Products/$app"
bundle=$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")
wait "$boot"
xcrun simctl install "$device" "$app"
capture() {
    xcrun simctl io "$device" screenshot "build/screenshots/$1.png"
    kill -0 "${launch##* }"
}
if [[ $1 == watch* ]]; then
    # Launch arguments override AppStorage for this process only.
    for region in USA IL world EUROPE; do
        # Give watchOS time to close the previous scene before the next launch.
        # A busy Simulator can reject a combined terminate-and-launch request.
        if [[ $region != USA ]]; then
            xcrun simctl terminate "$device" "$bundle"
            sleep 2
        fi
        args=(launch "$device" "$bundle" -map "$region" -wind YES)
        if ! launch=$(xcrun simctl "${args[@]}" 2>build/watch-launch.log); then
            cat build/watch-launch.log >&2
            grep -q 'Scene update failed' build/watch-launch.log || exit 1
            sleep 5
            launch=$(xcrun simctl "${args[@]}")
        fi
        sleep 10
        capture "$1-$region-1"
        sleep 6
        capture "$1-$region-2"
    done
else
    launch=$(xcrun simctl launch "$device" "$bundle")
    # Sample the Clip's actual launch animation and settled live Chicago view.
    for frame in {01..12}; do
        sleep 1
        capture "clip-$frame"
    done
    sleep 10
    capture clip-chicago

    # Record a warm launch separately so screenshot requests don't stall the flight.
    python3 - "$device" "$bundle" <<'PY'
import signal, subprocess, sys, time

device, bundle = sys.argv[1:]
sim = ["xcrun", "simctl"]
with subprocess.Popen(sim + ["io", device, "recordVideo", "--codec=h264", "--force",
                             "build/screenshots/Chicago-tour.mp4"]) as video:
    try:
        time.sleep(2)
        subprocess.run(sim + ["launch", "--terminate-running-process", device, bundle], check=True)
        time.sleep(32)
    finally:
        video.send_signal(signal.SIGINT)
        try:
            video.wait(timeout=30)
        except subprocess.TimeoutExpired:
            video.kill()
            raise
PY
    test -s build/screenshots/Chicago-tour.mp4
fi
