# Contributing to SyncVault

Thank you for contributing to SyncVault, an open-source project by **[Projukti Labs](https://projuktilabs.tech/)**.

## Getting Started
1. Fork and clone the repository.
2. Install dependencies with `pnpm install` (Node.js `>= 22`, pnpm `>= 10`).
3. Read [docs/AI-REFERENCE.md](docs/AI-REFERENCE.md) and [docs/SECURITY.md](docs/SECURITY.md) before modifying crypto, sync, or autofill logic.

## Ground Rules
- Never commit secrets, real passwords, `.env` files, or production keys.
- Never replace `crypto.getRandomValues` / Web Crypto API with custom crypto or `Math.random()`.
- Add or update unit tests in `*.test.ts` for any domain, crypto, merge, import/export, or API change.
- Keep extension permissions minimal and document any new permission request.

## Before Opening a Pull Request
```bash
pnpm test
pnpm typecheck
pnpm build
```
Ensure all three commands exit cleanly with zero errors.
