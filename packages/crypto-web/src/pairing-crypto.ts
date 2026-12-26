import { base64UrlToBytes, bytesToBase64Url } from './encoding';
import { deriveRawHkdfBytes, deriveSubKey } from './kdf';

export interface EphemeralPairingKeyPair {
  publicKeyB64: string;
  privateKey: CryptoKey;
}

export async function generateEphemeralPairingKeyPair(): Promise<EphemeralPairingKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  return {
    publicKeyB64: bytesToBase64Url(new Uint8Array(spki)),
    privateKey: pair.privateKey,
  };
}

export async function derivePairingMaterials(
  localPrivateKey: CryptoKey,
  peerPublicKeyB64: string,
  nonceB64: string,
): Promise<{ pairKey: CryptoKey; sasCode: string }> {
  const peerSpki = base64UrlToBytes(peerPublicKeyB64);
  const peerPublicKey = await crypto.subtle.importKey(
    'spki',
    peerSpki,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    localPrivateKey,
    256,
  );
  const sharedBytes = new Uint8Array(sharedBits);
  const salt = base64UrlToBytes(nonceB64);

  const pairKey = await deriveSubKey(sharedBytes, 'syncvault/v1/pair-wrap', salt);
  const sasBytes = await deriveRawHkdfBytes(sharedBytes, 'syncvault/v1/pair-sas', salt, 4);
  const view = new DataView(sasBytes.buffer, sasBytes.byteOffset, sasBytes.byteLength);
  const num = view.getUint32(0, false) % 1_000_000;
  const sasCode = String(num).padStart(6, '0');

  return { pairKey, sasCode };
}
