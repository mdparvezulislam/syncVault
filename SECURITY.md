# Security Policy

SyncVault is a security-critical open-source project developed by **[Projukti Labs](https://projuktilabs.tech/)**.

## Reporting a Vulnerability
Please **do not** open a public GitHub issue with exploit details for security vulnerabilities. Report vulnerabilities privately to the **Projukti Labs** maintainers via [projuktilabs.tech](https://projuktilabs.tech/) with steps to reproduce and affected version/commit.

## Security Architecture & Known Caveats
See [docs/SECURITY.md](docs/SECURITY.md), [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md), and [docs/CRYPTO-PROTOCOL.md](docs/CRYPTO-PROTOCOL.md).

## Out-of-Scope / Known Platform Limits
- Losing both master password and recovery key makes encrypted data permanently unrecoverable by design.
- Desktop browser extensions cannot read Chrome's internal encrypted password database.
- Standard Chrome for Android does not support desktop Chrome extensions.
