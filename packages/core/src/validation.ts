import { z } from 'zod';

export const encryptedEnvelopeSchema = z.object({
  v: z.literal(1),
  alg: z.literal('AES-256-GCM'),
  kid: z.string().min(1).max(128),
  iv: z.string().min(12).max(64),
  ct: z.string().min(16),
  aad: z.string().min(1),
});

export const kdfParamsSchema = z.object({
  alg: z.enum(['PBKDF2-SHA256', 'ARGON2ID']),
  salt: z.string().min(16).max(128),
  iterations: z.number().int().min(1).max(5_000_000),
  memoryKiB: z.number().int().positive().optional(),
  parallelism: z.number().int().positive().optional(),
});

export const customFieldSchema = z.object({
  id: z.string().min(1),
  label: z.string().max(120),
  value: z.string().max(4000),
  type: z.enum(['text', 'hidden', 'url']),
});

export const passwordHistoryEntrySchema = z.object({
  password: z.string(),
  changedAt: z.string(),
  source: z.enum(['edit', 'merge', 'import', 'conflict']).optional(),
});

export const totpConfigSchema = z.object({
  secret: z.string().min(8).max(256),
  algorithm: z.enum(['SHA-1', 'SHA-256', 'SHA-512']),
  digits: z.union([z.literal(6), z.literal(8)]),
  period: z.number().int().min(15).max(120),
  issuer: z.string().max(120).optional(),
  account: z.string().max(200).optional(),
});

export const loginItemSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('login'),
  title: z.string().min(1).max(240),
  url: z.string().max(2048),
  origin: z.string().max(512),
  username: z.string().max(320),
  password: z.string().max(1024),
  notes: z.string().max(16_000),
  folderId: z.string().uuid().nullable(),
  tags: z.array(z.string().max(64)).max(50),
  favorite: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  passwordChangedAt: z.string(),
  lastUsedAt: z.string().nullable(),
  customFields: z.array(customFieldSchema).max(50),
  passwordHistory: z.array(passwordHistoryEntrySchema).max(50),
  totp: totpConfigSchema.nullable(),
  version: z.number().int().min(1),
  archived: z.boolean(),
  deletedAt: z.string().nullable(),
});

export const secureNoteSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('note'),
  title: z.string().min(1).max(240),
  body: z.string().max(100_000),
  folderId: z.string().uuid().nullable(),
  tags: z.array(z.string().max(64)).max(50),
  favorite: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int().min(1),
  archived: z.boolean(),
  deletedAt: z.string().nullable(),
});

export const bookmarkSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('bookmark'),
  title: z.string().min(1).max(500),
  url: z.string().min(1).max(4096),
  canonicalUrl: z.string().max(4096),
  description: z.string().max(4000),
  folderId: z.string().uuid().nullable(),
  tags: z.array(z.string().max(64)).max(50),
  favorite: z.boolean(),
  sourceBrowser: z.string().max(64).optional(),
  faviconUrl: z.string().max(2048).optional(),
  order: z.number().int().min(0),
  readingList: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int().min(1),
  archived: z.boolean(),
  deletedAt: z.string().nullable(),
});

export const folderSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('folder'),
  name: z.string().min(1).max(120),
  parentId: z.string().uuid().nullable(),
  scope: z.enum(['vault', 'bookmark', 'all']),
  order: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int().min(1),
  deletedAt: z.string().nullable(),
});

export const syncOperationSchema = z.object({
  opId: z.string().uuid(),
  recordId: z.string().uuid(),
  recordType: z.enum(['login', 'note', 'bookmark', 'folder']),
  deviceId: z.string().uuid(),
  seq: z.number().int().min(0),
  baseVersion: z.number().int().min(0),
  action: z.enum(['create', 'update', 'move', 'favorite', 'archive', 'delete', 'restore']),
  envelope: encryptedEnvelopeSchema,
  schemaVersion: z.number().int().min(1),
  clientTimestamp: z.string(),
});
