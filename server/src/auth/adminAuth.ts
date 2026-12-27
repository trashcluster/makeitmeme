import crypto from 'node:crypto';
import type { Request, RequestHandler } from 'express';

export const ADMIN_COOKIE_NAME = 'makeitmeme_admin';
export const ADMIN_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const COOKIE_VERSION = 'v1';

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Safely compares password input against expected password using timing-safe
 * comparison over SHA-256 digests so unequal lengths cannot leak timing info.
 */
export function verifyAdminPassword(input: string, expected: string): boolean {
  if (typeof input !== 'string' || typeof expected !== 'string' || expected.length === 0) {
    return false;
  }
  const inputDigest = sha256Digest(input);
  const expectedDigest = sha256Digest(expected);
  return crypto.timingSafeEqual(inputDigest, expectedDigest);
}

/**
 * Creates an HMAC-SHA256 signed session cookie value with 7-day expiry.
 */
export function createAdminCookieValue(secret: string, nowMs: number = Date.now()): string {
  if (!secret || typeof secret !== 'string') {
    throw new Error('Admin session secret is required');
  }
  const expiresAt = nowMs + ADMIN_COOKIE_MAX_AGE_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = `${COOKIE_VERSION}.${expiresAt}.${nonce}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
  return `${payload}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 signed admin cookie value and its expiry timestamp.
 */
export function verifyAdminCookieValue(
  cookieVal: string | undefined,
  secret: string,
  nowMs: number = Date.now()
): boolean {
  if (!cookieVal || typeof cookieVal !== 'string' || !secret || typeof secret !== 'string') {
    return false;
  }

  const parts = cookieVal.split('.');
  if (parts.length !== 4) {
    return false;
  }

  const [version, expiresRaw, nonce, signature] = parts;
  if (version !== COOKIE_VERSION || !/^\d+$/.test(expiresRaw) || !/^[0-9a-f]{32}$/i.test(nonce)) {
    return false;
  }
  if (!/^[0-9a-f]{64}$/i.test(signature)) {
    return false;
  }

  const payload = `${version}.${expiresRaw}.${nonce}`;
  const expectedSigHex = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSigHex, 'hex');
  const providedBuf = Buffer.from(signature, 'hex');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return false;
  }

  const expiresAt = Number.parseInt(expiresRaw, 10);
  if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) {
    return false;
  }

  return true;
}

export function readAdminCookieFromRequest(req: Request): string | undefined {
  const cookies = (req as Request & { cookies?: Record<string, string | undefined> }).cookies;
  if (cookies && typeof cookies[ADMIN_COOKIE_NAME] === 'string') {
    return cookies[ADMIN_COOKIE_NAME];
  }

  const header = req.headers.cookie;
  if (!header) {
    return undefined;
  }

  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === ADMIN_COOKIE_NAME) {
      const value = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }

  return undefined;
}

export function requireAdmin(secret: string): RequestHandler {
  return (req, res, next) => {
    const cookieVal = readAdminCookieFromRequest(req);
    if (!verifyAdminCookieValue(cookieVal, secret)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };
}
