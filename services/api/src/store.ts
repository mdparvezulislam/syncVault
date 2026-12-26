import type { DeviceInfo, SyncOperation, VaultKeyMetadata } from '@syncvault/core';

export interface StoredUser {
  id: string;
  email: string;
  authPasswordHash: string;
  authPasswordSalt: string;
  createdAt: string;
}

export interface StoredSession {
  id: string;
  userId: string;
  deviceId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface StoredPairingSession {
  id: string;
  userId: string;
  initiatorDeviceId: string;
  initiatorPublicKey: string;
  responderPublicKey: string | null;
  responderDeviceName: string | null;
  nonce: string;
  wrappedDekEnvelope: unknown | null;
  status: 'pending' | 'responded' | 'confirmed' | 'completed' | 'expired' | 'cancelled';
  expiresAt: number;
  createdAt: string;
}

export interface StoredSyncOperation extends SyncOperation {
  cursor: number;
  userId: string;
  serverReceivedAt: string;
}

export interface SyncVaultStore {
  createUser(user: StoredUser): Promise<void>;
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(id: string): Promise<StoredUser | null>;
  deleteUser(id: string): Promise<void>;

  createDevice(userId: string, device: DeviceInfo): Promise<void>;
  listDevices(userId: string): Promise<DeviceInfo[]>;
  getDevice(userId: string, deviceId: string): Promise<DeviceInfo | null>;
  revokeDevice(userId: string, deviceId: string, revokedAt: string): Promise<boolean>;
  touchDeviceSync(userId: string, deviceId: string, nowIso: string): Promise<void>;

  createSession(session: StoredSession): Promise<void>;
  findSessionByTokenHash(tokenHash: string): Promise<StoredSession | null>;
  revokeSession(tokenHash: string, revokedAt: string): Promise<void>;
  revokeSessionsForDevice(userId: string, deviceId: string, revokedAt: string): Promise<void>;

  appendSyncOperations(
    userId: string,
    ops: SyncOperation[],
    nowIso: string,
  ): Promise<{ accepted: number; duplicates: number; cursor: number }>;
  listSyncOperations(userId: string, afterCursor: number, limit: number): Promise<StoredSyncOperation[]>;
  getSyncCursor(userId: string): Promise<number>;

  createPairingSession(session: StoredPairingSession): Promise<void>;
  getPairingSession(id: string): Promise<StoredPairingSession | null>;
  updatePairingSession(session: StoredPairingSession): Promise<void>;

  saveRecoveryMetadata(userId: string, meta: VaultKeyMetadata): Promise<void>;
  getRecoveryMetadata(userId: string): Promise<VaultKeyMetadata | null>;

  logSecurityEvent(userId: string, eventType: string, deviceId?: string): Promise<void>;
}

export class InMemorySyncVaultStore implements SyncVaultStore {
  private users = new Map<string, StoredUser>();
  private usersByEmail = new Map<string, string>();
  private devices = new Map<string, DeviceInfo & { userId: string }>();
  private sessions = new Map<string, StoredSession>();
  private pairing = new Map<string, StoredPairingSession>();
  private cursors = new Map<string, number>();
  private ops = new Map<string, StoredSyncOperation[]>();
  private opIds = new Set<string>();
  private recovery = new Map<string, VaultKeyMetadata>();
  public securityEvents: Array<{ userId: string; eventType: string; deviceId?: string; at: string }> = [];

  async createUser(user: StoredUser): Promise<void> {
    this.users.set(user.id, user);
    this.usersByEmail.set(user.email.toLowerCase(), user.id);
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const id = this.usersByEmail.get(email.toLowerCase());
    return id ? (this.users.get(id) ?? null) : null;
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    return this.users.get(id) ?? null;
  }

  async deleteUser(id: string): Promise<void> {
    const user = this.users.get(id);
    if (user) {
      this.usersByEmail.delete(user.email.toLowerCase());
      this.users.delete(id);
    }
    for (const [k, d] of this.devices.entries()) {
      if (d.userId === id) this.devices.delete(k);
    }
    for (const [k, s] of this.sessions.entries()) {
      if (s.userId === id) this.sessions.delete(k);
    }
    this.ops.delete(id);
    this.cursors.delete(id);
    this.recovery.delete(id);
  }

  async createDevice(userId: string, device: DeviceInfo): Promise<void> {
    this.devices.set(device.id, { ...device, userId });
  }

  async listDevices(userId: string): Promise<DeviceInfo[]> {
    const list: DeviceInfo[] = [];
    for (const d of this.devices.values()) {
      if (d.userId === userId) {
        const { userId: _omit, ...rest } = d;
        list.push(rest);
      }
    }
    return list;
  }

  async getDevice(userId: string, deviceId: string): Promise<DeviceInfo | null> {
    const d = this.devices.get(deviceId);
    if (!d || d.userId !== userId) return null;
    const { userId: _omit, ...rest } = d;
    return rest;
  }

  async revokeDevice(userId: string, deviceId: string, revokedAt: string): Promise<boolean> {
    const d = this.devices.get(deviceId);
    if (!d || d.userId !== userId) return false;
    d.revokedAt = revokedAt;
    await this.revokeSessionsForDevice(userId, deviceId, revokedAt);
    return true;
  }

  async touchDeviceSync(userId: string, deviceId: string, nowIso: string): Promise<void> {
    const d = this.devices.get(deviceId);
    if (d && d.userId === userId) {
      d.lastSeenAt = nowIso;
      d.lastSyncAt = nowIso;
    }
  }

  async createSession(session: StoredSession): Promise<void> {
    this.sessions.set(session.tokenHash, session);
  }

  async findSessionByTokenHash(tokenHash: string): Promise<StoredSession | null> {
    return this.sessions.get(tokenHash) ?? null;
  }

  async revokeSession(tokenHash: string, revokedAt: string): Promise<void> {
    const s = this.sessions.get(tokenHash);
    if (s) s.revokedAt = revokedAt;
  }

  async revokeSessionsForDevice(userId: string, deviceId: string, revokedAt: string): Promise<void> {
    for (const s of this.sessions.values()) {
      if (s.userId === userId && s.deviceId === deviceId) {
        s.revokedAt = revokedAt;
      }
    }
  }

  async appendSyncOperations(
    userId: string,
    incoming: SyncOperation[],
    nowIso: string,
  ): Promise<{ accepted: number; duplicates: number; cursor: number }> {
    let cursor = this.cursors.get(userId) ?? 0;
    const list = this.ops.get(userId) ?? [];
    let accepted = 0;
    let duplicates = 0;

    for (const op of incoming) {
      const key = `${userId}:${op.opId}`;
      if (this.opIds.has(key)) {
        duplicates += 1;
        continue;
      }
      this.opIds.add(key);
      cursor += 1;
      list.push({
        ...op,
        cursor,
        userId,
        serverReceivedAt: nowIso,
      });
      accepted += 1;
    }

    this.cursors.set(userId, cursor);
    this.ops.set(userId, list);
    return { accepted, duplicates, cursor };
  }

  async listSyncOperations(
    userId: string,
    afterCursor: number,
    limit: number,
  ): Promise<StoredSyncOperation[]> {
    const list = this.ops.get(userId) ?? [];
    return list.filter((o) => o.cursor > afterCursor).slice(0, limit);
  }

  async getSyncCursor(userId: string): Promise<number> {
    return this.cursors.get(userId) ?? 0;
  }

  async createPairingSession(session: StoredPairingSession): Promise<void> {
    this.pairing.set(session.id, session);
  }

  async getPairingSession(id: string): Promise<StoredPairingSession | null> {
    return this.pairing.get(id) ?? null;
  }

  async updatePairingSession(session: StoredPairingSession): Promise<void> {
    this.pairing.set(session.id, session);
  }

  async saveRecoveryMetadata(userId: string, meta: VaultKeyMetadata): Promise<void> {
    this.recovery.set(userId, meta);
  }

  async getRecoveryMetadata(userId: string): Promise<VaultKeyMetadata | null> {
    return this.recovery.get(userId) ?? null;
  }

  async logSecurityEvent(userId: string, eventType: string, deviceId?: string): Promise<void> {
    this.securityEvents.push({
      userId,
      eventType,
      deviceId,
      at: new Date().toISOString(),
    });
  }
}
