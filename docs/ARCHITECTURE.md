# SyncVault Architecture

## High-Level Data Flow
```text
Browser Extension (MV3) / Web Vault / Future Native Android
                     |
                     v
       Local Encrypted Storage (IndexedDB / Room)
                     |
        Client-Side Crypto Layer (crypto-web)
      (AES-256-GCM + HKDF + PBKDF2/Argon2id-ready)
                     |
        Sync Outbox & Cursor Engine (core/sync)
                     |
              HTTPS (Bearer JWT)
                     |
       Cloudflare Workers + Hono (services/api)
                     |
         D1 (metadata & opaque ciphertexts)
         R2 (optional encrypted snapshots)
                     |
       Other Trusted Devices (Decrypt Locally)
```

## Workspace Boundaries
1. **`@syncvault/core`**: Zero DOM/Node/Browser runtime assumptions. Contains domain entities (`LoginItem`, `SecureNote`, `Bookmark`, `Folder`, `Device`, `SyncOperation`), Zod validators, URL canonicalization, CSPRNG password & passphrase generator, local Vault Health analyzer, **Password & Bookmark Merge Engine**, deterministic conflict resolver, and QR pairing URI validation.
2. **`@syncvault/crypto-web`**: Pure Web Crypto API implementation (works identically in Chromium, Firefox, modern browsers, and Node 22+ tests). Defines the versioned encrypted envelope (`sv-enc-v1`), key hierarchy, key wrapping/unwrapping, recovery key wrapping, RFC 6238 TOTP generator, and ECDH P-256 ephemeral pairing handshake with 6-digit Short Authentication String (SAS).
3. **`@syncvault/import-export`**: Local-only parsers and serializers. Auto-detects Chrome, Brave, Firefox, Edge, Bitwarden, 1Password, KeePass, and generic CSV files. Supports Netscape Bookmark HTML round-trip preserving folder hierarchy, and encrypted `.syncvault` JSON backup/restore.
4. **`@syncvault/browser-adapter`**: Abstracts `chrome.*` / `browser.*` APIs, browser family detection (Chrome/Brave/Firefox), clipboard, side panel, alarms, notifications, and storage access levels.
5. **`@syncvault/api`**: Cloudflare Workers + Hono REST API (`/v1/*`). Strictly separated account authentication (never accepts vault master password), device registration/revocation, short-lived QR pairing relay, idempotent encrypted sync operation upload/download with monotonic account cursors, snapshots metadata, rate limiting, and metadata-only security events.
6. **`@syncvault/extension`**: WXT Manifest V3 desktop extension with popup, side panel, options/onboarding, background service worker, and minimal conservative content script (origin-checked user-triggered autofill + save/update prompts).
7. **`@syncvault/web`**: Lightweight React + Vite + Tailwind CSS responsive Web Vault running all decryption strictly in-browser, featuring a strict Content Security Policy.

## Trust Boundaries
- **Trusted**: User's unlocked local runtime memory inside extension background/UI or web vault tab.
- **Semi-trusted / Restricted**: Extension content script (never receives vault keys or full vault list; only receives a single origin-matched credential upon explicit user action).
- **Untrusted**: Sync API server, D1 database, R2 storage, network intermediaries, web pages. All vault payloads crossing into untrusted zones are AEAD-encrypted with associated data binding record ID, item type, and version.
