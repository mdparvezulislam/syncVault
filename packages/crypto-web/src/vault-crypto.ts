import type { EncryptedEnvelope, KdfParams, VaultKeyMetadata } from '@syncvault/core';
import { decryptBytes, encryptBytes } from './cipher';
import { bytesToBase64Url, randomBytes, utf8ToBytes, zeroBytes } from './encoding';
import { createDefaultKdfParams, deriveMasterSeed, deriveSubKey } from './kdf';

const KEY_INFO_MWK = 'syncvault/v1/master-wrap-key';
const KEY_INFO_RWK = 'syncvault/v1/recovery-wrap-key';
const KEY_INFO_ITEM = 'syncvault/v1/item-key';
const KEY_INFO_BACKUP = 'syncvault/v1/backup-key';

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface UnlockedVaultKeys {
  vaultId: string;
  keyId: string;
  itemKey: CryptoKey;
  backupKey: CryptoKey;
  /** Raw DEK held in memory only while unlocked; zeroed on lock() */
  rawDek: Uint8Array<ArrayBuffer>;
}

/**
 * Generates a high-entropy human-readable recovery key (SV-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX).
 */
export function generateRecoveryKey(): string {
  const bytes = randomBytes(24);
  const chars: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    chars.push(RECOVERY_ALPHABET[bytes[i]! % RECOVERY_ALPHABET.length]!);
  }
  const groups: string[] = ['SV'];
  for (let i = 0; i < chars.length; i += 4) {
    groups.push(chars.slice(i, i + 4).join(''));
  }
  return groups.join('-');
}

function normalizeRecoveryKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function deriveRecoveryWrappingKey(recoveryKey: string): Promise<CryptoKey> {
  const normalized = normalizeRecoveryKey(recoveryKey);
  if (normalized.length < 18) {
    throw new Error('Invalid recovery key format');
  }
  const seed = utf8ToBytes(normalized);
  return deriveSubKey(seed, KEY_INFO_RWK);
}

async function expandDek(
  vaultId: string,
  keyId: string,
  rawDek: Uint8Array<ArrayBuffer>,
): Promise<UnlockedVaultKeys> {
  const itemKey = await deriveSubKey(rawDek, KEY_INFO_ITEM);
  const backupKey = await deriveSubKey(rawDek, KEY_INFO_BACKUP);
  return { vaultId, keyId, itemKey, backupKey, rawDek };
}

export async function createNewVault(
  masterPassword: string,
  options?: { kdfIterations?: number; vaultId?: string },
): Promise<{
  metadata: VaultKeyMetadata;
  keys: UnlockedVaultKeys;
  recoveryKey: string;
}> {
  const vaultId = options?.vaultId ?? crypto.randomUUID();
  const keyId = crypto.randomUUID();
  const now = new Date().toISOString();
  const kdf: KdfParams = createDefaultKdfParams(options?.kdfIterations);
  const rawDek = randomBytes(32);

  const masterSeed = await deriveMasterSeed(masterPassword, kdf);
  const mwk = await deriveSubKey(masterSeed, KEY_INFO_MWK);
  zeroBytes(masterSeed);

  const wrappedDek = await encryptBytes(mwk, rawDek, keyId, {
    v: 1,
    purpose: 'dek-wrap-master',
    recordId: vaultId,
    version: 1,
  });

  const recoveryKey = generateRecoveryKey();
  const rwk = await deriveRecoveryWrappingKey(recoveryKey);
  const recoveryWrappedDek = await encryptBytes(rwk, rawDek, keyId, {
    v: 1,
    purpose: 'dek-wrap-recovery',
    recordId: vaultId,
    version: 1,
  });

  const metadata: VaultKeyMetadata = {
    vaultId,
    keyId,
    kdf,
    wrappedDek,
    recoveryWrappedDek,
    recoveryKeyHint: `${recoveryKey.slice(0, 7)}••••${recoveryKey.slice(-4)}`,
    createdAt: now,
    updatedAt: now,
  };

  const keys = await expandDek(vaultId, keyId, rawDek);
  return { metadata, keys, recoveryKey };
}

export async function unlockVaultWithPassword(
  masterPassword: string,
  metadata: VaultKeyMetadata,
): Promise<UnlockedVaultKeys> {
  const masterSeed = await deriveMasterSeed(masterPassword, metadata.kdf);
  const mwk = await deriveSubKey(masterSeed, KEY_INFO_MWK);
  zeroBytes(masterSeed);

  const rawDek = await decryptBytes(mwk, metadata.wrappedDek, {
    v: 1,
    purpose: 'dek-wrap-master',
    recordId: metadata.vaultId,
    version: 1,
  });

  return expandDek(metadata.vaultId, metadata.keyId, rawDek);
}

export async function unlockVaultWithRecoveryKey(
  recoveryKey: string,
  metadata: VaultKeyMetadata,
): Promise<UnlockedVaultKeys> {
  if (!metadata.recoveryWrappedDek) {
    throw new Error('Recovery key is not configured for this vault');
  }
  const rwk = await deriveRecoveryWrappingKey(recoveryKey);
  const rawDek = await decryptBytes(rwk, metadata.recoveryWrappedDek, {
    v: 1,
    purpose: 'dek-wrap-recovery',
    recordId: metadata.vaultId,
    version: 1,
  });
  return expandDek(metadata.vaultId, metadata.keyId, rawDek);
}

/**
 * Rotates the master password by deriving a new MWK and re-wrapping the existing DEK.
 * Does not require re-encrypting every individual vault record.
 */
export async function rotateMasterPassword(
  currentKeys: UnlockedVaultKeys,
  metadata: VaultKeyMetadata,
  newMasterPassword: string,
  options?: { kdfIterations?: number },
): Promise<VaultKeyMetadata> {
  const newKdf = createDefaultKdfParams(options?.kdfIterations ?? metadata.kdf.iterations);
  const masterSeed = await deriveMasterSeed(newMasterPassword, newKdf);
  const newMwk = await deriveSubKey(masterSeed, KEY_INFO_MWK);
  zeroBytes(masterSeed);

  const wrappedDek = await encryptBytes(newMwk, currentKeys.rawDek, metadata.keyId, {
    v: 1,
    purpose: 'dek-wrap-master',
    recordId: metadata.vaultId,
    version: 1,
  });

  return {
    ...metadata,
    kdf: newKdf,
    wrappedDek,
    updatedAt: new Date().toISOString(),
  };
}

export async function regenerateRecoveryKey(
  currentKeys: UnlockedVaultKeys,
  metadata: VaultKeyMetadata,
): Promise<{ metadata: VaultKeyMetadata; recoveryKey: string }> {
  const recoveryKey = generateRecoveryKey();
  const rwk = await deriveRecoveryWrappingKey(recoveryKey);
  const recoveryWrappedDek = await encryptBytes(rwk, currentKeys.rawDek, metadata.keyId, {
    v: 1,
    purpose: 'dek-wrap-recovery',
    recordId: metadata.vaultId,
    version: 1,
  });

  return {
    recoveryKey,
    metadata: {
      ...metadata,
      recoveryWrappedDek,
      recoveryKeyHint: `${recoveryKey.slice(0, 7)}••••${recoveryKey.slice(-4)}`,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function lockVaultKeys(keys: UnlockedVaultKeys | null): void {
  if (!keys) return;
  zeroBytes(keys.rawDek);
}

export async function wrapDekForDevice(
  rawDek: Uint8Array<ArrayBuffer>,
  pairKey: CryptoKey,
  sessionId: string,
  keyId: string,
): Promise<EncryptedEnvelope> {
  return encryptBytes(pairKey, rawDek, keyId, {
    v: 1,
    purpose: 'dek-wrap-device-pair',
    recordId: sessionId,
    version: 1,
  });
}

export async function unwrapDekFromDevice(
  envelope: EncryptedEnvelope,
  pairKey: CryptoKey,
  sessionId: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return decryptBytes(pairKey, envelope, {
    v: 1,
    purpose: 'dek-wrap-device-pair',
    recordId: sessionId,
    version: 1,
  });
}

export function generateOpaqueId(): string {
  return bytesToBase64Url(randomBytes(16));
}
