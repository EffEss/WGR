# Drizzle Android release checks

## Before upload

- Verify the production APK and AAB use `com.drizzle.app`, a higher version code than the last Play upload, [target API 36 or higher](https://support.google.com/googleplay/android-developer/answer/11926878) and the globe assets. Check the [AAB upload signature](https://developer.android.com/studio/publish/app-signing) against Play Console. Debug signing is for local tests only.
- Keep R8 and resource shrinking enabled. Verify the uploaded bundle’s DEX size in App bundle explorer. Starting February 15, 2027, apps over 10 MB of DEX must meet 25% for each reported optimization, shrinking and obfuscation metric across all form factors. APK download size cannot establish this.
- Confirm that the [privacy policy](https://github.com/EffEss/WGR/blob/master/docs/PRIVACY.md) is public, opens in the app and matches the [Play Console policy URL and Data safety declaration](https://support.google.com/googleplay/android-developer/answer/10144311). Verify [source links and independence](https://support.google.com/googleplay/android-developer/answer/9514050) in the listing. Use Drizzle branding and avoid [misleading claims or government seals](https://support.google.com/googleplay/android-developer/answer/17006354).

## Memory checks

On a phone and tablet, try the Chicago tour, scrub Europe at 1 km, pan across Japan, then background and resume several times. Check that downloads stop, the WebView releases its resources and the globe returns to the same area. Compare memory across cycles with `adb shell dumpsys meminfo com.drizzle.app` and include the WebView renderer in profiling.

Starting February 15, 2027, check **Android vitals → Memory** by artifact, RAM tier and process state using daily P90 values over a rolling seven days. The [Play thresholds](https://support.google.com/googleplay/android-developer/answer/18852573) for the 4 GB tier are 2 GB foreground and 1 GB for user-perceived services and background for [anonymous RSS plus swap](https://developer.android.com/google/play/vitals/memory-usage). Check the other tiers individually. [Bitmap limits](https://developer.android.com/google/play/vitals/bitmap-memory-usage) are 200 MB for services and background and 400 MB cached across RAM tiers. Local tests cannot certify production P90. Review any [enforcement notices](https://support.google.com/googleplay/android-developer/answer/18948494) in Play Console.

## Suggested Play description

Explore recent weather on a globe. Zoom in for regional radar where available, replay recent observations and see wind arrows estimated from nearby surface stations. Satellite infrared shows cloud-top temperatures. It does not measure rainfall. Coverage, update frequency and playback history vary by region. Internet access is needed for new observations.

Drizzle is independent and does not represent any government or political entity. Weather sources include the following providers.

- AccuWeather — https://www.accuweather.com/
- NOAA radar and surface observations — https://www.nssl.noaa.gov/projects/mrms/ and https://aviationweather.gov/data/api/
- EUMETNET OPERA — https://eumetnet.github.io/openradardata-documentation/
- Environment and Climate Change Canada — https://open.canada.ca/data/en/dataset/37aecae5-7783-4274-b595-df02aa003ac3
- Japan Meteorological Agency — https://www.jma.go.jp/bosai/nowc/
- Singapore’s National Environment Agency — https://data.gov.sg/datasets/d_418e9ac3414fd927b7405631e0a7bc82/view
- India Meteorological Department — https://dss.imd.gov.in/dwr_img/GIS/marine.php
