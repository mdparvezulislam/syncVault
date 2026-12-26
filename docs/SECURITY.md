# SyncVault Security Policy & Controls

## Implemented Security Controls
- **No Custom Primitives**: Uses standard Web Crypto API (`AES-GCM`, `HKDF`, `PBKDF2`, `ECDH P-256`, `HMAC-SHA*`, `crypto.getRandomValues`).
- **Key Separation**: Distinct keys derived via HKDF with explicit info labels for vault encryption, sync metadata MAC, backup wrapping, and pairing transport.
- **Zero-Knowledge Server Boundary**: `/v1/sync/*` endpoints accept only opaque encrypted envelopes. Request bodies for encrypted endpoints are never logged.
- **Separated Account Auth**: Account authentication password is never reused as the vault master password.
- **Safe Randomness**: `Math.random()` is strictly banned from security, ID, password, nonce, and pairing code generation.
- **Origin & Scheme Validation**: Autofill rejects privileged browser origins, `javascript:`, `data:`, `file:`, and warns on `http://`.
- **No Secrets in Diagnostics/Logs**: Diagnostics exclude plaintext credentials, keys, tokens, and QR secret material.
- **Re-Authentication Gates**: Required before plaintext export, recovery kit viewing, and master password change.
- **Strict CSP**: No inline scripts, no `eval`, no external tracking scripts.

## Known Caveats & Disclosures
- **Master Password + Recovery Key Loss**: In a zero-knowledge architecture, losing both the master password and recovery key renders vault data permanently unrecoverable. There is no server backdoor.
- **Clipboard Persistence**: Auto-clear replaces clipboard contents after a timeout, but OS clipboard managers or third-party apps may still retain prior copies.
- **Device Revocation**: Prevents future sync authentication and marks the device for best-effort wipe on next connect, but cannot guarantee deletion of data already downloaded to an offline device.
- **Browser Extension Limits**: Extensions cannot access Chrome's internal encrypted password database; users migrate via standard CSV export/import.
- **Production Readiness**: Before broad public launch, conduct an independent third-party cryptographic and application security audit and verify Argon2id WASM parameter tuning across low-end devices.

## Responsible Disclosure
To report a security vulnerability prior to public launch, contact the repository maintainer privately rather than opening a public issue with exploit details.
