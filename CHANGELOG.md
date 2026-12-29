# DTF Layout changelog

## 2.2.1 — 2026-12-29
- Fixed top-right version indicator visible while scrolling; waiting-update indicator and cache version in support reports.
- One-tap download problem report: coarse browser/OS and embedded-browser detection, file size, resolution, available save methods, attachment HEAD probe, observed response, native picker/share errors, and user-gesture status. No artwork, URLs, filenames or raw errors are collected or uploaded.
- Reports distinguish an observed local attachment response from a confirmed native file write.

## 2.2.0 — 2026-12-29
- Local HTTP-style attachment download for PNG and ZIP files; preferred for files at least 50 MiB when available, with direct fallback.
- Native file picker writes the prepared file to a chosen folder on compatible browsers.
- Reversible PNG row filters preserve RGBA pixels, dimensions and PPI.
- Privacy-safe save-route diagnostics, temporary attachment expiry, and regression coverage for PNG files over 100 MiB.

## 2.1.0 — 2026-12-28
- Privacy-safe, session-only diagnostics and app version/health information.
- Visible autosave status; recover saved layouts and eligible previous checkpoints as copies.
- Failed restores no longer replace the last saved-layout pointer at startup.
- Versioned offline cache limited to DTF Layout assets; waiting updates avoid mid-job module replacement.
- Content Security Policy for the editor, stricter imported project validation, bounded AI model downloads.
- Scheduled production availability checks and recovery/offline regression tests.

## 2.0.0
- Mobile print download reliability: prepare then Save/Share, retry ready files, tiled 300 PPI PNG generation, ZIP downloads.
