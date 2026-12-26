import { describe, expect, it } from 'vitest';
import { createSyncVaultApp } from './app';
import { InMemorySyncVaultStore } from './store';

function makeOp(deviceId: string, opId = crypto.randomUUID()) {
  return {
    opId,
    recordId: crypto.randomUUID(),
    recordType: 'login' as const,
    deviceId,
    seq: 1,
    baseVersion: 0,
    action: 'create' as const,
    envelope: {
      v: 1 as const,
      alg: 'AES-256-GCM' as const,
      kid: 'key-1',
      iv: 'AAAAAAAAAAAAAAAA',
      ct: 'BBBBBBBBBBBBBBBBBBBBBBBB',
      aad: 'eyJ2IjoxfQ',
    },
    schemaVersion: 1,
    clientTimestamp: new Date().toISOString(),
  };
}

describe('syncvault zero-knowledge API', () => {
  it('registers two devices, syncs encrypted ops idempotently, and blocks revoked device', async () => {
    const store = new InMemorySyncVaultStore();
    const app = createSyncVaultApp(store);

    // Register Device A
    const regRes = await app.request('/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        authPassword: 'AccountAuthPassword!123',
        deviceName: 'Chrome Desktop',
        platform: 'chrome',
      }),
    });
    expect(regRes.status).toBe(201);
    const devA = (await regRes.json()) as { accessToken: string; deviceId: string };

    // Login Device B
    const loginRes = await app.request('/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        authPassword: 'AccountAuthPassword!123',
        deviceName: 'Brave Desktop',
        platform: 'brave',
      }),
    });
    expect(loginRes.status).toBe(200);
    const devB = (await loginRes.json()) as { accessToken: string; deviceId: string };

    // Device A uploads an encrypted op twice (idempotency check)
    const op = makeOp(devA.deviceId);
    const up1 = await app.request('/v1/sync/operations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devA.accessToken}` },
      body: JSON.stringify({ operations: [op] }),
    });
    const up1Json = (await up1.json()) as { accepted: number; duplicates: number; cursor: number };
    expect(up1Json.accepted).toBe(1);
    expect(up1Json.cursor).toBe(1);

    const up2 = await app.request('/v1/sync/operations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devA.accessToken}` },
      body: JSON.stringify({ operations: [op] }),
    });
    const up2Json = (await up2.json()) as { accepted: number; duplicates: number; cursor: number };
    expect(up2Json.accepted).toBe(0);
    expect(up2Json.duplicates).toBe(1);

    // Device B pulls incremental ops
    const pull = await app.request('/v1/sync/operations?after=0', {
      headers: { Authorization: `Bearer ${devB.accessToken}` },
    });
    const pullJson = (await pull.json()) as { operations: Array<{ opId: string }>; cursor: number };
    expect(pullJson.operations.length).toBe(1);
    expect(pullJson.operations[0]!.opId).toBe(op.opId);

    // Revoke Device B -> future requests immediately rejected
    const revoke = await app.request(`/v1/devices/${devB.deviceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${devA.accessToken}` },
    });
    expect(revoke.status).toBe(200);

    const blocked = await app.request('/v1/sync/status', {
      headers: { Authorization: `Bearer ${devB.accessToken}` },
    });
    expect(blocked.status).toBe(401);
  });

  it('enforces cross-account isolation and one-time pairing consumption', async () => {
    const store = new InMemorySyncVaultStore();
    const app = createSyncVaultApp(store);

    const a = (await (
      await app.request('/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@example.com', authPassword: 'PasswordA!12345' }),
      })
    ).json()) as { accessToken: string };

    const b = (await (
      await app.request('/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'b@example.com', authPassword: 'PasswordB!12345' }),
      })
    ).json()) as { accessToken: string };

    const pairRes = await app.request('/v1/pairing/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.accessToken}` },
      body: JSON.stringify({ initiatorPublicKey: 'K'.repeat(48), nonce: 'N'.repeat(24) }),
    });
    const { sessionId } = (await pairRes.json()) as { sessionId: string };

    // User B cannot view User A's pairing session
    const cross = await app.request(`/v1/pairing/sessions/${sessionId}`, {
      headers: { Authorization: `Bearer ${b.accessToken}` },
    });
    expect(cross.status).toBe(404);

    // Respond once succeeds; second respond fails (one-time)
    const r1 = await app.request(`/v1/pairing/sessions/${sessionId}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.accessToken}` },
      body: JSON.stringify({ responderPublicKey: 'R'.repeat(48), responderDeviceName: 'Android' }),
    });
    expect(r1.status).toBe(200);

    const r2 = await app.request(`/v1/pairing/sessions/${sessionId}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.accessToken}` },
      body: JSON.stringify({ responderPublicKey: 'R'.repeat(48), responderDeviceName: 'Android' }),
    });
    expect(r2.status).toBe(409);
  });
});
