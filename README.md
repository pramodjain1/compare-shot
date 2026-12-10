# compare-shot

`compare-shot` is a no-build Manifest V3 extension for capturing two full-page screenshots and reviewing their visual differences. Images and capture metadata stay in the local browser database; the extension makes no network requests.

## Load unpacked

1. Generate the required PNG icons with Node.js (no npm packages required):

   ```sh
   node scripts/generate-icons.mjs
   ```

2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Choose **Load unpacked** and select this project directory.
4. Open a regular website and click the compare-shot toolbar icon. Capture it as **Base**.
5. Open the updated page in another tab, click the icon, and capture it as **Target**.
6. Choose **Compare screenshots** to review the results.

The toolbar popup remembers captures and capture progress when closed and reopened. Use **Reset** in the popup to remove both saved screenshots and any current job state. Restricted Chrome pages, the Chrome Web Store, PDFs, and local files cannot be captured.

## Comparison controls

- **Diff Overlay** highlights changed pixels. Adjust the color threshold or include antialiased edge changes.
- **Side-by-Side** opens by default and shows Base, Target, and Diff with synchronized scrolling.
- **Fit to screen** is enabled by default to fit screenshots to each view's width. Turn it off for 100% pixel size; tall pages remain vertically scrollable.
- **Split Slider** overlays the screenshots and lets you adjust the split position and Target opacity.
- The changed-region list jumps to detected areas; toggle region outlines on or off.
- **Export diff PNG** saves the current diff image to your downloads.

Capture height is capped at 16,384 pixels to stay within safe canvas limits. A warning is shown when a capture is capped. Screenshots are captured viewport by viewport with a 150 ms settling delay and a rate limit of at least 600 ms between screenshot API calls.

## Package for the Chrome Web Store

Generate icons if needed, then from a shell with `zip` available run:

```sh
bash scripts/package.sh
```

The archive is written to `release/compare-shot-v0.1.0.zip`. The package script excludes repository metadata, release archives, this README, the privacy statement, and common operating-system junk. The Chrome Web Store submission should include the hosted contents of [PRIVACY.md](PRIVACY.md) as the privacy policy URL.

## Store submission checklist

- Confirm the generated icons are present and inspect the extension in `chrome://extensions`.
- Test Base capture, Target capture, popup reopening during capture, Reset, all three comparison modes, and PNG export.
- Confirm restricted-page errors are clear and tall captures show the cap warning.
- Upload `release/compare-shot-v0.1.0.zip` as the extension package.
- Host the privacy statement and enter its URL in the Web Store listing.
- Describe the `activeTab` and `scripting` permissions in the listing; no broad host access is requested.
