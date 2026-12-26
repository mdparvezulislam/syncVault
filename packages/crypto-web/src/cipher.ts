import type { EncryptedEnvelope } from '@syncvault/core';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  bytesToUtf8,
  randomBytes,
  utf8ToBytes,
} from './encoding';

export interface EnvelopeAad {
  v: 1;
  purpose: string;
  recordId: string;
  version: number;
}

export async function encryptBytes(
  key: CryptoKey,
  plaintext: Uint8Array<ArrayBuffer>,
  kid: string,
  aad: EnvelopeAad,
): Promise<EncryptedEnvelope> {
  const iv = randomBytes(12); // Fresh 96-bit nonce per encryption
  const aadBytes = utf8ToBytes(JSON.stringify(aad));
  const ctBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aadBytes, tagLength: 128 },
    key,
    plaintext,
  );
  return {
    v: 1,
    alg: 'AES-256-GCM',
    kid,
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(ctBuffer)),
    aad: bytesToBase64Url(aadBytes),
  };
}

export async function decryptBytes(
  key: CryptoKey,
  envelope: EncryptedEnvelope,
  expectedAad?: EnvelopeAad,
): Promise<Uint8Array<ArrayBuffer>> {
  if (envelope.v !== 1 || envelope.alg !== 'AES-256-GCM') {
    throw new Error('Unsupported encrypted envelope format');
  }
  const iv = base64UrlToBytes(envelope.iv);
  const ct = base64UrlToBytes(envelope.ct);
  const aadBytes = base64UrlToBytes(envelope.aad);

  if (expectedAad) {
    const expectedEncoded = bytesToBase64Url(utf8ToBytes(JSON.stringify(expectedAad)));
    if (envelope.aad !== expectedEncoded) {
      throw new Error('Envelope associated data mismatch — possible tampering or rollback');
    }
  }

  const ptBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aadBytes, tagLength: 128 },
    key,
    ct,
  );
  return new Uint8Array(ptBuffer);
}

export async function encryptJson<T>(
  key: CryptoKey,
  data: T,
  kid: string,
  aad: EnvelopeAad,
): Promise<EncryptedEnvelope> {
  return encryptBytes(key, utf8ToBytes(JSON.stringify(data)), kid, aad);
}

export async function decryptJson<T>(
  key: CryptoKey,
  envelope: EncryptedEnvelope,
  expectedAad?: EnvelopeAad,
): Promise<T> {
  const bytes = await decryptBytes(key, envelope, expectedAad);
  return JSON.parse(bytesToUtf8(bytes)) as T;
}
