# SyncVault

> Local-first, end-to-end encrypted password manager, bookmark library, and cross-browser sync ecosystem.
>
> **Open source · Developed by [Projukti Labs](https://projuktilabs.tech/)**

SyncVault keeps your logins, 2FA TOTP codes, secure notes, and bookmarks encrypted on your device using Web Crypto (`AES-256-GCM` + `PBKDF2-SHA256` + `HKDF`). The sync server stores only opaque ciphertext envelopes and minimum operational metadata.

---

## Key Features

- **Encrypted Password Vault** — Create, edit, search (`/` or `⌘K`), favorite, tag, reveal/hide, and copy with auto-clear clipboard.
- **Password & Bookmark Merge Engine** — Detects duplicate logins (same origin + username) and bookmarks (canonical URL, tracking params stripped). Choose *Keep Newest*, *Keep Stronger*, or *Auto-Merge*. Superseded passwords are saved to encrypted **Password History** and duplicates move to recoverable **Trash**.
- **Vault Health Audit** — 100% local security score (0–100) detecting weak, reused, old (>180 days), insecure `http://`, duplicate/mergeable, and missing-2FA logins.
- **Built-in TOTP Authenticator** — Local RFC 6238 code generation with countdown and `otpauth://` import.
- **CSPRNG Generator** — Random passwords and passphrases (`crypto.getRandomValues` only, zero `Math.random`).
- **Secure Notes & Bookmarks** — Encrypted notes plus Netscape Bookmark HTML import/export preserving folder hierarchy.
- **Import, Export & Backup** — Auto-detecting CSV parser (Chrome, Brave, Firefox, Bitwarden, 1Password, KeePass, generic), encrypted `.syncvault` JSON backup/restore, and emergency Recovery Key (`SV-XXXX-...`).
- **QR Device Pairing & Device Revocation** — Ephemeral `ECDH P-256` pairing handshake with 6-digit SAS verification and 120s TTL. Never puts passwords or vault keys in QR codes.
- **Least-Privilege MV3 Extension** — Built for Chrome & Brave with zero broad host permissions requested on install.

---

## Quick Start

**Requirements:** Node.js `>= 22`, pnpm `>= 10`.

```bash
git clone <your-repo-url> syncvault
cd syncvault
pnpm install
```

### Run the Web Vault
```bash
pnpm dev:web
```
Open the local URL printed by Vite and click **Try Sample Vault** to explore passwords, live TOTP, the Merge & Dedupe Wizard, Vault Health, and QR Pairing immediately.

### Build & Load the Browser Extension (Chrome / Brave)
```bash
pnpm build
```
1. Open `chrome://extensions` (or `brave://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `apps/extension/dist`.

### Run All Checks
```bash
pnpm test       # Unit & API integration tests (Vitest)
pnpm typecheck  # Strict TypeScript across all 7 workspaces
pnpm build      # Production builds for web vault & MV3 extension
```

---

## Monorepo Structure

```text
apps/
  web/              Responsive client-side E2EE Web Vault (React + Vite)
  extension/        Least-privilege MV3 Extension (Chrome / Brave)
services/
  api/              Zero-knowledge Sync API (Hono + Cloudflare Workers + D1 SQL)
packages/
  core/             Domain types, Zod schemas, URL matcher, generator, merge & health engine
  crypto-web/       AES-256-GCM, PBKDF2/HKDF, DEK wrap, recovery key, ECDH pairing, TOTP
  import-export/    Auto-detect CSV, Netscape Bookmark HTML, encrypted .syncvault backup
  browser-adapter/  Cross-browser WebExtensions compatibility wrapper
docs/
  AI-REFERENCE.md   Complete A–Z feature, function & logic map for AI agents and contributors
  ARCHITECTURE.md   System design & trust boundaries
  CRYPTO-PROTOCOL.md Key hierarchy, envelope format & pairing handshake
  THREAT-MODEL.md   Threats and mitigations
  SECURITY.md       Security controls and caveats
  BROWSER-COMPATIBILITY.md Tested/supported platform matrix
```

---

## Important Security & Platform Notes

- **Zero-knowledge recovery:** Losing both your master password and recovery key makes encrypted vault data permanently unrecoverable. There is no server backdoor.
- **Browser password migration:** Desktop extensions cannot read Chrome's internal encrypted password database. Export a CSV from your browser, import it locally into SyncVault, and delete the plaintext CSV afterwards.
- **Mobile:** Standard Chrome for Android does not host desktop Chrome extensions. A native Android app (Kotlin + Jetpack Compose + Android Autofill Framework) is planned as Phase 8.
- **Self-hosting / API:** `services/api` includes the D1 schema (`migrations/0001_initial.sql`) and tested Hono routes. No production resources are provisioned by default.

---

## Documentation

- **For AI agents & deep contributors:** [docs/AI-REFERENCE.md](docs/AI-REFERENCE.md)
- **For contributors:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Security policy & reporting:** [SECURITY.md](SECURITY.md)

---

## License

Licensed under the [Apache License 2.0](LICENSE).

Developed & maintained by **[Projukti Labs](https://projuktilabs.tech/)**.
