# DTF Sheet Studio

Free browser-based DTF gang-sheet layout tool. Designed for phone and desktop, no login or paid API.

## Open the app

Once GitHub Pages is enabled, visit **https://edwardfelicia.github.io/dtf-sheet-studio/**.

## Quick start

1. Select your printer's sheet dimensions (default 22 × 39 inches).
2. Upload PNG artwork with a transparent background (JPG and WebP are also supported, but opaque backgrounds remain opaque).
3. Set the desired print dimensions of each image, duplicate as necessary, and choose **Auto-arrange**.
4. Review placement and effective resolution. Download a transparent sheet PNG, or save an editable JSON backup.
5. Have the print shop confirm sheet size, safe margins, image format, and color requirements **before using the export for paid printing**.

## Features

- 22 × 39 and 22 × 40 inch presets, plus custom sizes and margins
- PNG/JPG/WebP import, duplicate, drag, resize, auto-arrange
- 150/300 PPI output dimensions and approximate source-resolution warnings
- Local browser-based processing; downloadable PNG and editable JSON project files
- Responsive interface for phone and desktop; basic offline cache after the first online visit

## Known limitations

- The PNG export does not embed a guaranteed physical-size/DPI metadata tag; the printing shop must set/check physical print dimensions using the chosen preset and pixel count.
- 300 PPI at 22 × 39 inches is 6600 × 11700 pixels and may exceed phone memory. Use a desktop if export fails.
- Export is RGB PNG, not CMYK or PSD. It does not remove image backgrounds, perform color separation, or automatically prevent overlaps.
- Coverage is summed bounding-box area, not actual ink coverage, and can exceed 100% if images overlap.
- Project files include copies of images as embedded data; treat them as private and keep backups.
- Printer approval and a successful test print are required before treating any file as production-ready.

## Deploy

This repository is a static site. In GitHub **Settings → Pages**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`, then Save. The site will appear at the URL above after deployment succeeds. No build step is needed.

## Privacy and license

Art is processed locally in the browser, without an app backend, accounts or telemetry. Files are downloaded to your device. MIT licensed; see [LICENSE](LICENSE).
