import type { TotpConfig } from '@syncvault/core';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeBase32(input: string): Uint8Array<ArrayBuffer> {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (clean.length === 0) {
    throw new Error('Invalid Base32 TOTP secret');
  }
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]!);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const buf = new ArrayBuffer(bytes.length);
  const out = new Uint8Array(buf);
  out.set(bytes);
  return out;
}

export async function generateTotpCode(
  config: TotpConfig,
  timestampMs: number = Date.now(),
): Promise<{ code: string; secondsRemaining: number; period: number }> {
  const period = config.period || 30;
  const digits = config.digits || 6;
  const epochSeconds = Math.floor(timestampMs / 1000);
  const counter = Math.floor(epochSeconds / period);
  const secondsRemaining = period - (epochSeconds % period);

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  const high = Math.floor(counter / 0x1_0000_0000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const secretBytes = decodeBase32(config.secret);
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: config.algorithm || 'SHA-1' },
    false,
    ['sign'],
  );

  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, counterBuf));
  const offset = sig[sig.length - 1]! & 0x0f;
  const binary =
    ((sig[offset]! & 0x7f) << 24) |
    ((sig[offset + 1]! & 0xff) << 16) |
    ((sig[offset + 2]! & 0xff) << 8) |
    (sig[offset + 3]! & 0xff);
  const mod = 10 ** digits;
  const code = String(binary % mod).padStart(digits, '0');

  return { code, secondsRemaining, period };
}

export function parseOtpAuthUri(uri: string): TotpConfig | null {
  try {
    const parsed = new URL(uri.trim());
    if (parsed.protocol !== 'otpauth:' || parsed.hostname.toLowerCase() !== 'totp') {
      return null;
    }
    const secret = parsed.searchParams.get('secret');
    if (!secret) return null;

    const algRaw = (parsed.searchParams.get('algorithm') ?? 'SHA1').toUpperCase();
    const algorithm: TotpConfig['algorithm'] =
      algRaw === 'SHA256' || algRaw === 'SHA-256'
        ? 'SHA-256'
        : algRaw === 'SHA512' || algRaw === 'SHA-512'
          ? 'SHA-512'
          : 'SHA-1';

    const digitsRaw = Number(parsed.searchParams.get('digits') ?? '6');
    const digits: 6 | 8 = digitsRaw === 8 ? 8 : 6;
    const periodRaw = Number(parsed.searchParams.get('period') ?? '30');
    const period = Number.isFinite(periodRaw) && periodRaw >= 15 && periodRaw <= 120 ? periodRaw : 30;
    const label = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    const [labelIssuer, account] = label.includes(':') ? label.split(':', 2) : [undefined, label];

    return {
      secret: secret.toUpperCase().replace(/\s+/g, ''),
      algorithm,
      digits,
      period,
      issuer: parsed.searchParams.get('issuer') ?? labelIssuer,
      account: account?.trim(),
    };
  } catch {
    return null;
  }
}
