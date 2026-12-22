#!/usr/bin/env bash
# Run on a disposable Linux runner with KVM and an Android SDK.
set -euo pipefail
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_AVD_HOME="$RUNNER_TEMP/drizzle-avds"
mkdir -p smoke "$ANDROID_AVD_HOME"
image='system-images;android-36;google_apis;x86_64'
sdkmanager 'emulator' "$image" > smoke/sdk.log
echo no | avdmanager create avd -f -n drizzle -k "$image" --device pixel_6 -p "$ANDROID_AVD_HOME/drizzle.avd"
test -s "$ANDROID_AVD_HOME/drizzle.avd/config.ini"
# Some SDKs write the index under ~/.config even with an explicit device path.
if [[ ! -s "$ANDROID_AVD_HOME/drizzle.ini" ]]; then
  printf 'avd.ini.encoding=UTF-8\npath=%s/drizzle.avd\ntarget=android-36\n' "$ANDROID_AVD_HOME" > "$ANDROID_AVD_HOME/drizzle.ini"
fi
emulator -list-avds | grep -Fx drizzle
emulator -avd drizzle -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader > smoke/emulator.log 2>&1 &
pid=$!
trap 'adb emu kill || true' EXIT
sleep 4
kill -0 "$pid" || { cat smoke/emulator.log; exit 1; }
timeout 180 adb wait-for-device
for i in {1..100}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
  sleep 2
done
adb shell input keyevent 82
# A brand-new AVD shows Android's full-screen hint over the first map.
adb shell settings put secure immersive_mode_confirmations confirmed
adb install artifacts/drizzle-mrww.apk
# Capture the installed package icon in both the launcher and App info.
for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
  adb shell settings put global "$scale" 0
done
dump_screen() {
  for attempt in {1..5}; do
    if adb shell uiautomator dump "/sdcard/$1.xml" | grep -q 'dumped to' &&
       adb pull "/sdcard/$1.xml" "smoke/$1.xml"; then return 0; fi
    sleep 3
  done
  return 1
}
adb shell input keyevent HOME
sleep 10
adb shell input swipe 540 1800 540 300 300
sleep 6
dump_screen launcher || true
adb exec-out screencap -p > smoke/launcher.png
adb shell am start -W -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:com.drizzle.app
sleep 6
dump_screen app-info || true
adb exec-out screencap -p > smoke/app-info.png
adb shell input keyevent HOME
if [[ ${1:-} == --launcher ]]; then
  adb shell am start -W -n com.drizzle.app/.MainActivity
  sleep 20
  adb shell pidof com.drizzle.app
  adb exec-out screencap -p > smoke/foreground.png
  exit 0
fi
start() {
  adb shell am start -W -n com.drizzle.app/.MainActivity
  sleep 18
  adb shell pidof com.drizzle.app
  if [[ "$1" == foreground ]]; then
    dump_screen first
    if grep -q 'com.android.systemui:id/immersive_cling_title' smoke/first.xml; then
      adb shell input tap 925 627
      sleep 3
    fi
  fi
  adb exec-out screencap -p > "smoke/$1.png"
  adb shell dumpsys meminfo com.drizzle.app > "smoke/$1.txt"
}
start foreground
# Select Chicago with the region picker, then check that it survives a stop.
adb shell input tap 145 205
sleep 2
dump_screen picker
point=$(python3 - <<'PY'
import re, xml.etree.ElementTree as xml
for node in xml.parse("smoke/picker.xml").iter("node"):
    if node.get("text") == "Chicago":
        x, y, right, bottom = map(int, re.findall(r"\d+", node.get("bounds")))
        print((x + right) // 2, (y + bottom) // 2)
        break
else:
    raise SystemExit("Could not open the globe region picker")
PY
)
adb shell input tap $point
sleep 16
adb exec-out screencap -p > smoke/region.png
adb shell dumpsys meminfo com.drizzle.app > smoke/region.txt
adb shell input keyevent KEYCODE_HOME
sleep 5
adb shell dumpsys meminfo com.drizzle.app > smoke/background.txt
start resumed
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1
sleep 6
adb exec-out screencap -p > smoke/landscape.png
adb logcat -d -s AndroidRuntime:E chromium:E > smoke/errors.txt
if grep -q 'FATAL EXCEPTION' smoke/errors.txt; then exit 1; fi
grep 'TOTAL PSS' smoke/*.txt || true
