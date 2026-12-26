export type IsoTimestamp = string;

export type VaultItemType = 'login' | 'note' | 'bookmark' | 'folder';

export interface CustomField {
  id: string;
  label: string;
  value: string;
  type: 'text' | 'hidden' | 'url';
}

export interface PasswordHistoryEntry {
  password: string;
  changedAt: IsoTimestamp;
  source?: 'edit' | 'merge' | 'import' | 'conflict';
}

export interface TotpConfig {
  secret: string;
  algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512';
  digits: 6 | 8;
  period: number;
  issuer?: string;
  account?: string;
}

export interface BaseRecord {
  id: string;
  type: VaultItemType;
  folderId: string | null;
  tags: string[];
  favorite: boolean;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  version: number;
  archived: boolean;
  deletedAt: IsoTimestamp | null;
}

export interface LoginItem extends BaseRecord {
  type: 'login';
  title: string;
  url: string;
  origin: string;
  username: string;
  password: string;
  notes: string;
  passwordChangedAt: IsoTimestamp;
  lastUsedAt: IsoTimestamp | null;
  customFields: CustomField[];
  passwordHistory: PasswordHistoryEntry[];
  totp: TotpConfig | null;
}

export interface SecureNote extends BaseRecord {
  type: 'note';
  title: string;
  body: string;
}

export interface Bookmark extends BaseRecord {
  type: 'bookmark';
  title: string;
  url: string;
  canonicalUrl: string;
  description: string;
  sourceBrowser?: string;
  faviconUrl?: string;
  order: number;
  readingList?: boolean;
}

export interface Folder {
  id: string;
  type: 'folder';
  name: string;
  parentId: string | null;
  scope: 'vault' | 'bookmark' | 'all';
  order: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  version: number;
  deletedAt: IsoTimestamp | null;
}

export type VaultItem = LoginItem | SecureNote | Bookmark | Folder;

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-256-GCM';
  kid: string;
  iv: string;
  ct: string;
  aad: string;
}

export interface KdfParams {
  alg: 'PBKDF2-SHA256' | 'ARGON2ID';
  salt: string;
  iterations: number;
  memoryKiB?: number;
  parallelism?: number;
}

export interface VaultKeyMetadata {
  vaultId: string;
  keyId: string;
  kdf: KdfParams;
  wrappedDek: EncryptedEnvelope;
  recoveryWrappedDek: EncryptedEnvelope | null;
  recoveryKeyHint?: string;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export type SyncOpAction =
  | 'create'
  | 'update'
  | 'move'
  | 'favorite'
  | 'archive'
  | 'delete'
  | 'restore';

export interface SyncOperation {
  opId: string;
  recordId: string;
  recordType: VaultItemType;
  deviceId: string;
  seq: number;
  baseVersion: number;
  action: SyncOpAction;
  envelope: EncryptedEnvelope;
  schemaVersion: number;
  clientTimestamp: IsoTimestamp;
}

export interface SyncCursor {
  accountId: string;
  lastCursor: number;
  lastSyncedAt: IsoTimestamp | null;
}

export type SyncStatus = 'synced' | 'pending' | 'offline' | 'conflict' | 'error' | 'paused';

export interface ConflictRecord {
  id: string;
  recordId: string;
  recordType: VaultItemType;
  reason: 'password-conflict' | 'delete-vs-update' | 'bookmark-conflict' | 'note-conflict';
  localItem: VaultItem;
  remoteItem: VaultItem;
  detectedAt: IsoTimestamp;
  resolved: boolean;
}

export interface DeviceInfo {
  id: string;
  name: string;
  platform: 'chrome' | 'brave' | 'firefox' | 'edge' | 'web' | 'android' | 'other';
  browserVersion?: string;
  createdAt: IsoTimestamp;
  lastSeenAt: IsoTimestamp;
  lastSyncAt: IsoTimestamp | null;
  revokedAt: IsoTimestamp | null;
  isCurrent?: boolean;
}

export interface PairingSessionInfo {
  version: 1;
  sessionId: string;
  initiatorPublicKey: string;
  nonce: string;
  expiresAt: number;
  deviceName: string;
}

export interface SiteExclusion {
  origin: string;
  disableAutofill: boolean;
  neverSave: boolean;
  addedAt: IsoTimestamp;
}

export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
  autoLockMinutes: number; // 0 = never (with warning)
  clipboardClearSeconds: number; // 0 = disabled
  autofillEnabled: boolean;
  allowHttpAutofill: boolean;
  syncPasswords: boolean;
  syncBookmarks: boolean;
  syncNotes: boolean;
  syncPaused: boolean;
  siteExclusions: SiteExclusion[];
  reducedMotion: boolean;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  theme: 'light',
  autoLockMinutes: 15,
  clipboardClearSeconds: 30,
  autofillEnabled: true,
  allowHttpAutofill: false,
  syncPasswords: true,
  syncBookmarks: true,
  syncNotes: true,
  syncPaused: false,
  siteExclusions: [],
  reducedMotion: false,
};

export interface DecryptedVault {
  vaultId: string;
  logins: LoginItem[];
  notes: SecureNote[];
  bookmarks: Bookmark[];
  folders: Folder[];
}
