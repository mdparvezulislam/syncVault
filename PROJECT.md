# SyncVault — Project State & Architecture Contract

> Working name: **SyncVault** (verify trademark/domain availability before public launch)
> Developed by: **[Projukti Labs](https://projuktilabs.tech/)**
> Status: **Open-Source Publish Ready (MVP) — Phase 7 Complete**
> License: **Apache-2.0** (`LICENSE`)
> AI / Developer A–Z Reference: [`docs/AI-REFERENCE.md`](docs/AI-REFERENCE.md)

## Mission
Build a fast, lightweight, secure, open-source, local-first password manager, bookmark library, and cross-browser device sync ecosystem.

## Non-Negotiable Principles
1. Zero-knowledge server design (server stores only encrypted vault envelopes and minimal operational metadata).
2. Local-first reads and mutations; works offline after unlock.
3. End-to-end encryption performed strictly on trusted client devices.
4. Least-privilege browser permissions.
5. No silent collection of browsing history, page contents, cookies, or analytics.
6. Open portable formats (CSV, Netscape HTML, versioned `.syncvault` encrypted JSON backup).
7. Security before feature count. No "unhackable" or "military-grade" marketing claims.
8. No production deployment, billing, or public release without explicit owner approval.

## Repository Audit Summary (Phase 0)
- **Workspace**: `/Users/parvez/CODE/extensions/SyncVault` (greenfield, initialized `git` on `main`).
- **Installed Runtimes**: Node `v22.23.1`, pnpm `11.17.0`, npm `12.0.2`, bun `1.3.14`.
- **Available Browsers**: Google Chrome, Brave Browser.
- **Unavailable Locally**: Firefox (not installed), Java/Android SDK (not installed; native Android app build/instrumentation tests deferred to an Android SDK environment).
- **Package Manager**: `pnpm` workspaces (strict single lockfile `pnpm-lock.yaml`).

## Monorepo Architecture
- `packages/core` — Shared domain types, Zod schemas, URL normalization, password generator, local Vault Health audit, **Password & Bookmark Merge Engine**, conflict resolver, sync protocol contracts, QR pairing URI validation.
- `packages/crypto-web` — Web Crypto API adapter (AES-256-GCM authenticated encryption, HKDF domain separation, PBKDF2-SHA256 / pluggable Argon2id KDF envelope, vault key wrapping, recovery key generation/wrapping, TOTP RFC 6238, ephemeral ECDH P-256 pairing handshake with short authentication string).
- `packages/import-export` — Auto-detecting password CSV parser (Chrome, Brave, Firefox, Edge, Bitwarden, 1Password, KeePass, generic), column mapping preview, Netscape Bookmark HTML import/export, versioned encrypted `.syncvault` backup/restore.
- `packages/browser-adapter` — Cross-browser WebExtensions abstraction with feature detection for Chrome, Brave, and Firefox.
- `services/api` — Cloudflare Workers + Hono + D1 (SQL schema & migrations) encrypted sync API: separate account auth, device registration/revocation, QR pairing session relay, idempotent incremental sync operations, snapshot metadata, rate limits, metadata-only security events.
- `apps/extension` — WXT Manifest V3 desktop browser extension (Chrome/Brave primary, Firefox-ready adapter): popup, side panel, options, onboarding, lock/unlock, full vault + generator + TOTP + password history + health audit + **Merge Passwords Wizard** + bookmark manager + import/export + QR device pairing + conservative content-script autofill & save/update prompts.
- `apps/web` — Responsive client-side-only Web Vault (React + Vite + Tailwind CSS) sharing `core`, `crypto-web`, and `import-export`, with strict CSP and full desktop/mobile UX.

## Essential Features Added Beyond Baseline
- **Password Merge & Deduplication Engine**: Detects exact and near-duplicate logins (same origin + username, or same origin with differing passwords) and bookmarks (canonical URL with tracking-param stripping). Supports side-by-side comparison, "Keep Newest", "Keep Stronger", "Auto-Merge", and manual field-by-field selection. Superseded passwords are automatically archived into encrypted `passwordHistory`, and merged duplicates move to recoverable Trash.
- **Vault Health / Security Audit** (local-only): Score (0–100), weak/reused/old (>180 days)/insecure `http://`/duplicate-mergeable/missing-2FA detection with one-click actions.
- **Password History** (encrypted, per-record, bounded to 20 entries).
- **Built-in TOTP Authenticator** (RFC 6238, HMAC-SHA1/256/512, local-only, `otpauth://` import, clear threat-model warning).
- **Secure Notes** (encrypted title + body, folders, tags, favorites).
- **Keyboard-First UX** (`⌘K` / `/` quick search, clipboard auto-clear countdown, auto-lock timer).
- **Bulk Actions** (multi-select move, tag, favorite, merge, trash).
- **Emergency Recovery Kit** (formatted high-entropy recovery key + printable view + confirmation gate).
- **Encrypted Local Backup & Restore** (`.syncvault` format with Merge vs Replace mode).

## Phase Status
| Phase | Status | Notes |
| --- | --- | --- |
| Phase 0: Audit | Complete | Greenfield repo inspected, toolchain verified |
| Phase 1: Docs & Threat Model | Complete | `PROJECT.md`, `DESIGN.md`, `docs/*` authored |
| Phase 2: Monorepo, Core, Crypto, Merge, Import/Export | Complete | 20/20 unit tests passed, strict TS clean |
| Phase 3: Browser Adapter | Complete | Typecheck & build passed |
| Phase 4: Sync API (`services/api`) | Complete | D1 schema + Hono API, 2/2 integration tests passed (no prod deploy) |
| Phase 5: Desktop Extension (`apps/extension`) | Built | Chrome/Brave MV3 `dist/` built cleanly; real browser test matrix pending |
| Phase 6: Web Vault (`apps/web`) | Built | Client-side E2EE vault built cleanly; interactive browser QA blocked (Chrome DevTools remote debugging not enabled) |
| Phase 7: Quality Gates & Final Handoff | Complete | 22/22 tests, 7/7 typecheck & build passed |
