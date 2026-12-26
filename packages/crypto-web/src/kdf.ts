import type { KdfParams } from '@syncvault/core';
import { base64UrlToBytes, bytesToBase64Url, randomBytes, utf8ToBytes } from './encoding';

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;

export function createDefaultKdfParams(iterations: number = DEFAULT_PBKDF2_ITERATIONS): KdfParams {
  return {
    alg: 'PBKDF2-SHA256',
    salt: bytesToBase64Url(randomBytes(32)),
    iterations,
  };
}

/**
 * Derives a 256-bit master seed from the master password and KDF parameters.
 * Uses Web Crypto PBKDF2-SHA256. The envelope preserves algorithm metadata so
 * Argon2id WASM can be introduced later without breaking existing vaults.
 */
export async function deriveMasterSeed(
  masterPassword: string,
  params: KdfParams,
): Promise<Uint8Array<ArrayBuffer>> {
  if (params.alg !== 'PBKDF2-SHA256') {
    throw new Error(`KDF algorithm ${params.alg} is not enabled in this Web Crypto build`);
  }
  const salt = base64UrlToBytes(params.salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    utf8ToBytes(masterPassword),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations: params.iterations,
    },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

/**
 * Domain-separated HKDF-SHA256 subkey derivation for AES-256-GCM keys.
 */
export async function deriveSubKey(
  rootSecret: Uint8Array<ArrayBuffer>,
  infoLabel: string,
  salt?: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey('raw', rootSecret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt ?? new Uint8Array(32),
      info: utf8ToBytes(infoLabel),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function deriveRawHkdfBytes(
  rootSecret: Uint8Array<ArrayBuffer>,
  infoLabel: string,
  salt: Uint8Array<ArrayBuffer>,
  byteLength: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const baseKey = await crypto.subtle.importKey('raw', rootSecret, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: utf8ToBytes(infoLabel),
    },
    baseKey,
    byteLength * 8,
  );
  return new Uint8Array(bits);
}
