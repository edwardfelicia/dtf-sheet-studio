# DTF Layout — Simple 1-Meter Gang Sheet Builder

A free, mobile-friendly layout tool for preparing DTF artwork on a **22 × 39 inch (approximately 1-meter-long) sheet**. This app focuses on one job: **upload images, make the most of the sheet, and download it for printing**. No paid subscriptions, no account, no uploaded designs on a server.

**Open the website:** https://edwardfelicia.github.io/dtf-sheet-studio/

## How to use / Paano gamitin

1. **Add images** — Select the artwork you want to print (PNG with a transparent background is recommended).
2. **Copies + print width** — For each design, enter how many copies to print and how wide it should print. Choose **inches** or **centimeters** in the top corner. Switching units never changes actual print size.
3. **Auto-arrange** — The app fits artwork automatically. For transparent PNGs and smaller jobs, it also checks **irregular silhouettes** (stars, crosses and other unusual shapes), letting designs use the transparent empty areas around each other where clearance is safe. On heavier jobs or unsupported images, it falls back to reliable rectangle packing. You can also tap **Move designs** to drag prints manually and **Auto-arrange** to reset.
4. **Optional Fill empty space** — Only if you want extra prints, tap **Fill empty space** and confirm. It preserves every requested quantity and never buys/adds another sheet; toggle it off to remove extras. Then download the transparent PNG (or ZIP for multiple sheets).

The app still has just three visible steps. Print-shop values stay under **Printer settings**, and editable backups under **Save or reopen this layout**.

The default sheet is 22 × 39 inches. Each copy keeps its actual print size; the tool does **not** shrink the art just to make more fit. It trims **transparent** padding automatically when importing images. Complex translucent or very fine outlines are approximated on a 2.54-mm grid; this is not perfect contour nesting and must be checked before printing. Filling the remaining film is optional because unneeded extra copies do not necessarily save money.

## Print safety

Ask the printing shop to confirm:
- Exact sheet dimensions, usable width, minimum cutting gap and edge margins.
- Whether they accept **transparent RGB PNG at actual print dimensions**.
- Which resolution they require, typically around 300 PPI at physical size.
- Whether their RIP handles mirroring, color profiles and white ink underbase.

A solid JPG or PNG background **will print**; the app does not remove backgrounds. Low-resolution artwork prompts a warning. Files are not guaranteed to be approved by every DTF printer; do a test print before paid jobs.

A 22 × 39 inch sheet at 300 PPI is 6600 × 11700 pixels. PNG export uses memory-saving stripes, but older phones may still struggle with large files. For critical jobs, use a modern desktop browser.

## Privacy and backups

Uploaded artwork is processed locally in the browser. The current layout is saved on the device using IndexedDB. **Clearing browser data can erase saved layouts**. Open **Save or reopen this layout** to download a portable JSON backup, then import it on another phone or computer. No cloud account is required.

## Open source and hosting

No runtime dependencies. Built with plain HTML, CSS and JavaScript and the browser's native Canvas, CompressionStream and IndexedDB APIs. The packing algorithm and PNG export code are in [src/](src/). MIT-licensed — see [LICENSE](LICENSE).

This is a static website: no build command or paid service is required. For GitHub Pages, use Settings → Pages → Deploy from a branch → main → root folder.

For developers, run tests with Node 22 or later: \`npm test\` (algorithm and file export) and \`npm run check\` (syntax). Browser smoke tests run in GitHub Actions and use Playwright only during testing.

**First-run feedback** is particularly welcome on mobile upload, image sizes, copies, layout quality, download speed, and printer acceptance.
