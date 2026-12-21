# Publishing iDrizzle to the App Store

## Testing 3.1

The **iDrizzle** scheme embeds two targets. **iDrizzleWatch** runs the native Watch companion. **iDrizzleClip** opens the interactive Chicago tour on iPhone. All three targets use the marketing version and build number from project settings. The 3.1.0 Android and Windows packages use build 29. Apple build 30.0001 updates the Watch icon. The 3.1.0 tag skips the Apple upload because the release workflow ran manually.

Open `ios/iDrizzle.xcodeproj` with Xcode 26.5 or later. Select an installed simulator and run the corresponding scheme. Xcode builds the phone and Clip pages from the same sources with the bundled, MIT-licensed omggif 1.0.10 decoder. The tracked `Drizzle.xcconfig` optionally reads `Local.xcconfig`. A missing team override is fine on a simulator.

For the Watch, select **iDrizzleWatch** and run directly on the paired Watch simulator with **⌘R**. You can do this even if the iPhone simulator shows a pending install. Tap the region name to open the map list and the playback, wind, refresh and info controls. The header shows the scan time when available and the fetch time for GIFs with a printed clock. **IR** indicates satellite imagery.

For repeatable captures, run `bash tests/capture-apple.sh watch`, `bash tests/capture-apple.sh watch-small` or `bash tests/capture-apple.sh clip` on a Mac with the corresponding simulator models. The script creates temporary simulators and writes PNGs to `build/screenshots`.

* **Watch** — choose a paired watchOS 26.5+ simulator. Check USA → North Central → Illinois, double-tap and drag, then try Canada, Europe, India, Japan and Singapore. The Watch requests one region at a time. Regional radar loops show up to six actual observations spanning up to 45 minutes. Other international maps show infrared cloud imagery at the publisher's cadence. If a radar feed fails, an offline label identifies a cached loop or the Watch switches to a labeled satellite view. Sirocco GIFs retain their own printed clocks and show the latest available station wind. Other radar frames use reports available at scan time. The picker remembers the last selection.
* **Refresh** — tap refresh within five minutes, leave for five minutes and resume, then try again offline. Check the fetch time and image. They must stay together. The source can legitimately return the same scan. Re-enable the network to check recovery.
* **Clip** — use a simulator without the full app installed. Run **iDrizzleClip**. Stop and replay the flight, rotate the screen, and try Reduce Motion. With Reduce Motion enabled the Clip goes straight to Chicago. The Get iDrizzle button under Info uses the system install overlay. Test that action and real invocation links on a device with a provisioned build. Check that a normal full-app launch still opens the world.
* **Automated checks** — on macOS run `bash tests/watch.sh` for offline fixtures or `bash tests/watch.sh --live` to also check current regional downloads. The unsigned iOS workflow verifies both embedded products. Rebuild the Sirocco catalog with `python3 ios/pack-watch.py` after changing the globe's source calibrations. The optional `ios/pack-watch-land.py` generator uses Shapely to regenerate the shipped basemaps. Normal builds need no extra Python packages.

### Before distributing 3.1

Use the existing team and app IDs. Register **com.idrizzle.app.ChicagoTour** as an App Clip associated with **com.idrizzle.app**, and provision all three targets. Verify the signed parent and Clip entitlements after export. See [Apple's App Clip instructions](https://developer.apple.com/documentation/appclip/creating-an-app-clip-with-xcode). Upload a new build only when ready, then [configure the default experience](https://developer.apple.com/help/app-store-connect/offer-app-clip-experiences/offer-a-default-app-clip-experience/) with an 1800 × 1200 header, subtitle and action. The simulator launch URL is a test input. Public links depend on Apple's configuration and approval.

## Shipping 3.0.0

The [signed Apple build](https://github.com/EffEss/WGR/actions/runs/50594780684) for iDrizzle 3.0.0 is **28.1111** for both the phone and its embedded watch app. [Commit a187be1](https://github.com/EffEss/WGR/commit/a187be1ae2faa4387f405ceec995ab9bdc7e5f49) includes the worldwide phone icon, resizable iPhone Duo window and default transport security. The watch companion retains the classic viewer. The earlier Windows and Android tag `v3.0.0` predates these Apple changes and was excluded from automatic Apple uploads.

Run the unsigned [iOS workflow](../.github/workflows/ios.yml) manually for simulator screenshots. Verify each capture visually before use. Slow simulator launches can cause a capture to show a different region than its filename suggests. On iPhone Duo, open a region on the outer display, unfold, rotate in both directions and close the device. Check that the same region remains visible and playback advances throughout.

For a 3.0 replacement build, increment `CFBundleVersion` in both 3.0 Apple targets together. Keep the existing iDrizzle listing for `com.idrizzle.app`. Choose one upload route.

- **From GitHub** run [iOS Release](https://github.com/EffEss/WGR/actions/workflows/ios-release.yml) manually on the verified release commit on `master`. This uses Xcode on a GitHub macOS runner and uploads the signed archive to App Store Connect. Check the signing secrets below first.
- **From a Mac** follow the [local build steps](../README.md#build-for-iphone-and-ipad), select the iDrizzle scheme and a generic iOS device, then use **Product → Archive**. In Organizer, select **Distribute App → App Store Connect → Upload**.

After [processing](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/), select the build on the existing app's version page. Check **Manually release this version**, screenshots, availability, privacy and metadata before [submitting for review](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app/). Approval then leaves the build waiting for a separate release action.

Other version tags matching `v*` currently trigger the signed upload automatically. Avoid pushing a new tag for a test.

---

## Opening 3.0 alongside an older Mac checkout

If Xcode still shows 2.3.8 and the working tree has local edits, leave that folder intact. Run the following from the original WGR checkout to open the exact 28.1111 source in a new folder. An existing, ignored signing config stays local.

```sh
(
  set -e
  git fetch origin a187be1ae2faa4387f405ceec995ab9bdc7e5f49
  git worktree add --detach ../WGR-3.0.0-28.1111 a187be1ae2faa4387f405ceec995ab9bdc7e5f49
  if [ -f ios/Local.xcconfig ]; then
    cp ios/Local.xcconfig ../WGR-3.0.0-28.1111/ios/Local.xcconfig
  else
    cp ios/Local.xcconfig.template ../WGR-3.0.0-28.1111/ios/Local.xcconfig
  fi
  cd ../WGR-3.0.0-28.1111
  python3 prototypes/direct-radar/pack-mobile.py ios/mrww.html
  open ios/iDrizzle.xcodeproj
)
```

If the team was set only in Xcode's project file, select it for the new checkout or fill in the new local config. Keep the existing bundle IDs. No signing credentials are needed for a simulator build.

## One-time setup

### 1. Register the bundle IDs

Apple Developer → *Certificates, Identifiers & Profiles → Identifiers* →
**+ → App IDs → App** (Explicit):

- `com.idrizzle.app` — iOS app
- `com.idrizzle.app.watchkitapp` — embedded watch app target

> Old `com.drizzle.*` identifiers from earlier attempts are permanently locked by
> Apple once they've touched the App Store and **cannot be deleted**. This is
> expected and harmless — they never conflict with the `com.idrizzle.*` IDs and
> can be ignored.

### 2. Create the iOS app record

App Store Connect → *My Apps → +*:

- **iDrizzle** bound to `com.idrizzle.app`

The watch app is delivered through the iOS app's archive (embedded watch content),
so there is no separate watch upload pipeline or `altool --upload-package` step.
Keep watch metadata/screenshots aligned in the iOS app's App Store Connect record.

### 3. Create an App Store Connect API key

App Store Connect → *Users and Access → Integrations tab → App Store Connect API*:

1. Click **+** to generate a key. Name it (e.g. `iDrizzle CI`), role **Admin**.
   The **Admin** role is required: cloud signing in CI (`-allowProvisioningUpdates`)
   has to create the Apple Distribution certificate and App Store provisioning
   profile, which the lesser *App Manager* role cannot do — it fails with
   `Cloud signing permission error` / `No profiles for 'com.idrizzle.app' were found`.
2. Note the **Key ID** (in the keys list) and the **Issuer ID** (shown above the list).
3. **Download** the `AuthKey_XXXXXXXXXX.p8` — you can only download it **once**.
   Keep it on your Mac, outside the repo.

---

## Required GitHub repository secrets

Add these under *Settings → Secrets and variables → Actions → New repository secret*:

| Secret | Where to get it |
| --- | --- |
| `DRIZZLE_DEVELOPMENT_TEAM` | Your 10-character Apple Developer **Team ID** (developer.apple.com → Membership details). Same value as local `ios/Local.xcconfig`. |
| `ASC_API_KEY_ID` | The API **Key ID** from the App Store Connect API keys list. |
| `ASC_API_ISSUER_ID` | The **Issuer ID** (UUID) shown above the API keys list. |
| `ASC_API_KEY_P8_BASE64` | The downloaded `.p8`, base64-encoded. |
| `WATCH_DIST_CERT_P12_BASE64` | Your Apple **Distribution** certificate **and private key** exported as a `.p12`, then base64-encoded. CI imports this cert into a temporary keychain so Xcode reuses it instead of trying to create a new distribution certificate each run. |
| `WATCH_DIST_CERT_PASSWORD` | The password you set when exporting the `.p12`. |

To produce the base64 value, run on your **Mac**:

```sh
base64 -i ~/Downloads/AuthKey_XXXXXXXXXX.p8 | pbcopy
```

That copies the encoded key to the clipboard so you can paste it into the secret.

### Generating the distribution certificate

CI uses automatic signing with `-allowProvisioningUpdates`, but a clean runner
still needs an Apple Distribution certificate + private key available in its
keychain so Xcode can reuse it (instead of trying to create a new one each run).
One-time setup:

1. In **Xcode → Settings → Accounts → (your team) → Manage Certificates… → + → Apple Distribution**, create/select your distribution cert, then right-click it →
   **Export Certificate** to save a `.p12` (set a password).
2. Base64-encode the `.p12` and store it in `WATCH_DIST_CERT_P12_BASE64`, and
   store the export password in `WATCH_DIST_CERT_PASSWORD`:

   ```sh
   base64 -i ~/Desktop/distribution.p12 | pbcopy
   ```

CI creates an unsigned archive. Xcode uses the distribution identity and App Store
Connect API key during export to sign both `com.idrizzle.app` and
`com.idrizzle.app.watchkitapp` and manage their provisioning profiles.

> The GitHub Action authenticates to Apple **solely** through these secrets.
> It does not use Xcode's GitHub connection or your Apple ID login — the CI runner
> is a clean macOS VM that knows nothing about your accounts beyond these values.

---

## App Store Connect checklist

- Keep the existing listing, companion bundle ID and Weather category.
- Check App Privacy and the [privacy policy URL](https://github.com/EffEss/WGR/blob/master/docs/PRIVACY.md) against the weather providers and network behavior of this build. Review age rating, accessibility, export compliance and any region-specific requirements.
- Review **Pricing and Availability** for the [selected storefronts](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/manage-availability-for-your-app-on-the-app-store/). [China mainland declarations](https://developer.apple.com/help/app-store-connect/manage-compliance-information/view-china-mainland-compliance-information) and territory selection are separate.
- Use original-resolution iPhone and iPad captures from [the screenshot directory](../Assets/screenshots/mrww) where they meet the [current specifications](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/). Verify companion screenshots against the watch app.
- Review the icon in the archive, confirm the support URL and test the production configuration on a device.

### Suggested release notes

Drizzle now covers the world. Rotate the globe, zoom in to your town and replay recent radar where available. Follow wind arrows from nearby stations, check local scan times and see how much weather data you downloaded. Satellite imagery shows clouds in areas without ground radar.
