'use strict';

const {
  createCipheriv, createDecipheriv, createPublicKey, hkdfSync, randomBytes, verify,
} = require('node:crypto');

// Portable HXM v1: every installation must be able to read it offline.
// This public format constant is NOT a secret or a source of authenticity.
// A separate Windows-held private key signs each completed envelope.
const FORMAT_KEY = Buffer.from('d8d0604aae3317fb29935ed0070560996e034f542f803b9d6b093965113fee19', 'hex');
const MAGIC = Buffer.from([0x48, 0x58, 0x4d, 1]);
const HEADER = 4 + 16 + 12; // magic/version, HKDF salt, GCM nonce
const TAG = 16;
const PUBLIC = 64; // P-256 affine coordinates (x || y)
const SIGNATURE = 64; // IEEE P1363 (r || s)
const MAX_SIGNED = 32768;
const invalid = '파일이 손상되었거나 변경되었습니다.';

function fileKey(header) {
  return Buffer.from(hkdfSync('sha256', FORMAT_KEY, header.subarray(4, 20), MAGIC, 32));
}

// The embedded verification key checks the original signed bytes. It does
// not assert who created a new file. Recheck every value against the game.
function verifyEnvelope(payload, point, signature) {
  if (point.length !== PUBLIC || signature.length !== SIGNATURE) throw Error(invalid);
  const key = createPublicKey({ format: 'jwk', key: {
    kty: 'EC', crv: 'P-256', x: point.subarray(0, 32).toString('base64url'),
    y: point.subarray(32).toString('base64url'),
  } });
  if (!verify('sha256', payload, { key, dsaEncoding: 'ieee-p1363' }, signature)) throw Error(invalid);
}

function createModeCodec(request) {
  async function encode(data) {
    const header = Buffer.concat([MAGIC, randomBytes(16), randomBytes(12)]);
    const key = fileKey(header);
    const clear = Buffer.from(JSON.stringify(data));
    let payload;
    try {
      if (clear.length + HEADER + TAG > MAX_SIGNED) throw Error('모드 파일이 너무 큽니다.');
      const cipher = createCipheriv('aes-256-gcm', key, header.subarray(20), { authTagLength: TAG });
      cipher.setAAD(header);
      payload = Buffer.concat([header, cipher.update(clear), cipher.final(), cipher.getAuthTag()]);
    } finally {
      key.fill(0);
      clear.fill(0);
    }
    const signed = await request('modeSign', { payload: payload.toString('base64') });
    const point = Buffer.from(signed.publicKey, 'base64');
    const signature = Buffer.from(signed.signature, 'base64');
    verifyEnvelope(payload, point, signature);
    return Buffer.concat([payload, point, signature]);
  }

  async function decode(bytes) {
    if (!Buffer.isBuffer(bytes) || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) throw Error(invalid);
    const end = bytes.length - PUBLIC - SIGNATURE;
    if (end <= HEADER + TAG || end > MAX_SIGNED) throw Error(invalid);
    const payload = bytes.subarray(0, end);
    let clear, key;
    try {
      verifyEnvelope(payload, bytes.subarray(end, end + PUBLIC), bytes.subarray(-SIGNATURE));
      const header = payload.subarray(0, HEADER);
      key = fileKey(header);
      const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(20), { authTagLength: TAG });
      cipher.setAAD(header);
      cipher.setAuthTag(payload.subarray(-TAG));
      clear = cipher.update(payload.subarray(HEADER, -TAG));
      cipher.final();
      const value = JSON.parse(clear.toString('utf8'));
      if (!clear.equals(Buffer.from(JSON.stringify(value)))) throw Error(invalid);
      return value;
    } catch {
      throw Error(invalid);
    } finally {
      clear?.fill(0);
      key?.fill(0);
    }
  }
  return { encode, decode };
}

module.exports = { createModeCodec };
