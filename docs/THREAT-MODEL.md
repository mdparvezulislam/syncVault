# SyncVault Threat Model

## Assets to Protect
1. Vault Data Encryption Key (DEK) and derived wrapping keys.
2. User plaintext credentials (passwords, usernames, TOTP secrets, secure notes, custom fields).
3. Bookmark URLs and titles (browsing intent privacy).
4. Recovery key and device-wrapped keys.
5. Account session credentials (access/refresh tokens).

## Threat Actors & Mitigations
| Threat | Impact | Mitigation |
| --- | --- | --- |
| Compromised Sync Server / Database Leak | Attacker reads D1/R2 | Zero-knowledge E2EE: all vault items & sync ops are AEAD-encrypted (`AES-256-GCM`) before upload; master password and DEK never leave client. |
| Malicious / Compromised Web Page (Phishing / Lookalike) | Credential theft via autofill | Exact-origin matching by default, scheme rejection (`javascript:`, `data:`, `file:`, `http:` warning), hidden/offscreen field exclusion, user-triggered fill, no autofill in cross-origin iframes. |
| Compromised Content Script / DOM XSS | Key extraction | Content scripts never receive DEK or full vault. Strict CSP in extension & web vault, React auto-escaping, no `dangerouslySetInnerHTML`. |
| Ciphertext Tampering / Rollback / Replay | Silent corruption or downgrade | AES-256-GCM auth tag + AAD binding (`recordId`, `version`, `envelopeVersion`). Monotonic server cursor, operation UUID idempotency keys, version checks. |
| QR Pairing Interception / Replay | Unauthorized device joins vault | QR contains only ephemeral public key, session ID, nonce, and expiry (≤ 120s). Never contains DEK, master password, or bearer token. Dual-device confirmation with 6-digit SAS comparison. One-time consumption. |
| Lost / Stolen Unlocked Device | Local vault exposure | Configurable auto-lock timeout, manual quick-lock, clearing in-memory decrypted state on lock, device revocation stops future sync. |
| Weak Master Password | Offline brute-force against KDF | High-iteration salted KDF with versioned parameters (PBKDF2-SHA256 600,000 default on Web Crypto, Argon2id-ready envelope), strength feedback on setup. |
| Plaintext Import/Export Leakage | CSV left on disk | Local-only parsing, prominent warnings before export and after import, re-authentication gate for export, encrypted `.syncvault` backup recommended. |
| Password + TOTP Co-location | Single-vault compromise exposes 2FA | Explicit threat-model warning displayed when user enables or adds TOTP inside SyncVault. |
| Revoked Device Accessing Future Changes | Post-revocation leak | Server enforces active device status on every sync request and rejects revoked devices with `403`. Note: cannot erase data already cached on an offline/malicious device. |
