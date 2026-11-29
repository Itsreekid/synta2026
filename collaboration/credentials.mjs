import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const lifetimeMs = 45_000;
const signature = (key, body) => createHmac('sha256', key).update(body).digest();

export function issueCredential(key, room, student, audience = 'synta-ensemble-dev') {
  const body = Buffer.from(JSON.stringify({
    aud: audience, room, sub: student, exp: Date.now() + lifetimeMs, nonce: randomUUID(),
  })).toString('base64url');
  return body + '.' + signature(key, body).toString('base64url');
}

export function readCredential(key, value, room, now = Date.now(), audience = 'synta-ensemble-dev') {
  if (typeof value !== 'string' || value.length > 512 || !/^[\w-]+\.[\w-]+$/.test(value)) throw new Error('denied');
  const [body, encoded] = value.split('.');
  const expected = signature(key, body);
  const received = Buffer.from(encoded, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(expected, received)) throw new Error('denied');
  const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (claims.aud !== audience || claims.room !== room || typeof claims.sub !== 'string' ||
      typeof claims.nonce !== 'string' || !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
      claims.exp > now + lifetimeMs) throw new Error('denied');
  return claims;
}
