# DTF Layout — Production operations

## Release and monitoring
- Production: https://edwardfelicia.github.io/dtf-sheet-studio/
- Releases are published from main by GitHub Pages. Check Test DTF Sheet Studio, Browser workflow smoke test and Pages build/deployment for each release.
- Production availability check runs every six hours, on successful github-pages deployment status events when delivered, and can be run manually from Actions. It compares critical deployed files against main. A failure may mean an outage, stale deployment or CDN delay; inspect the deployment before retrying. Scheduled jobs may be delayed or disabled by GitHub. Configure repository Actions notifications if alerts are needed.
- Runtime diagnostics are local and session-only. Users can explicitly copy a sanitized report from Step 3 → App health & support. Never request artwork or project JSON unless necessary and authorized.
- Version updates: change package.json, src/reliability.js, index.html and sw.js together; run npm run check and npm test, browser tests, then verify deployment. Users should save a backup and close all app windows before opening a waiting update.

## Large-file downloads
- Prepare the file, then select Save. Local attachment is preferred for files at least 50 MiB when available. Try the alternate link or native folder picker if supported. Browser download requests do not prove completion; the picker reports success after its write stream finishes.
- Attachment bytes are stored temporarily in an origin-local cache and never uploaded. Links expire after one hour; expired entries are removed on a subsequent visit or export. Closing an unused file removes its staged attachment. Storage eviction, browser restrictions or files above 512 MiB can disable this route; try one sheet at a time or a desktop. Do not clear site data to update the app.
- Save the layout, close all DTF Layout windows, and reopen online to activate the waiting service-worker release. Check the top-right version (v2.2.1 or later). Ask users who still cannot download to tap **Download not working? Copy report** before closing the app. Compare app, HTML shell and controlling service-worker versions; check coarse browser/OS, embedded browser, file size, available routes, attachment probe and response, error category, and user gesture. A local attachment response does not prove a file reached Downloads; an absent response is not conclusive evidence of blocking. No telemetry is transmitted automatically.

## Recover a layout
- Step 3 → Save or reopen this layout → Save editable layout exports a portable JSON file. Keep important backups outside browser storage.
- Step 3 → Recover a saved layout → Find saved layouts. Choose a saved record or previous checkpoint and open as a separate copy. Existing records are preserved.
- Only one preceding distinct checkpoint is kept for layouts whose old and new serialized snapshots are at most 8 MiB of characters. Quota pressure may prevent checkpoints. Browser data deletion, device loss and browser eviction can remove all local records. Visibility-change saving is best effort.
- If restoration fails, the last pointer is preserved at startup. Do not clear site data before trying recovery or importing a backup.

## Rollback
- Identify the last verified commit and compare it against main. Revert the faulty change with a new reviewed commit; do not force-push or delete user data.
- Ensure the rollback has a fresh service-worker cache name (never reuse an existing version's cache), consistent app version, and retains compatibility with project version 2. Run tests and check production deployment.
- Tell users to save JSON backups and close/reopen the app online. Old running tabs may remain on their prior release until closed.

## Security boundaries
- No account, backend, upload endpoint or runtime npm dependency. Artwork and diagnostics stay on the device unless the user chooses to export/share them.
- Editor meta CSP restricts scripts and connections to its origin; inline styles are allowed for the existing UI. GitHub Pages does not provide custom response headers here; meta CSP cannot enforce frame-ancestors or directly constrain the external network imports of the separately loaded AI worker.
- Optional AI uses version-pinned ONNX Runtime Web 1.22.0 and the existing ISNet model on Hugging Face. Model downloads omit credentials, have time/size limits, and validate basic response shape. The model is not yet pinned to a verified immutable revision or SHA-256 checksums: obtain those from the upstream maintainer and verify a real AI integration test before declaring supply-chain integrity complete.
- No always-on analytics or centralized error logging. Availability probe checks public files only. Automated Chromium and WebKit engine checks are not a substitute for real Android and iPhone checks.
