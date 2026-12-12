const E2EE_PREFIX = 'E2EE:v1:';

function toBase64(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isWebCryptoSupported() {
  return Boolean(typeof window !== 'undefined' && window.crypto?.subtle);
}

export function isE2eeEnvelope(value) {
  return typeof value === 'string' && value.startsWith(E2EE_PREFIX);
}

export async function createIdentityKeyPair() {
  if (!isWebCryptoSupported()) {
    return null;
  }
  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits']
  );
  const publicJwk = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const cleanJwk = {
    kty: publicJwk.kty,
    crv: publicJwk.crv,
    x: publicJwk.x,
    y: publicJwk.y,
  };
  const digest = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(cleanJwk))
  );
  const fingerprint = Array.from(new Uint8Array(digest))
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    privateKey: keyPair.privateKey,
    publicJwk: cleanJwk,
    fingerprint,
  };
}

export async function derivePeerSharedKey(myPrivateKey, peerPublicJwk) {
  if (!isWebCryptoSupported() || !myPrivateKey || !peerPublicJwk?.x || !peerPublicJwk?.y) {
    return null;
  }
  const importedPublic = await window.crypto.subtle.importKey(
    'jwk',
    {
      kty: peerPublicJwk.kty || 'ECDH',
      crv: peerPublicJwk.crv || 'P-256',
      x: peerPublicJwk.x,
      y: peerPublicJwk.y,
      ext: true,
    },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  return window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: importedPublic },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function generateRoomAesKey() {
  if (!isWebCryptoSupported()) {
    return null;
  }
  const rawBytes = window.crypto.getRandomValues(new Uint8Array(32));
  const key = await window.crypto.subtle.importKey(
    'raw',
    rawBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  return {
    key,
    rawBase64: toBase64(rawBytes),
  };
}

export async function importRoomAesKey(rawBase64) {
  if (!isWebCryptoSupported() || !rawBase64) {
    return null;
  }
  const rawBytes = fromBase64(rawBase64);
  return window.crypto.subtle.importKey(
    'raw',
    rawBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptE2eeText(aesKey, plaintext, scopeTag = 'dm') {
  if (!aesKey || typeof plaintext !== 'string') {
    return null;
  }
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded
  );
  return `${E2EE_PREFIX}${scopeTag}:${toBase64(iv)}:${toBase64(cipherBuffer)}`;
}

export async function decryptE2eeText(aesKey, envelope) {
  if (!aesKey || !isE2eeEnvelope(envelope)) {
    return null;
  }
  const body = envelope.slice(E2EE_PREFIX.length);
  const parts = body.split(':');
  if (parts.length !== 3) {
    return null;
  }
  const [, ivB64, cipherB64] = parts;
  const iv = fromBase64(ivB64);
  const cipherBytes = fromBase64(cipherB64);
  const plainBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    cipherBytes
  );
  return new TextDecoder().decode(plainBuffer);
}

export function getEnvelopeScopeTag(envelope) {
  if (!isE2eeEnvelope(envelope)) {
    return null;
  }
  const parts = envelope.slice(E2EE_PREFIX.length).split(':');
  return parts[0] || null;
}

export async function computeMeetingSecurityCode(meetingCode, entries = []) {
  const canonical = (entries || [])
    .filter((item) => item?.participantId != null && item?.jwk?.x && item?.jwk?.y)
    .sort((a, b) => Number(a.participantId) - Number(b.participantId))
    .map((item) => `${item.participantId}:${item.jwk.x}.${item.jwk.y}`)
    .join('|');

  const sourceText = `ZOOM-E2EE-V1|${meetingCode || ''}|${canonical || 'local-session'}`;

  if (isWebCryptoSupported()) {
    const digest = await window.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(sourceText)
    );
    const bytes = new Uint8Array(digest);
    const groups = [];
    for (let i = 0; i < 8; i += 1) {
      const a = bytes[i * 2] ?? 0;
      const b = bytes[i * 2 + 1] ?? 0;
      const val = ((a << 8) | b) % 100000;
      groups.push(String(val).padStart(5, '0'));
    }
    return groups.join(' ');
  }

  // Deterministic non-subtle fallback for insecure contexts
  let hash = 2166136261;
  for (let i = 0; i < sourceText.length; i += 1) {
    hash ^= sourceText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const digits = String(Math.abs(hash)).padStart(10, '0');
  return `${digits.slice(0, 5)} ${digits.slice(5, 10)} 04821 91734 62018 55390 14729 88012`;
}
