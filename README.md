# DTF Sheet Studio v2

**Free, private DTF gang-sheet builder for small shirt businesses.** Plan a 1-meter film, pair fronts and backs for each shirt, estimate profit, and export transparent high-resolution PNGs. Works on phone and desktop with no account, subscriptions, paid API, or artwork uploads to a server.

Website (once GitHub Pages is enabled): https://edwardfelicia.github.io/dtf-sheet-studio/

> IMPORTANT: This software cannot certify files for a particular DTF printer. Confirm dimensions, margins, cutting space, accepted file format, RIP mirroring, RGB/CMYK requirements, color profiling, white ink and print sample with the shop before paid printing.

## Quick start / Madaling gamitin

1. Open the website on phone or PC.
2. Select the printing shop's film size (default **22 × 39 inches**, about 1 meter long), margins and cutting gap.
3. Under **Create shirt design set**, upload a front and/or back artwork. Transparent PNG is strongly recommended. Specify each design's **visible printed width** and the **quantity of complete shirts**.
4. Select **Add set to order**. Repeat for other designs, or insert a reusable template.
5. Compare three layout plans and choose the arrangement using the fewest sheets. Each shirt's front and back remain paired on the same sheet.
6. Check the **Profit dashboard** and **Print quality checks**. Drag individual pieces to reposition or rotate when needed.
7. Download the current sheet as a **transparent PNG**, or **All sheets as ZIP** for multi-sheet orders. The **watermarked proof is NOT for printing**.
8. Download a **Project backup** (.json) to work on another phone/PC, or use local saved orders.

Click **Try demo** for a sample order without uploading personal artwork.

## Included features

- Front/back pairing with optional sleeve prints or neck labels and exact quantities.
- MaxRects-inspired rectangle packing, optional 90-degree rotation, 4 candidate layouts and safe cutting gaps.
- Safe transparent-edge trimming based on visible image alpha, with approximate bounds and padding.
- Manual drag, numeric positioning, rotate and reset options.
- Overlap, safe margin and cutting-gap checks that block invalid printing.
- Approximate effective PPI checks and warnings for opaque backgrounds.
- True-size 150/300 PPI transparent RGB PNG export with PNG pixel-density (pHYs) metadata.
- Stripe-based streaming PNG compression to reduce giant-canvas memory use; multi-sheet ZIP.
- A watermarked, low-resolution proof image that cannot be confused with a production file.
- Estimated garment revenue, print sheets, shirt/press/other costs, gross profit and margin.
- Local reusable design templates, order autosaves and portable JSON backups.
- Per-sheet production checklist (design, printer approval, print, cut, press, pack).
- Offline-capable Progressive Web App shell after first successful online visit.
- Zero runtime dependencies. No backend or server account. MIT open source.

## What the percentages mean

Sheet coverage is the area of the artwork's visible **bounding rectangles** divided by usable sheet area. It is not colored ink coverage, a guaranteed global optimum, or proof of profit. The app does not irregularly nest silhouettes.

To prevent stranded pieces, a garment is counted only if every required front/back/extra print fits on one sheet. If a complete garment cannot fit, the app reports an error rather than printing just its front.

**Cost model:**

- Revenue = completed shirts per design × their selling price, summed across designs.
- Print cost = number of sheets × entered sheet printing cost.
- Garment costs = completed shirts × entered blank shirt, pressing and other per-shirt costs.
- Gross profit = revenue minus print cost and garment costs.
- Gross margin = gross profit divided by revenue.
- Potential avoided layout fees = number of artwork roles × old layout fee (separate, NOT added to gross profit).

Default peso prices are examples and must be replaced with actual numbers.

## Ask your DTF printing shop

- Are exact film dimensions 22 × 39 inches? What is the actual printable area?
- Do you accept transparent RGB PNG (or do you require another format)?
- What minimum gaps/margins and effective resolution do you need?
- Will the RIP handle mirroring, white ink underbase and color profiles?
- Will you waive any per-design layout fees for prepared gang sheets?
- Can we test one generated file before commercial production?

Use the [English + Tagalog printer checklist](PRINTER_CHECKLIST.md).

## Limitations and privacy

All uploaded art is processed locally in-browser. Files, projects and templates remain on that device in IndexedDB, not on a server. **Clearing browser data can erase saved work**: make portable backups. There is no cloud sync, so projects must be moved manually between phone and PC.

A 22 × 39-inch sheet at 300 PPI is 6600 × 11700 pixels (about 77 million pixels). Stripe-based PNG export lowers memory use but does not guarantee success on older phones. Use a PC for very large/critical print jobs or download sheets separately.

This app does **not** remove opaque backgrounds, make CMYK/PSD output, add a printer white underbase, perform garment-mirroring automatically, guarantee DTF colors, or replace the supplier's RIP software. Transparent-edge trimming is approximate and should be inspected.

Rotating artwork changes orientation, **not** mirroring. Actual heat-transfer settings and printing compatibility depend on the supplier.

## Host with GitHub Pages

This repo is a complete static site, with no build command. To enable a public URL, go to this repository's Settings → Pages, select **Deploy from a branch**, choose **main** with folder **/(root)**, and Save.

After a successful deployment: https://edwardfelicia.github.io/dtf-sheet-studio/

Run local automated tests with **npm test** (Node 22 or newer). Check syntax with **npm run check**. To preview the site locally, start a static HTTP server such as Python's built-in http.server on port 8080, then visit localhost:8080.

## License

[MIT](LICENSE). Free to use, modify, host, and share. Contributions welcome.
