# DTF Layout — Simple 1-Meter Gang Sheet Builder

A free, mobile-friendly layout tool for preparing DTF artwork on a **22 × 39 inch (approximately 1-meter-long) sheet**. This app focuses on one job: **upload images, make the most of the sheet, and download it for printing**. No paid subscriptions, no account, no uploaded designs on a server.

**Open the website:** https://edwardfelicia.github.io/dtf-sheet-studio/

## How to use / Paano gamitin

1. **Add images** — Select the artwork you want to print (PNG with a transparent background is recommended).
2. **Copies + print width** — For each design, enter how many copies to print and how wide it should print. In **Step 2**, choose **inches (in)**, **centimeters (cm)**, or **millimeters (mm)** in **Units for all measurements**. It changes all displayed measurement units together without resizing any artwork. For mixed units, open **Sheet sizes & individual units** in Step 2: choose a separate unit for film width, length, safe edge, or cutting gap; expand **Units for each design’s print width** to select a unit for a specific design. Edit its width in Step 1 using that chosen unit.
3. **Auto-arrange and inspect** — Use **＋ / − / Fit** in Step 2 to magnify the film on a phone or PC. When zoomed, **drag the sheet with one finger or the mouse to pan**. With **Move designs** enabled, dragging visible artwork moves that design, but dragging blank film (including transparent holes inside outlines) pans without moving a design. Two-finger pinch zoom is supported as well. Zooming is display-only and does **not** change real print sizes or export resolution. The app fits artwork automatically. For transparent PNGs and smaller jobs, it also checks **irregular silhouettes** (stars, crosses and other unusual shapes), letting designs use the transparent empty areas around each other where clearance is safe. On heavier jobs or unsupported images, it falls back to reliable rectangle packing. You can also tap **Move designs** to drag prints manually and **Auto-arrange** to reset.
4. **Remove background only when you want to** — The **Auto-remove on open** switch in Step 2 is **OFF by default**. With it off, opening **Remove background** shows the untouched original; tap **Auto remove** yourself to preview a plain-color cutout. You can deliberately switch auto-on for future image openings, but it still makes only a preview, **never** an automatic edit to the actual project. Complex backgrounds have a separate **Improve with AI** button; the AI model is not downloaded without confirmation. Use **＋ / − / Fit** and **Show original (before)** to compare details. Open **Fix manually** only if you need the finger eraser or restore brush. Tap **Use this image** to apply or **Cancel** to keep the unchanged original.
5. **Optional Fill empty space** — Only if you want extra prints, tap **Fill empty space** and confirm. It preserves every requested quantity and never buys/adds another sheet; toggle it off to remove extras. Then select **Prepare PNG** (or **Prepare all sheets (ZIP)**). Once **File ready** appears, tap **Save PNG / ZIP**. For large files, the app prefers a locally served attachment when available. Try the alternate link, **Save to selected folder**, or **Share / Save to Files** if supported. The ready file can be saved again without rendering until you change the layout, select another PNG sheet, close it, or prepare a replacement.

The app still has just three visible steps. The background editor appears only when you open it. Auto-removal is optional and defaults to off, even on projects created in older versions. Printer sizes and every unit control are inside **Step 2** (the sheet settings are initially collapsed). Step 3 has only printing downloads and optional editable backups under **Save or reopen this layout**.

**22 × 39 inches is only the starting film size**. Tap **Edit size** in Step 2 to enter your printer's actual width and length (inches, cm or mm), or tap **Reset to default** to return to 22 × 39 inches. The film dimensions can be changed for each order. Each copy keeps its actual print size; the tool does **not** shrink the art just to make more fit. It trims **transparent** padding automatically when importing images. Complex translucent or very fine outlines are approximated on a 2.54-mm grid; this is not perfect contour nesting and must be checked before printing. Filling the remaining film is optional because unneeded extra copies do not necessarily save money.

## Install on Android or iPhone (free)

Open **https://edwardfelicia.github.io/dtf-sheet-studio/** on the phone. A small **Install DTF Layout** invitation appears when the app is opened in a mobile browser. The invitation is optional and can be dismissed without interrupting the editor. It will not appear if the app is already running from the Home Screen.

- **Android:** Tap **Install app** if the browser supports it. If the browser can't open the native install prompt, tap **How to install**; in Chrome use **⋮ → Install app** or **Add to Home screen**, then confirm.
- **iPhone:** Tap **How to add**. Open the website in Safari, then tap **Share → Add to Home Screen → Open as Web App → Add**. iOS doesn't let a website force this popup.
- If the link was opened inside a messaging-app mini-browser, open it in **Chrome or Safari** first.

Once installed, DTF Layout appears as an icon alongside other phone apps. Its core tools can reopen offline **after they have been cached on that device**; optional AI background removal needs a one-time model download. Future website updates do not require reinstalling the app: open it online (or refresh) to get the latest version. Editable layouts are still stored on that phone, so download a JSON backup before deleting browser or app data.

## Print safety

Ask the printing shop to confirm:
- Exact sheet dimensions, usable width, minimum cutting gap and edge margins.
- Whether they accept **transparent RGB PNG at actual print dimensions**.
- Which resolution they require, typically around 300 PPI at physical size.
- Whether their RIP handles mirroring, color profiles and white ink underbase.

A solid JPG or PNG background **will print unless you remove it first**. The new background editor can cut out uniform backgrounds automatically, optionally use on-device AI for more difficult images, or let you erase and restore by hand. Always check fine text, outlines and colors before applying. Low-resolution artwork prompts a warning. Files are not guaranteed to be approved by every DTF printer; do a test print before paid jobs.

A 22 × 39 inch sheet at 300 PPI is 6600 × 11700 pixels. PNG export uses memory-saving tiled stripes and reversible row filters to reduce compressible file sizes without changing pixels. The alternative attachment route uses temporary local Cache Storage, not a server upload. It requires the updated controlling service worker and enough local storage; ordinary and supported native save options remain available. For critical jobs, use a modern desktop browser.

## Privacy and backups

Uploaded artwork is processed locally in the browser. The current layout is saved on the device using IndexedDB. **Clearing browser data can erase saved layouts**. Open **Save or reopen this layout** to download a portable JSON backup, then import it on another phone or computer. No cloud account is required.

## Download troubleshooting

The top-right corner displays the running app version, even while scrolling. If a download fails, tap **Download not working? Copy report** before closing the app. The report contains only coarse browser/OS, app/cache versions, print size and resolution, available save methods, and observed error categories; no private artwork, filenames, URLs or raw error messages. Send the copied text to support yourself. An ordinary browser download or local attachment response is not proof that the file was saved.

## Production support and recovery

Step 3 includes **Recover a saved layout** and **App health & support**. Saved records and eligible previous checkpoints can be opened as copies. The health panel shows the app version, offline cache status, and a local diagnostic report that you may copy yourself. No automatic telemetry is sent. Important orders still need a portable JSON backup; browser storage can be cleared or evicted. For release operations, recovery limitations, monitoring, and rollback see [OPERATIONS.md](OPERATIONS.md) and [CHANGELOG.md](CHANGELOG.md).

## Open source and hosting

The core app has no runtime dependencies and uses plain HTML, CSS and JavaScript plus native Canvas, CompressionStream and IndexedDB APIs. Optional **AI background removal** loads **ONNX Runtime Web** (MIT) and the **ISNet int8** model (Apache-2.0). The model is around **47 MB** on first use and may be too slow for older phones; an internet connection is needed to download it. The app processes images locally and does not send artwork to an inference API. The fast solid-color remover and manual correction work without downloading AI. See [third-party notices](THIRD_PARTY_NOTICES.md). The packing algorithm and PNG export code are in [src/](src/). MIT-licensed — see [LICENSE](LICENSE).

This is a static website: no build command or paid service is required. For GitHub Pages, use Settings → Pages → Deploy from a branch → main → root folder.

For developers, run tests with Node 22 or later: \`npm test\` (algorithm and file export) and \`npm run check\` (syntax). Browser smoke tests run in GitHub Actions and use Playwright only during testing.

All quantities and real film/design sizes are saved internally in inches regardless of display units. The global unit and per-field overrides are saved with the project backup. **First-run feedback** is particularly welcome on mobile upload, image sizes, copies, layout quality, download speed, and printer acceptance.
