# SyncVault Browser & Platform Compatibility Matrix

| Platform / Browser | Surface | Support Status | Local Environment | Notes |
| --- | --- | --- | --- | --- |
| **Google Chrome Desktop** | MV3 Extension (Popup, Side Panel, Options, Autofill) | Primary Target | Installed | Cannot read Chrome's internal password DB; use CSV export/import |
| **Brave Desktop** | MV3 Extension | Primary Target | Installed | Chromium-based; verify independently via Brave test pass |
| **Firefox Desktop** | WebExtensions Build | Adapter Ready | Not Installed | Use `browser-adapter` for side panel/storage differences; mark experimental until tested in real Firefox |
| **Edge / Vivaldi Desktop** | MV3 Extension | Compatible Candidate | Not Installed | Untested |
| **Web Vault** | Responsive Web App | Included MVP | Chrome Verified | Client-side decryption only; strict CSP |
| **Android (Native)** | Kotlin + Jetpack Compose + Autofill Framework | Future Phase 8 | Java/SDK Missing | Desktop Chrome extensions do **not** run in standard Chrome for Android |
| **Passkeys / WebAuthn** | Standards-based metadata only | Planned | N/A | Does not extract or sync OS/platform-protected passkey private keys |
