# SyncVault Implementation Roadmap

## Completed Phases
- **Phase 0**: Repository audit, Git initialization, environment/toolchain verification.
- **Phase 1**: Authoritative foundation docs (`PROJECT.md`, `DESIGN.md`, `ARCHITECTURE.md`, `THREAT-MODEL.md`, `SECURITY.md`, `CRYPTO-PROTOCOL.md`, `BROWSER-COMPATIBILITY.md`).

## Active & Upcoming Phases
- **Phase 2**: Monorepo (`pnpm-workspace.yaml`), shared TypeScript config, Vitest, `@syncvault/core` (domain, URL normalization, generator, Vault Health, **Password & Bookmark Merge Engine**, conflict resolver, QR pairing validation), `@syncvault/crypto-web` (AES-256-GCM, HKDF, PBKDF2/Argon2id-ready, recovery key, TOTP, ECDH pairing + SAS), `@syncvault/import-export` (auto-detect CSV, Netscape HTML, `.syncvault` encrypted backup).
- **Phase 3**: `@syncvault/browser-adapter` (Chrome/Brave/Firefox WebExtensions abstraction).
- **Phase 4**: `@syncvault/api` (Cloudflare Workers + Hono + D1 schema & migrations: auth, devices, pairing relay, encrypted sync ops, snapshots, rate limits).
- **Phase 5**: `@syncvault/extension` (WXT Manifest V3 extension: popup, side panel, options, vault, bookmarks, merge wizard, health audit, TOTP, generator, QR pairing, import/export, conservative autofill).
- **Phase 6**: `@syncvault/web` (Responsive Web Vault sharing core/crypto/import-export with strict CSP and Playwright verification across mobile & desktop viewports).
- **Phase 7**: Full quality gates (`lint`, `typecheck`, `test`, `build`, browser QA), documentation updates, and final handoff report.
- **Phase 8 (Next Environment)**: Native Android app (Kotlin, Jetpack Compose, Android Keystore, BiometricPrompt, Autofill Service, WorkManager).
- **Phase 9 (Pre-Launch)**: Independent cryptographic & security audit, Firefox real-browser matrix, reproducible builds, release signing.
