# SyncVault Cryptographic Protocol (`sv-enc-v1`)

> Status: **MVP Draft Specification (Requires independent review before production launch)**

## 1. Key Hierarchy
```text
Master Password + Random 32-byte Salt
          │
          ▼  KDF (PBKDF2-SHA256, 600,000 iterations default; Argon2id-ready slot)
   Master Seed (32 bytes)
          │
          ▼  HKDF-SHA256 (context-separated info labels)
   ┌──────┴───────────────────────┐
   ▼                              ▼
Master Wrapping Key (MWK)    Auth Verifier / Salt Label
(AES-256-GCM key wrap)       (never sent as vault key)
   │
   ▼  Wraps / Unwraps
Random Vault DEK (32 bytes)   ◄── also independently wrapped by Recovery Key (256-bit)
   │                          ◄── also independently wrapped per paired Device Key
   ▼  HKDF-SHA256 per purpose
   ├── Item Encryption Key ("syncvault/v1/item-key")
   ├── Backup Encryption Key ("syncvault/v1/backup-key")
   └── Export Wrapping Key ("syncvault/v1/export-key")
```

## 2. Encrypted Payload Envelope (`sv-enc-v1`)
```json
{
  "v": 1,
  "alg": "AES-256-GCM",
  "kid": "<key-id>",
  "iv": "<base64url 12-byte random nonce>",
  "ct": "<base64url ciphertext + 16-byte GCM tag>",
  "aad": "<base64url canonical associated data JSON>"
}
```
- **Nonce Rule**: Every encryption generates a fresh 96-bit (12-byte) IV using `crypto.getRandomValues(new Uint8Array(12))`.
- **Associated Data (AAD)**: Binds `{ v, purpose, recordId, version }` so ciphertexts cannot be swapped across records or rolled back to older versions without failing GCM authentication.

## 3. Master Password Change
Master password rotation derives a new `MWK` from the new password + fresh salt, and **re-wraps the existing Vault DEK** without forcing re-encryption of every individual vault item.

## 4. Recovery Key
- 256-bit cryptographically random key formatted in human-typable Base32-like groups (`SV-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`).
- Used locally to derive a Recovery Wrapping Key (`RWK`) via HKDF-SHA256 to wrap the Vault DEK.
- Never sent in plaintext to the server.

## 5. QR Device Pairing Handshake
1. **Initiator (Device A)** generates an ephemeral ECDH `P-256` key pair and random 16-byte nonce + session ID (TTL ≤ 120 seconds).
2. QR encodes **only non-secret URI**:
   `syncvault://pair?v=1&sid=<id>&pub=<base64url-spki>&nonce=<base64url>&exp=<unix-ms>&name=<encoded-device-name>`
3. **Responder (Device B)** validates scheme, version, expiry, generates its own ephemeral ECDH `P-256` key pair, and posts its public key to the pairing session.
4. Both devices compute `sharedSecret = ECDH(priv, peerPub)` and derive:
   - `SAS` = 6-digit numeric comparison code from `HKDF-SHA256(sharedSecret, salt=nonce, info="syncvault/v1/pair-sas")`.
   - `pairKey` = AES-256-GCM wrapping key from `HKDF-SHA256(sharedSecret, salt=nonce, info="syncvault/v1/pair-wrap")`.
5. User visually verifies the matching 6-digit SAS and confirms on **both** devices.
6. Device A wraps the Vault DEK with `pairKey` and posts the ciphertext envelope.
7. Device B unwraps the Vault DEK, verifies it, stores it under its device-local protection, and immediately invalidates the pairing session.

## 6. TOTP (RFC 6238)
- Supports `SHA-1` (default), `SHA-256`, `SHA-512`.
- 6 or 8 digits, default 30-second period.
- Executed 100% locally via Web Crypto `HMAC`. Secrets are stored strictly inside encrypted `LoginItem` records.
