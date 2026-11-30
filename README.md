# Drizzle Worldwide (MRWW)

The best*, smallest, worldwide weather application ever made.

![Drizzle Worldwide radar drop with Earth behind it](Assets/appicon_mrww_256.png)

Drizzle Worldwide puts recent weather observations on a globe you can rotate and zoom. Follow an Atlantic storm from orbit, then zoom into Illinois to see individual rain bands on the state radar. The verified Windows x64 build fits in one **900 KiB executable (921,600 bytes)**.

![World view showing satellite cloud bands over the Atlantic and observed wind arrows](Assets/screenshots/mrww/world.png)

## Running it

On Windows 10 or 11 x64 with Microsoft Edge WebView2 Runtime installed, open **drizzle-mrww.exe**. Internet access supplies new observations. The executable includes the map, borders, city names, and time-zone lookup. Each user’s downloaded weather is cached under `%LOCALAPPDATA%\Drizzle-mrww` for replay when offline.

Drag to rotate, scroll to zoom, and use **Shift + scroll** or the time slider to scrub the observations. **Chicago tour** turns on wind and flies from the whole Earth through the US and Illinois to Chicago. At regional zoom, timestamps follow the time zone at the center of the screen. Hover over the clock for UTC.

![Chicago and Lake Michigan showing Illinois radar echoes, city labels, local time and wind arrows](Assets/screenshots/mrww/chicago.png)

Wind arrows point downwind. Color and length use the mph legend, with the greatest variation between 5 and 25 mph. The globe draws up to 100 arrows, interpolated from surface stations within 120 km. Reports older than 20 minutes fade out by 75 minutes. A station reading represents conditions around the station; conditions along an individual road can differ.

## Radar coverage and freshness

The globe fetches observations for the region in view. The time slider normally spans up to 45 minutes, depending on the frames the publisher supplies. The displayed timestamp belongs to the observation. A delayed feed can return a successful download with an older scan.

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

![European storm band across central Europe rendered from native 1 km OPERA observations](Assets/screenshots/mrww/europe.png)

## Platform status

| MRWW target | Build status | Verified artifact size |
| --- | --- | --- |
| Windows x64 | Standalone globe built and tested, including live downloads and offline replay | 921,600 bytes (900 KiB) |
| Android | Globe integration and Actions build pending | Unmeasured |
| iOS | Globe integration and Actions build pending | Unmeasured |
| Apple Watch (watchOS) | Watch implementation and Actions build pending | Unmeasured |
| Garmin Connect IQ | Original Drizzle watch target only | No MRWW artifact |

The existing [Android workflow](.github/workflows/android.yml) and [iOS and watchOS workflow](.github/workflows/ios.yml) build the mobile projects in this repository. The Windows globe has its own renderer entry point and native feed transport. Mobile globe support requires wiring that functionality into each target and verifying its artifact. The [original Drizzle documentation](README-classic.md) covers the earlier viewers, screenshots, and sizes.

## Build the Windows globe

From the repository root, use Windows x64, Python 3.10 or later, NuGet CLI, and Visual Studio C++ Build Tools with the Windows SDK. The build uses Python’s standard library. Python and the build tools are only needed on the build machine.

```powershell
nuget install Microsoft.Web.WebView2 -Version 1.0.3179.45 -OutputDirectory deps
python prototypes/direct-radar/windows/build.py
.\out\drizzle-mrww.exe
```

The [Windows packager](prototypes/direct-radar/windows/build.py) embeds the shared WebGL viewer and compressed geography as executable resources. WebView2 provides the renderer. Weather frames download on demand, so the size above measures the executable alone. The user profile, runtime, and changing weather cache have separate disk footprints.

Projection work is documented in the [world calibration notes](docs/world-map-calibration.md), [regional fits](docs/world-map-calibration/regional-projections.json), and [Illinois city-anchor check](prototypes/direct-radar/illinois-calibration.json).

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
