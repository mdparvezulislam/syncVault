import { describe, expect, it } from 'vitest';
import {
  createNewVault,
  decryptJson,
  derivePairingMaterials,
  encryptJson,
  generateEphemeralPairingKeyPair,
  generateTotpCode,
  lockVaultKeys,
  parseOtpAuthUri,
  rotateMasterPassword,
  unlockVaultWithPassword,
  unlockVaultWithRecoveryKey,
  unwrapDekFromDevice,
  wrapDekForDevice,
} from './index';

describe('crypto-web vault hierarchy and encryption', () => {
  it('creates, encrypts, decrypts, unlocks, rotates password, and recovers vault', async () => {
    // Lower iterations in unit tests for speed; production defaults to 600,000
    const { metadata, keys, recoveryKey } = await createNewVault('CorrectHorse!Battery99', {
      kdfIterations: 10_000,
    });

    const payload = { username: 'alice', password: 'super-secret-value' };
    const aad = { v: 1 as const, purpose: 'vault-item', recordId: 'item-1', version: 1 };
    const envelope = await encryptJson(keys.itemKey, payload, keys.keyId, aad);

    // Ensure plaintext is never present in ciphertext envelope
    expect(JSON.stringify(envelope)).not.toContain('super-secret-value');

    // Tampered AAD must fail
    await expect(
      decryptJson(keys.itemKey, envelope, { ...aad, version: 2 }),
    ).rejects.toThrow();

    // Unlock with wrong password must fail
    await expect(unlockVaultWithPassword('WrongPassword', metadata)).rejects.toThrow();

    // Unlock with valid password succeeds and decrypts
    const unlocked = await unlockVaultWithPassword('CorrectHorse!Battery99', metadata);
    const decrypted = await decryptJson<typeof payload>(unlocked.itemKey, envelope, aad);
    expect(decrypted).toEqual(payload);

    // Rotate master password without re-encrypting item envelope
    const rotatedMeta = await rotateMasterPassword(unlocked, metadata, 'NewMaster!Pass2026', {
      kdfIterations: 10_000,
    });
    const reUnlocked = await unlockVaultWithPassword('NewMaster!Pass2026', rotatedMeta);
    expect(await decryptJson<typeof payload>(reUnlocked.itemKey, envelope, aad)).toEqual(payload);

    // Recover using recovery key
    const recovered = await unlockVaultWithRecoveryKey(recoveryKey, rotatedMeta);
    expect(await decryptJson<typeof payload>(recovered.itemKey, envelope, aad)).toEqual(payload);

    lockVaultKeys(keys);
    expect(keys.rawDek.every((b) => b === 0)).toBe(true);
  });

  it('completes ECDH P-256 pairing handshake with matching SAS and wraps DEK', async () => {
    const { keys } = await createNewVault('PairMaster!123', { kdfIterations: 10_000 });
    const deviceA = await generateEphemeralPairingKeyPair();
    const deviceB = await generateEphemeralPairingKeyPair();
    const nonce = 'c3luY3ZhdWx0LW5vbmNlLTEyMzQ1Ng';

    const matA = await derivePairingMaterials(deviceA.privateKey, deviceB.publicKeyB64, nonce);
    const matB = await derivePairingMaterials(deviceB.privateKey, deviceA.publicKeyB64, nonce);

    expect(matA.sasCode).toMatch(/^\d{6}$/);
    expect(matA.sasCode).toBe(matB.sasCode);

    const wrapped = await wrapDekForDevice(keys.rawDek, matA.pairKey, 'sess-1', keys.keyId);
    const unwrapped = await unwrapDekFromDevice(wrapped, matB.pairKey, 'sess-1');
    expect(Array.from(unwrapped)).toEqual(Array.from(keys.rawDek));
  });

  it('computes RFC 6238 TOTP and parses otpauth:// URI', async () => {
    // RFC 6238 SHA-1 test vector secret ("12345678901234567890" base32)
    const config = parseOtpAuthUri(
      'otpauth://totp/GitHub:alice%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=GitHub',
    );
    expect(config).not.toBeNull();
    const totp = await generateTotpCode(config!, 59_000);
    expect(totp.code).toBe('287082');
    expect(totp.secondsRemaining).toBe(1);
  });
});
