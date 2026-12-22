# Drizzle

The best*, smallest, worldwide weather application ever made.

<p align="center">
  <img src="Assets/appicon_mrww_256.png" alt="Drizzle globe icon with a black outline around the radar drop" width="152">
</p>

<p align="center">
  <strong>Drizzle 3.1.1 Worldwide</strong><br>
  <a href="https://github.com/EffEss/WGR/releases/download/v3.1.1/Drizzle.exe">Windows x64 · 862 KB</a> &nbsp; · &nbsp;
  <a href="https://github.com/EffEss/WGR/releases/download/v3.1.1/Drizzle_v3.1.1.apk">Android APK · 874 KB</a> &nbsp; · &nbsp;
  <a href="https://apps.apple.com/app/id6775106474">iPhone and iPad · 928 KB</a><br>
  <a href="#how-it-stays-small">Compare download sizes</a> &nbsp; · &nbsp;
  <a href="https://github.com/EffEss/WGR/releases/tag/v3.1.1">Release notes</a>
</p>

**Is that rain moving toward me? Which way is the wind blowing?** Drag the globe to your part of the world. Watch the last few scans, then zoom in until you can pick out your town. No ads, accounts, or location permission.

![Drizzle showing an Atlantic cloud band, US radar and wind on the globe](Assets/screenshots/mrww/world.png)

## What it does

- **Follow the rain.** Click or tap to zoom. Drag to pan. Scroll or pinch for finer control. Drizzle loads the most detailed available observations as you move.
- **Replay the last 45 minutes** where the feed provides that much history. Drag the slider or hold **Shift** and scroll to step through scans. The clock follows the center of the map. The footer shows the available history, latest scan and weather data downloaded this session.
- **Read the wind.** Arrows point downwind and get longer as wind speed increases. Look under **Info** for the mph key, feed times, source links and a guided flight to Chicago.
- **Check coverage.** The title identifies radar and satellite views. Satellite colors show cloud-top temperature. A cold cloud can pass overhead without dropping any rain.

## Screenshots

### Windows

| United States · Doppler radar | Chicago · Lake Michigan winds |
| :---: | :---: |
| [![US radar](Assets/screenshots/mrww/usa.png)](Assets/screenshots/mrww/usa.png) | [![Chicago city markers and surface winds](Assets/screenshots/mrww/chicago.png)](Assets/screenshots/mrww/chicago.png) |

Zooming in keeps the same globe under the radar. Wind arrows fade in as individual towns come into view.

### Android

<p align="center">
  <a href="Assets/screenshots/mrww/android.png"><img src="Assets/screenshots/mrww/android.png" alt="Drizzle on a Pixel 6 emulator in portrait" width="27%"></a>
  <a href="Assets/screenshots/mrww/android-landscape.png"><img src="Assets/screenshots/mrww/android-landscape.png" alt="Drizzle on a Pixel 6 emulator in landscape" width="67%"></a>
</p>

Rotate the phone for a wider view. The controls stay clear of the camera cutout in both orientations.

### iPhone and iPad

<p align="center">
  <a href="Assets/screenshots/mrww/iphone.png"><img src="Assets/screenshots/mrww/iphone.png" alt="iDrizzle on an iPhone Pro Max simulator" width="32%"></a>
  <a href="Assets/screenshots/mrww/ipad.png"><img src="Assets/screenshots/mrww/ipad.png" alt="iDrizzle on a 13-inch iPad Pro simulator" width="52%"></a>
</p>

The same globe runs on both devices. Select either simulator screenshot to see the full resolution.

### Europe

![OPERA composite showing rain bands across Europe](Assets/screenshots/mrww/europe.png)

Select **Europe** for a quick overview. Zoom closer for the native 1 km grid. Open **Info → 2h Europe** for a longer loop when available. Those grids take more data to load than a US state GIF.

### Japan and Singapore

| Japan · JMA precipitation analysis | Singapore · NEA rain intensity |
| :---: | :---: |
| [![Rain across Japan](Assets/screenshots/mrww/japan.png)](Assets/screenshots/mrww/japan.png) | [![Storms around Singapore](Assets/screenshots/mrww/singapore.png)](Assets/screenshots/mrww/singapore.png) |

Regional sources use different color scales. **Info** identifies the active feed and its observation time.

## New in 3.1

Replay recent scans without repeatedly downloading the same European radar files. Drizzle keeps a bounded cache of compressed scans and reuses decoded frames when memory allows. Zoom in for smoother contours on numeric radar grids and sharper color boundaries on US Doppler maps. Japan now uses the tile levels that carry precipitation data.

On Apple Watch, tap the region name to change maps, toggle wind or refresh. The map fills the rest of the face. The new iPhone App Clip flies from the globe to Chicago.

<p align="center">
  <img src="Assets/screenshots/watch-3.1/World.png" width="28%" alt="Worldwide infrared imagery and wind on Apple Watch">
  <img src="Assets/screenshots/watch-3.1/Europe.png" width="28%" alt="European radar on Apple Watch">
  <img src="Assets/screenshots/watch-3.1/Illinois.png" width="28%" alt="Illinois radar on Apple Watch">
</p>

## Running Drizzle

| Platform | Drizzle 3.1.1 | Requirements |
| --- | --- | --- |
| Windows | `Drizzle.exe` · 861,696 bytes | Windows 10 or 11 x64 with Microsoft Edge WebView2 Runtime |
| Android | `Drizzle_v3.1.1.apk` · 873,987 bytes | Android 7 or later with an up-to-date WebView and WebGL |
| iPhone and iPad | [iDrizzle](https://apps.apple.com/app/id6775106474) | iOS or iPadOS 16.4 or later |
| Apple Watch | Regional radar, satellite imagery and wind | Paired Apple Watch with watchOS 26.5 or later |
| Garmin | [Original watch viewer](README-classic.md) | Unchanged in 3.1 |

Download the [portable Windows ZIP](https://github.com/EffEss/WGR/releases/download/v3.1.1/Drizzle_v3.1.1.zip) or run the EXE directly. The EXE is unsigned. For Android, the APK is the installable file. Store updates are distributed separately.

Internet access supplies new weather. The map, city labels, borders and time zones ship with the app. Available disk cache and offline playback vary by platform. See the [privacy policy](docs/PRIVACY.md).

**Windows is portable.** Drizzle keeps the WebView2 profile and cached weather in `Cache\Drizzle` beside `Drizzle.exe`. Use a writable folder. Close Drizzle before moving the folder with its cache. Copy just the EXE for a fresh start.

Microsoft reviewed the original Windows 3.0.0 submission and removed the false positive for that build. The [portable update](https://github.com/EffEss/WGR/releases/tag/windows-3.0.0-portable) only changes how Drizzle stores its local data. It leaves the original `%LOCALAPPDATA%\Drizzle-mrww` folder untouched.

## Where the weather comes from

The globe displays observations. On a slow or delayed feed, check the source times under **Info**. Wind comes from stations within 120 km. Readings fade after 20 minutes and disappear by 75 minutes. Gaps in the arrows indicate missing observations, even on a windy day.

| View | Source and detail |
| --- | --- |
| World | AccuWeather Sirocco enhanced infrared imagery shows cloud-top temperatures. The global product updates hourly. |
| United States | Sirocco Doppler mosaics progress from national to regional and state detail. NOAA MRMS supplies gridded reflectivity in supported areas including Alaska, Hawaii, Guam and the Caribbean. |
| Europe | EUMETNET OPERA publishes a five-minute reflectivity composite. Zoom from the overview to the native 1 km grid, or select the two-hour history. |
| Canada | ECCC GeoMet supplies six-minute observed rain-rate frames from its 1 km source composite. |
| Japan | JMA observed-time precipitation analysis tiles, with detail selected by zoom. |
| Singapore | NEA supplies five-minute observed rain-intensity images within 480 km of Singapore. |
| India | IMD MERCYCLO supplies observed CAPPI mosaics at 1 km altitude. The clock shows the frames IMD has published and flags an older latest scan. |
| Surface wind | Worldwide METAR station observations from the NOAA Aviation Weather Center bulk feed. Arrow coverage follows the available observations. |

## How it stays small

**Drizzle 3.1.1 downloads are under 1 MB on Windows, Android, iPhone, iPad and Apple Watch.** The Windows EXE is still 4.6 times the size of the [original US-only viewer](README-classic.md). It now carries a globe with 7,342 cities, 258 countries and territories, and 254,785 map vertices.

| Download | US-only | Worldwide 3.1.0 | Worldwide 3.1.1 |
| --- | ---: | ---: | ---: |
| Windows EXE | 187 KB | 866 KB | **862 KB** |
| Android APK | ~222 KB | 933 KB | **874 KB** |
| iPhone | ~176 KB | 1.52–1.55 MB | **928 KB** |
| iPad | — | 1.55 MB | **928 KB** |
| Apple Watch | — | 918–933 KB | **329–345 KB** |

Windows and Android sizes are the release files rounded to the nearest 1,000 bytes. The original mobile figures are estimates from the classic README. Apple’s figures are App Store Connect estimates for each device. Weather downloads and cache are separate.

The same globe and radar drop now appear on all three platforms. The 1024 px Apple icon shrank from 594,380 to 27,734 bytes. Compared with 3.1.0, Apple estimates **39–40% smaller downloads on iPhone** and **63–64% smaller downloads on Apple Watch**. Map detail and radar resolution are unchanged.

| Apple size estimate | 3.1.0 (30.1) | 3.1.1 (31.1111) |
| --- | ---: | ---: |
| iPhone installed | 2.14–2.18 MB | **1.56–1.57 MB** |
| iPad installed | 2.18 MB | **1.57 MB** |
| Apple Watch installed | 1.41 MB | **830–835 KB** |
| Universal download | 3.27 MB | **1.96 MB** |
| Universal installed | 4.30 MB | **2.98 MB** |

Apple reports the **Chicago Tour App Clip** separately. On iPhone, the 3.1.1 Clip is an 810 KB download and uses 1.43 MB once installed.

One WebGL viewer runs inside WebView2, Android WebView and WKWebView. The operating system supplies the browser engine. Drizzle packs the map coordinates losslessly and fetches weather on demand.

| Inside the Windows EXE | Bytes |
| --- | ---: |
| Coastlines, state lines and international borders | 384,748 |
| Country shapes for land and hit testing | 175,250 |
| City names, locations and display ranks | 68,332 |
| Globe, time zones, weather decoding and controls | 97,686 |
| Windows host, icon, manifest, version and alignment | 135,680 |
| **Total** | **861,696** |

## Building

### Windows

Install Visual Studio C++ Build Tools with the Windows SDK and Python 3.10 or later. From the repository root, run the following in PowerShell.

```powershell
.\build.ps1
.\out\Drizzle.exe
```

The build script fetches and verifies the WebView2 SDK. Use `.\build.ps1 -Classic` for the earlier flat viewer.

To check portable storage without launching the viewer, run `python prototypes/direct-radar/windows/test_portable.py` from an x64 Visual Studio Developer PowerShell.

### Android

The [Android workflow](.github/workflows/android.yml) packs the globe, enables R8 and resource shrinking, and verifies the signatures and contents of the APK and App Bundle. For a local test with JDK 21, Gradle 9.9.4 and the Android SDK installed, run the following.

```sh
cd android
python3 prepare.py
gradle -PdrizzleTestSigning=true assembleRelease
```

Only use a test key for local testing. The production workflow on `master` signs the APK and AAB with the configured upload key. See [Android release checks](docs/ANDROID-RELEASE.md).

### Build for iPhone and iPad

Open [ios/iDrizzle.xcodeproj](ios/iDrizzle.xcodeproj) with Xcode 26.5 or later. The [unsigned iOS build](.github/workflows/ios.yml) and local builds pack the globe automatically using the included GIF decoder. Simulator builds work without a team or local signing file.

For App Store submissions, use Xcode 27 or later with the iOS 27 SDK or later. The [release workflow](.github/workflows/ios-release.yml) selects Xcode 27.2 for releases after 3.1.1. Apple announced the April 2027 SDK requirement in notice ITMS-90725.

| 3.1 scheme | Simulator |
| --- | --- |
| **iDrizzle** | iPhone, Duo or iPad on a supported runtime |
| **iDrizzleWatch** | Paired Apple Watch running watchOS 26.5 or later |
| **iDrizzleClip** | iPhone or Duo, launching directly into the Chicago tour |

For device builds, copy [Local.xcconfig.template](ios/Local.xcconfig.template) to `ios/Local.xcconfig` if needed, then set your team. See [Apple testing and distribution](docs/PUBLISHING.md) for simulator checks and distribution steps.

### Projection notes

The [world calibration notes](docs/world-map-calibration.md), [regional fits](docs/world-map-calibration/regional-projections.json) and [Illinois city anchors](prototypes/direct-radar/illinois-calibration.json) document how source imagery lines up with the globe.

## Data and credits

- AccuWeather supplies the Sirocco radar mosaics and satellite imagery. Drizzle is an independent viewer. [AccuWeather terms of use](https://www.accuweather.com/en/legal)
- EUMETNET provides the OPERA composites under CC BY 4.0. Drizzle decodes, projects, and colors the reflectivity grid. [Open Radar Data](https://eumetnet.github.io/openradardata-documentation/) · [License](https://creativecommons.org/licenses/by/4.0/)
- Environment and Climate Change Canada supplies the Canadian rain-rate imagery. [ECCC GeoMet radar](https://eccc-msc.github.io/open-data/msc-data/obs_radar/readme_radar_geomet_en/)
- The Japan Meteorological Agency supplies the Japan precipitation analysis. Drizzle stitches and reprojects the published analysis tiles and uses observed timestamps. [JMA viewer](https://www.jma.go.jp/bosai/nowc/) · [JMA terms](https://www.jma.go.jp/jma/en/copyright.html)
- Singapore's National Environment Agency supplies the regional radar images. [Singapore government open data](https://data.gov.sg/)
- India Meteorological Department supplies the CAPPI imagery. [MERCYCLO](https://dss.imd.gov.in/dwr_img/GIS/marine.php)
- NOAA supplies MRMS reflectivity and the aviation surface observations. [MRMS](https://www.nssl.noaa.gov/projects/mrms/) · [Aviation Weather Center](https://aviationweather.gov/data/api/)
- Natural Earth supplies the public-domain world geography and populated places. PhotoStructure’s tz-lookup provides the compact geographic time-zone lookup. [Natural Earth](https://www.naturalearthdata.com/) · [tz-lookup](https://github.com/photostructure/tz-lookup)

See the [repository license](LICENSE) for Drizzle source code. Weather products remain subject to their providers’ terms.
