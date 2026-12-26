import type { DecryptedVault, EncryptedEnvelope } from '@syncvault/core';
import { decryptJson, encryptJson, type UnlockedVaultKeys } from '@syncvault/crypto-web';

export interface EncryptedBackupFile {
  format: 'syncvault-encrypted-backup';
  schemaVersion: 1;
  vaultId: string;
  keyId: string;
  exportedAt: string;
  envelope: EncryptedEnvelope;
}

export async function createEncryptedBackup(
  vault: DecryptedVault,
  keys: UnlockedVaultKeys,
): Promise<EncryptedBackupFile> {
  const exportedAt = new Date().toISOString();
  const envelope = await encryptJson(keys.backupKey, vault, keys.keyId, {
    v: 1,
    purpose: 'encrypted-backup',
    recordId: vault.vaultId,
    version: 1,
  });

  return {
    format: 'syncvault-encrypted-backup',
    schemaVersion: 1,
    vaultId: vault.vaultId,
    keyId: keys.keyId,
    exportedAt,
    envelope,
  };
}

export async function restoreEncryptedBackup(
  backup: EncryptedBackupFile,
  keys: UnlockedVaultKeys,
): Promise<DecryptedVault> {
  if (backup.format !== 'syncvault-encrypted-backup' || backup.schemaVersion !== 1) {
    throw new Error('Unsupported SyncVault backup file format');
  }
  return decryptJson<DecryptedVault>(keys.backupKey, backup.envelope, {
    v: 1,
    purpose: 'encrypted-backup',
    recordId: backup.vaultId,
    version: 1,
  });
}
