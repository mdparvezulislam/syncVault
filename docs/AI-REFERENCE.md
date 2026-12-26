# SyncVault — Complete A–Z AI & Developer Reference

> **Purpose:** Machine- and human-readable complete technical map of every package, module, exported function, data contract, cryptographic flow, merge algorithm, API endpoint, and UI workflow in SyncVault.
>
> **Developed by:** [Projukti Labs](https://projuktilabs.tech/) · **License:** Apache-2.0 · **Package Manager:** `pnpm` workspaces (`Node >= 22`)

---

## A. Architecture & Trust Boundaries

```text
User Device (TRUSTED MEMORY WHEN UNLOCKED)
  ├── apps/web (React + Vite)             ──┐
  └── apps/extension (MV3 Popup + BG)     ──┼──► packages/crypto-web (Web Crypto API)
        └── content.ts (RESTRICTED)         │         │
                                            │         ▼
                                            │    packages/core (Pure TS domain & merge)
                                            │    packages/import-export (Local CSV/HTML/Backup)
                                            │    packages/browser-adapter (WebExt APIs)
                                            ▼
                                   HTTPS (Bearer token, opaque AES-256-GCM envelopes only)
                                            ▼
                              services/api (UNTRUSTED SERVER)
                                ├── Hono REST API (/v1/*)
                                └── D1 SQL Schema (migrations/0001_initial.sql)
```

### Hard Invariants (Never Violate)
1. Never send plaintext passwords, usernames, URLs, notes, bookmark titles, master password, recovery key, or raw DEK to `services/api`.
2. Never use `Math.random()` for passwords, IDs, nonces, salts, or pairing codes — always use `crypto.getRandomValues`.
3. Never pass vault keys or the full vault list to `apps/extension/src/content.ts`.
4. Never request `history`, `cookies`, `webRequest`, or `<all_urls>` permissions at install time.
5. Never reuse the vault master password as the account login `authPassword`.
6. Never render untrusted strings via `dangerouslySetInnerHTML` or `innerHTML`.
7. Never deploy production infrastructure or commit secrets without explicit owner approval.

---

## B. Complete Workspace & Function Index

### 1. `@syncvault/core` (`packages/core/src/`)
Zero DOM/Node dependencies. Pure TypeScript + `zod`.

| File | Key Exports & Exact Logic |
| --- | --- |
| `types.ts` | `LoginItem`, `PasswordHistoryEntry`, `CustomField`, `TotpConfig`, `SecureNote`, `Bookmark`, `Folder`, `VaultItem`, `EncryptedEnvelope`, `KdfParams`, `VaultKeyMetadata`, `SyncOperation`, `SyncOpAction`, `SyncCursor`, `SyncStatus`, `ConflictRecord`, `DeviceInfo`, `PairingSessionInfo`, `SiteExclusion`, `UserSettings`, `DEFAULT_USER_SETTINGS`, `DecryptedVault`. |
| `validation.ts` | Zod schemas: `encryptedEnvelopeSchema`, `kdfParamsSchema`, `customFieldSchema`, `passwordHistoryEntrySchema`, `totpConfigSchema`, `loginItemSchema`, `secureNoteSchema`, `bookmarkSchema`, `folderSchema`, `syncOperationSchema`. |
| `url.ts` | `parseSafeUrl(rawUrl)`: prepends `https://` if scheme missing; rejects `javascript:`, `data:`, `file:`, `chrome:`, `chrome-extension:`, `moz-extension:`, `edge:`, `brave:`, `about:`, `view-source:`, `blob:`, `vbscript:`. `normalizeOrigin(rawUrl)`: lowercase `protocol//host:port`. `extractDomainLabel(rawUrl)`: hostname without `www.`. `isInsecureHttpUrl(rawUrl)`: true for `http:`. `isSafeForAutofill(pageUrl, { allowHttp })`: allows `https:` always, `http:` only if explicitly enabled. `originsMatch(storedUrl, pageUrl, { allowSubdomains, allowHttpUpgrade })`: exact origin by default, allows safe `http -> https` upgrade only, dot-boundary subdomain check when enabled (blocks `evil-example.com` vs `example.com`). `canonicalizeBookmarkUrl(rawUrl)`: lowercases host, strips trailing slash, removes tracking params (`utm_*`, `fbclid`, `gclid`, `mc_eid`, `mc_cid`, `ref`), sorts remaining query params, strips `#hash`. |
| `password.ts` | `secureRandomInt(max)`: unbiased rejection sampling over `crypto.getRandomValues(Uint32Array(1))`. `generatePassword(options)`: guarantees ≥1 char from each selected pool (uppercase, lowercase, digits, symbols, optional `excludeAmbiguous`), then Fisher-Yates shuffles with CSPRNG; length clamped `[8, 128]`. `generatePassphrase(options)`: 3–12 words from built-in wordlist, optional capitalize, number, separator. `estimatePasswordStrength(password)`: checks common weak list, computes entropy bits from character pool, penalizes repeats/sequences, returns `{ score: 0..4, label, entropyBits, feedback[] }`. |
| `merge.ts` | **Password & Bookmark Merge Engine.** `findDuplicateLoginGroups(logins, { includeSameOriginDifferentUser })`: groups active logins by `normalizeOrigin(url)::lowercase(username)`; labels `exact` (identical password) vs `same-origin-user` (differing passwords) vs `same-origin`. `detectLoginMergeConflicts(items)`: returns array of differing fields (`title`, `username`, `password`, `url`, `notes`, `folderId`, `totp`). `mergeLogins(items, { strategy, primaryId, overrides, now })`: strategies = `'auto' | 'keep-newest' | 'keep-stronger' | 'manual'`. Archives every distinct overwritten password + existing history into `passwordHistory` (source: `'merge'`, capped at 20, sorted newest first). Unions tags case-insensitively (preserves first casing). Joins distinct notes with `\n\n---\n\n`. Deduplicates `customFields` by `label::value`. Preserves `favorite` if any is true, preserves `totp` if any exists, sets `createdAt` to earliest, `version` to `max + 1`. Returns `{ merged, trashedIds, archivedPasswordCount, mergedTagsCount, conflicts }`. `findDuplicateBookmarkGroups(bookmarks)`: groups by `canonicalUrl`. `mergeBookmarks(items, { primaryId, now })`: unions tags, merges distinct descriptions, preserves `favorite`/`readingList`, returns `{ merged, trashedIds }`. |
| `health.ts` | `analyzeVaultHealth(logins, { nowMs })`: local-only audit on non-deleted, non-archived logins. Flags `weakLogins` (`score <= 1`), `reusedGroups` (exact password collision map, local only), `oldLogins` (>180 days since `passwordChangedAt`), `insecureHttpLogins`, `missingTotpLogins`, `duplicateGroups`. Score starts at 100 and subtracts weighted penalties (`weak*45`, `reused*35`, `old*10`, `http*10`, `min(10, dup*2)`), clamped `[0, 100]`. |
| `sync.ts` | `resolveItemConflict(local, remote, nowIso)`: handles delete-vs-update conflicts (returns `ConflictRecord` instead of silent resurrection/loss), concurrent password edits at same `version` with different `updatedAt` (returns `password-conflict`), higher-version wins, deterministic advisory-timestamp tiebreak. `wouldCreateFolderCycle(folders, folderId, newParentId)`: walks parent chain with visited set to block cycles. |
| `pairing.ts` | `PAIRING_URI_SCHEME = 'syncvault://pair'`, `MAX_PAIRING_TTL_MS = 120_000`. `buildPairingUri(info)`: builds URI with `v`, `sid`, `pub`, `nonce`, `exp`, `name`. `parseAndValidatePairingUri(rawUri, nowMs)`: rejects unknown scheme, forbidden secret params (`password`, `masterpassword`, `dek`, `vaultkey`, `recoverykey`, `token`, `accesstoken`, `refreshtoken`), unsupported version (`!= 1`), short `sid`/`pub`/`nonce`, expired timestamp, or TTL > 120s. |

---

### 2. `@syncvault/crypto-web` (`packages/crypto-web/src/`)
Uses standard Web Crypto API (`crypto.subtle` + `crypto.getRandomValues`). Works in Chromium, Firefox, modern browsers, and Node 22+.

| File | Key Exports & Exact Logic |
| --- | --- |
| `encoding.ts` | `utf8ToBytes`, `bytesToUtf8`, `bytesToBase64Url`, `base64UrlToBytes`, `randomBytes(length)`, `constantTimeEqual(a, b)`, `zeroBytes(bytes)`. |
| `kdf.ts` | `DEFAULT_PBKDF2_ITERATIONS = 600_000`. `createDefaultKdfParams(iterations)`: creates salted `PBKDF2-SHA256` descriptor with 32-byte random salt (Argon2id metadata slot reserved). `deriveMasterSeed(masterPassword, params)`: PBKDF2-SHA256 → 256-bit raw seed. `deriveSubKey(rootSecret, infoLabel, salt?)`: HKDF-SHA256 → non-extractable AES-256-GCM `CryptoKey`. `deriveRawHkdfBytes(rootSecret, infoLabel, salt, byteLength)`. |
| `cipher.ts` | `encryptBytes(key, plaintext, kid, aad)`: generates fresh 96-bit IV, encrypts AES-256-GCM (128-bit tag) with canonical JSON AAD `{ v: 1, purpose, recordId, version }`, returns `EncryptedEnvelope`. `decryptBytes(key, envelope, expectedAad?)`: verifies `v === 1`, `alg === 'AES-256-GCM'`, optional exact AAD match (blocks record-swap & rollback), decrypts. `encryptJson` / `decryptJson` helpers. |
| `vault-crypto.ts` | Key hierarchy info labels: `syncvault/v1/master-wrap-key`, `syncvault/v1/recovery-wrap-key`, `syncvault/v1/item-key`, `syncvault/v1/backup-key`. `generateRecoveryKey()`: 24 random bytes mapped to unambiguous alphabet formatted `SV-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`. `createNewVault(masterPassword, { kdfIterations, vaultId })`: generates random 32-byte DEK, wraps with MWK and RWK, expands `itemKey` & `backupKey`. `unlockVaultWithPassword(masterPassword, metadata)`. `unlockVaultWithRecoveryKey(recoveryKey, metadata)`. `rotateMasterPassword(currentKeys, metadata, newMasterPassword)`: re-wraps DEK with new salt/MWK without re-encrypting every record. `regenerateRecoveryKey`. `lockVaultKeys(keys)`: zeroes `rawDek`. `wrapDekForDevice` / `unwrapDekFromDevice` (AAD purpose `'dek-wrap-device-pair'`). |
| `pairing-crypto.ts` | `generateEphemeralPairingKeyPair()`: extractable ECDH P-256 keypair returning SPKI base64url public key. `derivePairingMaterials(localPrivateKey, peerPublicKeyB64, nonceB64)`: ECDH shared secret → HKDF `pairKey` (`syncvault/v1/pair-wrap`) + 6-digit numeric `sasCode` (`syncvault/v1/pair-sas`). |
| `totp.ts` | `decodeBase32(input)`, `generateTotpCode(config, timestampMs)`: RFC 6238 HMAC (`SHA-1`, `SHA-256`, `SHA-512`), 6 or 8 digits, dynamic truncation, returns `{ code, secondsRemaining, period }`. `parseOtpAuthUri(uri)`: parses `otpauth://totp/...`. |

---

### 3. `@syncvault/import-export` (`packages/import-export/src/`)

| File | Key Exports & Exact Logic |
| --- | --- |
| `csv.ts` | `parseCsvRows(csvText)`: RFC-4180 parser (BOM strip, quoted commas, escaped `""`, CRLF/LF). `detectCsvFormat(headers)`: identifies `bitwarden`, `firefox`, `chrome`, `1password`, `keepass`, or `generic`. `autoMapColumns(headers)`: fuzzy column index mapping. `parsePasswordsCsv(csvText, overrideMapping?)`: converts rows to `LoginItem[]`, parses raw Base32 or `otpauth://` TOTP secrets, tracks `skippedRows`. `exportLoginsToCsv(logins)`: emits RFC-4180 CSV (`name,url,username,password,note,totp`). |
| `bookmarks-html.ts` | `parseNetscapeBookmarksHtml(html)`: line-based stack parser (no `innerHTML` / XSS risk) preserving nested `<H3>/<DL>` folders, `<A TAGS="...">`, `<DD>` descriptions; drops unsafe URL schemes. `exportBookmarksToNetscapeHtml(bookmarks, folders)`: recursive serializer preserving hierarchy and order. |
| `backup.ts` | `createEncryptedBackup(vault, keys)`: encrypts full `DecryptedVault` with `keys.backupKey` (AAD purpose `'encrypted-backup'`) as `format: 'syncvault-encrypted-backup'`, `schemaVersion: 1`. `restoreEncryptedBackup(backup, keys)`: validates format/version and decrypts. |

---

### 4. `@syncvault/browser-adapter` (`packages/browser-adapter/src/index.ts`)
- `detectBrowserFamily()`: detects `brave` (via `navigator.brave.isBrave()`), `firefox`, `edge`, `chrome`, `other`.
- `getBrowserCapabilities()`: checks `sidePanel`/`sidebarAction`, `clipboard.writeText`, `crypto.subtle`, `indexedDB`, extension runtime.
- `getExtensionLocalStorage()`: returns `browser.storage.local` or `chrome.storage.local` (never `storage.sync`).
- `copyToClipboardWithAutoClear(text, clearAfterSeconds, onClearScheduled?)`: writes clipboard and schedules best-effort clear if contents still match.

---

### 5. `@syncvault/api` (`services/api/`)
Cloudflare Workers + Hono REST API (`/v1/*`) + D1 SQL schema (`migrations/0001_initial.sql`).

| Endpoint | Auth | Behavior |
| --- | --- | --- |
| `GET /health` | None | `{ ok: true, service: 'syncvault-api', version: '0.1.0' }`. |
| `POST /v1/auth/register` | None | Creates user (`authPassword` salted SHA-256 hash — separated from vault master password!), initial device, bearer session token (hashed at rest in store). |
| `POST /v1/auth/login` | None | Authenticates account, registers device & bearer session token. |
| `POST /v1/auth/logout` | Bearer | Revokes current session token. |
| `GET /v1/account` | Bearer | Returns `{ id, email, createdAt, deviceId }`. |
| `DELETE /v1/account` | Bearer | Deletes user, devices, sessions, sync ops, cursor, recovery metadata. |
| `GET /v1/devices` | Bearer | Lists devices with `isCurrent` flag. |
| `DELETE /v1/devices/:deviceId` | Bearer | Revokes device + all its sessions immediately (subsequent sync calls return `401`). |
| `POST /v1/sync/operations` | Bearer | Validates batch (1–200) against `syncOperationSchema`; enforces `opId` idempotency; increments account cursor; returns `{ accepted, duplicates, cursor }`. |
| `GET /v1/sync/operations?after=<n>&limit=<m>` | Bearer | Incremental pull of opaque encrypted envelopes after cursor. |
| `GET /v1/sync/status` | Bearer | Current account cursor + deviceId. |
| `POST /v1/pairing/sessions` | Bearer | Creates short-lived pairing session (TTL ≤ 120s). |
| `GET /v1/pairing/sessions/:id` | Bearer | Cross-account isolated (`404` for other users); returns `410` if expired. |
| `POST /v1/pairing/sessions/:id/respond` | Bearer | One-time response (`409` if already responded). |
| `POST /v1/pairing/sessions/:id/confirm` | Bearer | Posts encrypted wrapped DEK envelope (`status: 'confirmed'`). |
| `POST/GET /v1/recovery/metadata` | Bearer | Stores/retrieves non-secret `VaultKeyMetadata` (KDF params + wrapped DEKs only). |

D1 Tables (`migrations/0001_initial.sql`): `users`, `devices`, `auth_sessions`, `pairing_sessions`, `sync_accounts`, `sync_operations`, `recovery_metadata`, `security_events`.
> Note: `src/index.ts` currently wires `InMemorySyncVaultStore` for local development/testing. Production deployment requires a D1-backed implementation of `SyncVaultStore` and explicit owner approval.

---

### 6. `@syncvault/extension` (`apps/extension/`)
- **Manifest** (`public/manifest.json`): MV3, permissions strictly `["storage", "activeTab", "scripting", "alarms", "sidePanel"]`, CSP `script-src 'self'; object-src 'self';`.
- **Service Worker** (`src/background.ts`): handles `SYNCVAULT_PING` and `SYNCVAULT_SCHEDULE_LOCK` alarms (`syncvault-auto-lock`).
- **Content Script** (`src/content.ts`): `fillLoginForm(username, password, allowHttp)` checks `isSafeForAutofill`, skips disabled/readonly/hidden/zero-rect inputs, dispatches `input`/`change` events. Triggered only by explicit `SYNCVAULT_FILL_LOGIN` message.
- **Popup** (`popup.html` + `src/popup.tsx`): 380px popup with CSPRNG password generator, entropy readout, copy button, and Porjukti Labs credit.

---

### 7. `@syncvault/web` (`apps/web/`)
- **Strict CSP** in `index.html`.
- **Design Tokens** in `src/styles.css` matching `DESIGN.md` (`light` default + `dark` mode, `--sv-accent: #0F766E` teal, WCAG AA, responsive 320px–1920px, `prefers-reduced-motion`).
- **Views in `src/App.tsx`**: Locked/Onboarding (real Web Crypto create/unlock + Sample Vault loader), Passwords (search `/` or `⌘K`, favorites, CRUD modal, reveal/hide, live TOTP, Password History, Trash), Secure Notes, Bookmarks, **Merge & Dedupe Wizard** (logins + bookmarks, strategy selector, history preservation), Vault Health Score dashboard, CSPRNG Generator (password & passphrase), Import/Export (auto-detect CSV, Netscape HTML, encrypted `.syncvault` backup/restore), Devices & QR Pairing (ephemeral ECDH + 120s countdown + `QrMatrix.tsx` preview + revoke), Trash/Restore, Settings.
- **Persistence**: encrypted envelope in `localStorage` (`syncvault_meta_v1`, `syncvault_enc_vault_v1`) — zero plaintext stored.

---

## C. Known Limitations & Remaining Production Tasks
1. **D1 Adapter**: Implement `D1SyncVaultStore` against `services/api/migrations/0001_initial.sql` before deploying `services/api`.
2. **Real QR Scanner/Encoder**: Replace deterministic SVG preview in `apps/web/src/components/QrMatrix.tsx` with a maintained ISO/IEC 18004 QR library.
3. **Argon2id WASM**: Envelope already supports `alg: 'ARGON2ID'`; wire a reviewed WASM build if desired alongside PBKDF2-SHA256.
4. **Native Android App (Phase 8)**: Requires Java/Android SDK (Kotlin, Jetpack Compose, Android Keystore, BiometricPrompt, Autofill Framework, WorkManager).
5. **Interactive Browser Matrix**: Enable Chrome DevTools remote debugging or run Playwright for automated visual checks, and verify independently in Brave and Firefox.
6. **Independent Security Audit**: Required before broad public launch.
