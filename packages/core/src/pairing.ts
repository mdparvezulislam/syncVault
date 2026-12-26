import type { PairingSessionInfo } from './types';

export const PAIRING_URI_SCHEME = 'syncvault://pair';
export const MAX_PAIRING_TTL_MS = 120_000; // 2 minutes max

const FORBIDDEN_PARAMS = new Set([
  'password',
  'masterpassword',
  'dek',
  'vaultkey',
  'recoverykey',
  'token',
  'accesstoken',
  'refreshtoken',
]);

export function buildPairingUri(info: PairingSessionInfo): string {
  const params = new URLSearchParams({
    v: String(info.version),
    sid: info.sessionId,
    pub: info.initiatorPublicKey,
    nonce: info.nonce,
    exp: String(info.expiresAt),
    name: info.deviceName.slice(0, 64),
  });
  return `${PAIRING_URI_SCHEME}?${params.toString()}`;
}

export function parseAndValidatePairingUri(
  rawUri: string,
  nowMs: number = Date.now(),
): { ok: true; session: PairingSessionInfo } | { ok: false; error: string } {
  const trimmed = rawUri.trim();
  if (!trimmed.startsWith(`${PAIRING_URI_SCHEME}?`)) {
    return { ok: false, error: 'Invalid pairing QR scheme' };
  }

  let params: URLSearchParams;
  try {
    const q = trimmed.slice(PAIRING_URI_SCHEME.length + 1);
    params = new URLSearchParams(q);
  } catch {
    return { ok: false, error: 'Malformed pairing URI parameters' };
  }

  for (const key of params.keys()) {
    if (FORBIDDEN_PARAMS.has(key.toLowerCase())) {
      return { ok: false, error: `Forbidden secret field in pairing QR: ${key}` };
    }
  }

  const version = Number(params.get('v'));
  if (version !== 1) {
    return { ok: false, error: 'Unsupported pairing protocol version' };
  }

  const sessionId = params.get('sid') ?? '';
  const pub = params.get('pub') ?? '';
  const nonce = params.get('nonce') ?? '';
  const exp = Number(params.get('exp'));
  const name = params.get('name') ?? 'Unknown Device';

  if (!sessionId || sessionId.length < 8) {
    return { ok: false, error: 'Missing or invalid pairing session ID' };
  }
  if (!pub || pub.length < 32) {
    return { ok: false, error: 'Missing or invalid ephemeral public key' };
  }
  if (!nonce || nonce.length < 16) {
    return { ok: false, error: 'Missing or invalid pairing nonce' };
  }
  if (!Number.isFinite(exp)) {
    return { ok: false, error: 'Invalid pairing expiry timestamp' };
  }
  if (exp <= nowMs) {
    return { ok: false, error: 'Pairing QR code has expired' };
  }
  if (exp - nowMs > MAX_PAIRING_TTL_MS + 10_000) {
    return { ok: false, error: 'Pairing QR TTL exceeds security maximum (120s)' };
  }

  return {
    ok: true,
    session: {
      version: 1,
      sessionId,
      initiatorPublicKey: pub,
      nonce,
      expiresAt: exp,
      deviceName: name.slice(0, 64),
    },
  };
}
