# Drizzle and iDrizzle Privacy Policy

Effective December 20, 2026

Drizzle is an independent weather viewer. No account is needed. The app has no advertising or analytics SDKs. We do not sell personal information, track you across apps, or operate a server that receives your weather requests.

## Weather requests

The app uses HTTPS to request weather observations directly from data providers and their hosting services. Which providers receive requests depends on the platform, map view and layers you use. They may include [AccuWeather](https://www.accuweather.com/), [NOAA](https://www.nssl.noaa.gov/projects/mrms/), the [Aviation Weather Center](https://aviationweather.gov/data/api/), [EUMETNET](https://eumetnet.github.io/openradardata-documentation/), [Environment and Climate Change Canada](https://open.canada.ca/data/en/dataset/37aecae5-7783-4274-b595-df02aa003ac3), the [Japan Meteorological Agency](https://www.jma.go.jp/bosai/nowc/), [Singapore’s National Environment Agency](https://data.gov.sg/datasets/d_418e9ac3414fd927b7405631e0a7bc82/view) and the [India Meteorological Department](https://dss.imd.gov.in/dwr_img/GIS/marine.php).

Requests can identify a map region or tile, zoom level, weather product and observation time. Providers and hosts, including Amazon Web Services, ECMWF and CloudFerro, can receive your IP address, request time and technical headers such as the user agent. They may use this information to deliver the data and operate their services. They control their own logs and retention periods.

The map shows the area you choose. Drizzle does not request your GPS location or access your camera, microphone, photos or contacts. The globe calculates local time from the center of the map on your device.

## Local storage and deletion

The app may cache weather images, data and request URLs on your device for faster playback. These records can reveal which areas you viewed. Cached data may remain after the app closes until it is replaced, evicted or cleared. The app does not send your cache to us.

On Android, the app can keep the globe’s position and zoom in memory while it is in the background. Closing the globe’s WebView releases rendering resources but can leave its disk cache intact. To remove all local app data, open **Settings → Apps → Drizzle → Storage → Clear storage** or uninstall the app. Menu names vary by device. On iOS, deleting the app removes its local data.

On Windows, close the app before clearing its WebView2 profile. For portable builds, remove only `Cache\Drizzle` beside `Drizzle.exe`. The parent `Cache` folder may also contain classic Drizzle data. If you share the app, send just the EXE to keep your cached locations private. The original 3.0.0 build stored its profile separately in `%LOCALAPPDATA%\Drizzle-mrww`. The portable update leaves that folder untouched.

## External links and contact

When you follow an external link, the destination site receives your request and its privacy policy applies. For privacy questions, contact the maintainer through [Drizzle’s issue tracker](https://github.com/EffEss/WGR/issues). Issues are public. Please omit personal details.

Drizzle is a general-audience utility. We do not knowingly collect personal information from children. Updates to this policy will appear on this page with a revised effective date.
