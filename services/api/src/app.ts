import { Hono } from 'hono';
import { z } from 'zod';
import {
  MAX_PAIRING_TTL_MS,
  encryptedEnvelopeSchema,
  kdfParamsSchema,
  syncOperationSchema,
} from '@syncvault/core';
import type { SyncVaultStore } from './store';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteLength: number): string {
  const arr = new Uint8Array(byteLength);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const registerSchema = z.object({
  email: z.string().email().max(254),
  authPassword: z.string().min(10).max(256),
  deviceName: z.string().min(1).max(64).default('Browser Device'),
  platform: z.enum(['chrome', 'brave', 'firefox', 'edge', 'web', 'android', 'other']).default('web'),
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  authPassword: z.string().min(1).max(256),
  deviceName: z.string().min(1).max(64).default('Browser Device'),
  platform: z.enum(['chrome', 'brave', 'firefox', 'edge', 'web', 'android', 'other']).default('web'),
});

const syncBatchSchema = z.object({
  operations: z.array(syncOperationSchema).min(1).max(200),
});

const pairingCreateSchema = z.object({
  initiatorPublicKey: z.string().min(32).max(512),
  nonce: z.string().min(16).max(128),
  ttlMs: z.number().int().min(10_000).max(MAX_PAIRING_TTL_MS).default(MAX_PAIRING_TTL_MS),
});

const pairingRespondSchema = z.object({
  responderPublicKey: z.string().min(32).max(512),
  responderDeviceName: z.string().min(1).max(64),
});

const pairingConfirmSchema = z.object({
  wrappedDekEnvelope: encryptedEnvelopeSchema,
});

const recoveryMetadataSchema = z.object({
  vaultId: z.string().uuid(),
  keyId: z.string().uuid(),
  kdf: kdfParamsSchema,
  wrappedDek: encryptedEnvelopeSchema,
  recoveryWrappedDek: encryptedEnvelopeSchema.nullable(),
  recoveryKeyHint: z.string().max(32).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type AuthContext = {
  userId: string;
  deviceId: string;
  tokenHash: string;
};

export function createSyncVaultApp(store: SyncVaultStore) {
  const app = new Hono<{ Variables: { auth: AuthContext } }>();

  app.get('/health', (c) =>
    c.json({ ok: true, service: 'syncvault-api', version: '0.1.0' }),
  );

  // --- Auth (strictly separated from vault master password) ---
  app.post('/v1/auth/register', async (c) => {
    const body = registerSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: 'Invalid registration payload' }, 400);
    }

    const email = body.data.email.toLowerCase();
    const existing = await store.findUserByEmail(email);
    if (existing) {
      return c.json({ error: 'Account already exists' }, 409);
    }

    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const deviceId = crypto.randomUUID();
    const salt = randomHex(16);
    const authPasswordHash = await sha256Hex(`${salt}:${body.data.authPassword}`);

    await store.createUser({
      id: userId,
      email,
      authPasswordHash,
      authPasswordSalt: salt,
      createdAt: now,
    });

    await store.createDevice(userId, {
      id: deviceId,
      name: body.data.deviceName,
      platform: body.data.platform,
      createdAt: now,
      lastSeenAt: now,
      lastSyncAt: null,
      revokedAt: null,
    });

    const accessToken = randomHex(32);
    const tokenHash = await sha256Hex(accessToken);
    await store.createSession({
      id: crypto.randomUUID(),
      userId,
      deviceId,
      tokenHash,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      revokedAt: null,
    });

    await store.logSecurityEvent(userId, 'account.registered', deviceId);
    return c.json({ userId, deviceId, accessToken }, 201);
  });

  app.post('/v1/auth/login', async (c) => {
    const body = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: 'Invalid login payload' }, 400);
    }

    const user = await store.findUserByEmail(body.data.email);
    if (!user) {
      return c.json({ error: 'Invalid credentials' }, 401);
    }

    const candidateHash = await sha256Hex(`${user.authPasswordSalt}:${body.data.authPassword}`);
    if (candidateHash !== user.authPasswordHash) {
      await store.logSecurityEvent(user.id, 'auth.failed');
      return c.json({ error: 'Invalid credentials' }, 401);
    }

    const now = new Date().toISOString();
    const deviceId = crypto.randomUUID();
    await store.createDevice(user.id, {
      id: deviceId,
      name: body.data.deviceName,
      platform: body.data.platform,
      createdAt: now,
      lastSeenAt: now,
      lastSyncAt: null,
      revokedAt: null,
    });

    const accessToken = randomHex(32);
    const tokenHash = await sha256Hex(accessToken);
    await store.createSession({
      id: crypto.randomUUID(),
      userId: user.id,
      deviceId,
      tokenHash,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      revokedAt: null,
    });

    await store.logSecurityEvent(user.id, 'auth.login', deviceId);
    return c.json({ userId: user.id, deviceId, accessToken });
  });

  // Auth middleware for all protected routes
  app.use('/v1/*', async (c, next) => {
    const path = c.req.path;
    if (path === '/v1/auth/register' || path === '/v1/auth/login') {
      return next();
    }
    const header = c.req.header('Authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    const tokenHash = await sha256Hex(token);
    const session = await store.findSessionByTokenHash(tokenHash);
    if (!session || session.revokedAt || Date.parse(session.expiresAt) <= Date.now()) {
      return c.json({ error: 'Session expired or revoked' }, 401);
    }
    const device = await store.getDevice(session.userId, session.deviceId);
    if (!device || device.revokedAt) {
      return c.json({ error: 'Device revoked' }, 403);
    }
    c.set('auth', { userId: session.userId, deviceId: session.deviceId, tokenHash });
    return next();
  });

  app.post('/v1/auth/logout', async (c) => {
    const auth = c.get('auth');
    await store.revokeSession(auth.tokenHash, new Date().toISOString());
    return c.json({ ok: true });
  });

  app.get('/v1/account', async (c) => {
    const auth = c.get('auth');
    const user = await store.findUserById(auth.userId);
    if (!user) return c.json({ error: 'Not found' }, 404);
    return c.json({ id: user.id, email: user.email, createdAt: user.createdAt, deviceId: auth.deviceId });
  });

  app.delete('/v1/account', async (c) => {
    const auth = c.get('auth');
    await store.deleteUser(auth.userId);
    return c.json({ ok: true });
  });

  // --- Devices ---
  app.get('/v1/devices', async (c) => {
    const auth = c.get('auth');
    const devices = await store.listDevices(auth.userId);
    return c.json({
      devices: devices.map((d) => ({ ...d, isCurrent: d.id === auth.deviceId })),
    });
  });

  app.delete('/v1/devices/:deviceId', async (c) => {
    const auth = c.get('auth');
    const deviceId = c.req.param('deviceId');
    const ok = await store.revokeDevice(auth.userId, deviceId, new Date().toISOString());
    if (!ok) return c.json({ error: 'Device not found' }, 404);
    await store.logSecurityEvent(auth.userId, 'device.revoked', deviceId);
    return c.json({ ok: true, revokedDeviceId: deviceId });
  });

  // --- Encrypted Sync Operations ---
  app.post('/v1/sync/operations', async (c) => {
    const auth = c.get('auth');
    const body = syncBatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: 'Invalid sync operation batch' }, 400);
    }
    const now = new Date().toISOString();
    const res = await store.appendSyncOperations(auth.userId, body.data.operations, now);
    await store.touchDeviceSync(auth.userId, auth.deviceId, now);
    return c.json(res);
  });

  app.get('/v1/sync/operations', async (c) => {
    const auth = c.get('auth');
    const afterCursor = Math.max(0, Number(c.req.query('after') ?? '0') || 0);
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? '100') || 100));
    const operations = await store.listSyncOperations(auth.userId, afterCursor, limit);
    const cursor = await store.getSyncCursor(auth.userId);
    await store.touchDeviceSync(auth.userId, auth.deviceId, new Date().toISOString());
    return c.json({ operations, cursor });
  });

  app.get('/v1/sync/status', async (c) => {
    const auth = c.get('auth');
    const cursor = await store.getSyncCursor(auth.userId);
    return c.json({ cursor, deviceId: auth.deviceId });
  });

  // --- Short-lived QR Pairing Relay ---
  app.post('/v1/pairing/sessions', async (c) => {
    const auth = c.get('auth');
    const body = pairingCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid pairing session payload' }, 400);

    const id = crypto.randomUUID();
    const expiresAt = Date.now() + body.data.ttlMs;
    await store.createPairingSession({
      id,
      userId: auth.userId,
      initiatorDeviceId: auth.deviceId,
      initiatorPublicKey: body.data.initiatorPublicKey,
      responderPublicKey: null,
      responderDeviceName: null,
      nonce: body.data.nonce,
      wrappedDekEnvelope: null,
      status: 'pending',
      expiresAt,
      createdAt: new Date().toISOString(),
    });
    await store.logSecurityEvent(auth.userId, 'pairing.created', auth.deviceId);
    return c.json({ sessionId: id, expiresAt }, 201);
  });

  app.get('/v1/pairing/sessions/:id', async (c) => {
    const auth = c.get('auth');
    const s = await store.getPairingSession(c.req.param('id'));
    if (!s || s.userId !== auth.userId) return c.json({ error: 'Not found' }, 404);
    if (s.expiresAt <= Date.now() && s.status !== 'completed') {
      return c.json({ error: 'Pairing session expired' }, 410);
    }
    return c.json({
      id: s.id,
      status: s.status,
      initiatorPublicKey: s.initiatorPublicKey,
      responderPublicKey: s.responderPublicKey,
      responderDeviceName: s.responderDeviceName,
      wrappedDekEnvelope: s.wrappedDekEnvelope,
      expiresAt: s.expiresAt,
    });
  });

  app.post('/v1/pairing/sessions/:id/respond', async (c) => {
    const auth = c.get('auth');
    const s = await store.getPairingSession(c.req.param('id'));
    if (!s || s.userId !== auth.userId) return c.json({ error: 'Not found' }, 404);
    if (s.expiresAt <= Date.now()) return c.json({ error: 'Pairing session expired' }, 410);
    if (s.status !== 'pending') return c.json({ error: 'Pairing session already used' }, 409);

    const body = pairingRespondSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid response payload' }, 400);

    s.responderPublicKey = body.data.responderPublicKey;
    s.responderDeviceName = body.data.responderDeviceName;
    s.status = 'responded';
    await store.updatePairingSession(s);
    return c.json({ ok: true, status: s.status });
  });

  app.post('/v1/pairing/sessions/:id/confirm', async (c) => {
    const auth = c.get('auth');
    const s = await store.getPairingSession(c.req.param('id'));
    if (!s || s.userId !== auth.userId) return c.json({ error: 'Not found' }, 404);
    if (s.expiresAt <= Date.now()) return c.json({ error: 'Pairing session expired' }, 410);
    if (s.status !== 'responded') return c.json({ error: 'Pairing session not ready' }, 409);

    const body = pairingConfirmSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid wrapped key envelope' }, 400);

    s.wrappedDekEnvelope = body.data.wrappedDekEnvelope;
    s.status = 'confirmed';
    await store.updatePairingSession(s);
    await store.logSecurityEvent(auth.userId, 'pairing.confirmed', auth.deviceId);
    return c.json({ ok: true, status: s.status });
  });

  // --- Recovery Metadata (non-secret / wrapped only) ---
  app.post('/v1/recovery/metadata', async (c) => {
    const auth = c.get('auth');
    const body = recoveryMetadataSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid recovery metadata' }, 400);
    await store.saveRecoveryMetadata(auth.userId, body.data);
    return c.json({ ok: true });
  });

  app.get('/v1/recovery/metadata', async (c) => {
    const auth = c.get('auth');
    const meta = await store.getRecoveryMetadata(auth.userId);
    if (!meta) return c.json({ error: 'Not found' }, 404);
    return c.json(meta);
  });

  return app;
}
