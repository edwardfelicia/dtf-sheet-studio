# DTF Layout — Simple 1-Meter Gang Sheet Builder

A free, mobile-friendly layout tool for preparing DTF artwork on a **22 × 39 inch (approximately 1-meter-long) sheet**. This app focuses on one job: **upload images, make the most of the sheet, and download it for printing**. No paid subscriptions, no account, no uploaded designs on a server.

**Open the website:** https://edwardfelicia.github.io/dtf-sheet-studio/

## How to use / Paano gamitin

1. **Add images** — Select the artwork you want to print (PNG with a transparent background is recommended).
2. **Copies + print width** — For each design, enter how many copies to print and how wide it should print. Choose **inches** or **centimeters** in the top corner. Switching units never changes actual print size.
3. **Auto-arrange** — The app fits artwork automatically. For transparent PNGs and smaller jobs, it also checks **irregular silhouettes** (stars, crosses and other unusual shapes), letting designs use the transparent empty areas around each other where clearance is safe. On heavier jobs or unsupported images, it falls back to reliable rectangle packing. You can also tap **Move designs** to drag prints manually and **Auto-arrange** to reset.
4. **Remove background (if needed)** — In Step 2, tap **Remove background** when a design has a white, black or other unwanted background. The app first tries fast, offline solid-color removal. For complex backgrounds it offers optional open-source AI. Check the transparent squares, and use **Erase** or **Restore** with your finger if needed. Press **Use this image** to update the gang sheet; the original physical print width is preserved.
5. **Optional Fill empty space** — Only if you want extra prints, tap **Fill empty space** and confirm. It preserves every requested quantity and never buys/adds another sheet; toggle it off to remove extras. Then download the transparent PNG (or ZIP for multiple sheets).

The app still has just three visible steps. The background editor appears only when you open it. Print-shop values stay under **Printer settings**, and editable backups under **Save or reopen this layout**.

The default sheet is 22 × 39 inches. Each copy keeps its actual print size; the tool does **not** shrink the art just to make more fit. It trims **transparent** padding automatically when importing images. Complex translucent or very fine outlines are approximated on a 2.54-mm grid; this is not perfect contour nesting and must be checked before printing. Filling the remaining film is optional because unneeded extra copies do not necessarily save money.

## Print safety

Ask the printing shop to confirm:
- Exact sheet dimensions, usable width, minimum cutting gap and edge margins.
- Whether they accept **transparent RGB PNG at actual print dimensions**.
- Which resolution they require, typically around 300 PPI at physical size.
- Whether their RIP handles mirroring, color profiles and white ink underbase.

A solid JPG or PNG background **will print unless you remove it first**. The new background editor can cut out uniform backgrounds automatically, optionally use on-device AI for more difficult images, or let you erase and restore by hand. Always check fine text, outlines and colors before applying. Low-resolution artwork prompts a warning. Files are not guaranteed to be approved by every DTF printer; do a test print before paid jobs.

A 22 × 39 inch sheet at 300 PPI is 6600 × 11700 pixels. PNG export uses memory-saving stripes, but older phones may still struggle with large files. For critical jobs, use a modern desktop browser.

## Privacy and backups

Uploaded artwork is processed locally in the browser. The current layout is saved on the device using IndexedDB. **Clearing browser data can erase saved layouts**. Open **Save or reopen this layout** to download a portable JSON backup, then import it on another phone or computer. No cloud account is required.

## Open source and hosting

The core app has no runtime dependencies and uses plain HTML, CSS and JavaScript plus native Canvas, CompressionStream and IndexedDB APIs. Optional **AI background removal** loads Hugging Face Transformers.js (Apache-2.0) and the **BiRefNet Lite** model (MIT). The fp16 model is around **115 MB** on first use and may be too slow for older phones; an internet connection is needed to download it. The app processes images locally and does not send artwork to an inference API. The fast solid-color remover and manual correction work without downloading AI. See [third-party notices](THIRD_PARTY_NOTICES.md). The packing algorithm and PNG export code are in [src/](src/). MIT-licensed — see [LICENSE](LICENSE).

This is a static website: no build command or paid service is required. For GitHub Pages, use Settings → Pages → Deploy from a branch → main → root folder.

For developers, run tests with Node 22 or later: \`npm test\` (algorithm and file export) and \`npm run check\` (syntax). Browser smoke tests run in GitHub Actions and use Playwright only during testing.

**First-run feedback** is particularly welcome on mobile upload, image sizes, copies, layout quality, download speed, and printer acceptance.
