# DTF Layout changelog

## 2.1.0 — 2026-12-28
- Privacy-safe, session-only diagnostics and app version/health information.
- Visible autosave status; recover saved layouts and eligible previous checkpoints as copies.
- Failed restores no longer replace the last saved-layout pointer at startup.
- Versioned offline cache limited to DTF Layout assets; waiting updates avoid mid-job module replacement.
- Content Security Policy for the editor, stricter imported project validation, bounded AI model downloads.
- Scheduled production availability checks and recovery/offline regression tests.

## 2.0.0
- Mobile print download reliability: prepare then Save/Share, retry ready files, tiled 300 PPI PNG generation, ZIP downloads.
