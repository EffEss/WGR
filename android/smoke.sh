#!/usr/bin/env bash
# Run on a disposable Linux runner with KVM and an Android SDK.
set -euo pipefail
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
mkdir -p smoke
image='system-images;android-36;google_apis;x86_64'
sdkmanager 'emulator' "$image" > smoke/sdk.log
echo no | avdmanager create avd -f -n drizzle -k "$image" --device pixel_6
emulator -avd drizzle -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader > smoke/emulator.log 2>&1 &
trap 'adb emu kill || true' EXIT
timeout 180 adb wait-for-device
for i in {1..100}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
  sleep 2
done
adb shell input keyevent 82
adb install artifacts/drizzle-mrww.apk
start() {
  adb shell am start -W -n com.drizzle.app/.MainActivity
  sleep 10
  adb shell pidof com.drizzle.app
  adb exec-out screencap -p > "smoke/$1.png"
  adb shell dumpsys meminfo com.drizzle.app > "smoke/$1.txt"
}
start foreground
adb shell input keyevent KEYCODE_HOME
sleep 5
adb shell dumpsys meminfo com.drizzle.app > smoke/background.txt
start resumed
adb logcat -d -s AndroidRuntime:E chromium:E > smoke/errors.txt
if grep -q 'FATAL EXCEPTION' smoke/errors.txt; then exit 1; fi
grep 'TOTAL PSS' smoke/*.txt || true
