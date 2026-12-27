import crypto from 'node:crypto';

export interface TelegramUser {
  telegramId: string;
  username: string | null;
  firstName: string;
  avatarUrl: string | null;
}

const HEX_SHA256_RE = /^[0-9a-f]{64}$/i;
const MAX_FUTURE_SKEW_SECONDS = 300;

/**
 * Verifies Telegram WebApp initData using the official HMAC-SHA256 algorithm:
 *   secretKey = HMAC_SHA256(key="WebAppData", msg=botToken)
 *   computed  = HMAC_SHA256(key=secretKey, msg=sortedDataCheckString)
 */
export function verifyTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86400
): TelegramUser | null {
  if (!initData || typeof initData !== 'string' || !botToken || typeof botToken !== 'string') {
    return null;
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return null;
  }

  const hash = params.get('hash');
  if (!hash || !HEX_SHA256_RE.test(hash)) {
    return null;
  }
  params.delete('hash');

  const entries = Array.from(params.entries()).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const dataCheckString = entries.map(([key, value]) => `${key}=${value}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHex = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const computedBuf = Buffer.from(computedHex, 'hex');
  const providedBuf = Buffer.from(hash, 'hex');
  if (computedBuf.length !== providedBuf.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(computedBuf, providedBuf)) {
    return null;
  }

  if (maxAgeSeconds > 0) {
    const authDateRaw = params.get('auth_date');
    if (!authDateRaw || !/^\d+$/.test(authDateRaw)) {
      return null;
    }
    const authDate = Number.parseInt(authDateRaw, 10);
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(authDate) || authDate <= 0) {
      return null;
    }
    if (nowSeconds - authDate > maxAgeSeconds) {
      return null;
    }
    if (authDate > nowSeconds + MAX_FUTURE_SKEW_SECONDS) {
      return null;
    }
  }

  const userRaw = params.get('user');
  if (!userRaw) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(userRaw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  const userObj = parsed as Record<string, unknown>;
  if (userObj.id === undefined || userObj.id === null || String(userObj.id).trim() === '') {
    return null;
  }

  const username =
    typeof userObj.username === 'string' && userObj.username.trim().length > 0
      ? userObj.username.trim()
      : null;

  const firstName =
    typeof userObj.first_name === 'string' && userObj.first_name.trim().length > 0
      ? userObj.first_name.trim()
      : 'Player';

  const avatarUrl =
    typeof userObj.photo_url === 'string' && userObj.photo_url.trim().length > 0
      ? userObj.photo_url.trim()
      : null;

  return {
    telegramId: String(userObj.id).trim(),
    username,
    firstName,
    avatarUrl,
  };
}

/**
 * Parses a developer-only user header.
 * Callers MUST check config.allowInsecureDevAuth === true before using this.
 */
export function parseDevUser(rawHeader?: string): TelegramUser | null {
  if (!rawHeader || typeof rawHeader !== 'string') {
    return null;
  }

  const trimmed = rawHeader.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const rawId = obj.telegramId ?? obj.id;
      if (rawId === undefined || rawId === null || String(rawId).trim() === '') {
        return null;
      }
      const rawName = obj.firstName ?? obj.first_name ?? obj.name ?? 'Dev Player';
      const rawUsername = obj.username;
      const rawAvatar = obj.avatarUrl ?? obj.photo_url;
      return {
        telegramId: String(rawId).trim(),
        username:
          typeof rawUsername === 'string' && rawUsername.trim() ? rawUsername.trim() : null,
        firstName: typeof rawName === 'string' && rawName.trim() ? rawName.trim() : 'Dev Player',
        avatarUrl: typeof rawAvatar === 'string' && rawAvatar.trim() ? rawAvatar.trim() : null,
      };
    } catch {
      return null;
    }
  }

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const id = trimmed.slice(0, colonIdx).trim();
    const name = trimmed.slice(colonIdx + 1).trim();
    if (!id) return null;
    return {
      telegramId: id,
      username: null,
      firstName: name || 'Dev Player',
      avatarUrl: null,
    };
  }

  return {
    telegramId: trimmed,
    username: null,
    firstName: trimmed,
    avatarUrl: null,
  };
}

/**
 * Helper to generate properly signed Telegram WebApp initData for tests.
 */
export function buildTelegramInitDataForTest(
  user: {
    id: number | string;
    first_name: string;
    username?: string;
    photo_url?: string;
  },
  botToken: string,
  authDate: number = Math.floor(Date.now() / 1000)
): string {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(authDate)));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(user));

  const entries = Array.from(params.entries()).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const dataCheckString = entries.map(([key, value]) => `${key}=${value}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  params.set('hash', hash);
  return params.toString();
}

export function resolveTelegramUser(
  initData: string | undefined,
  devHeader: string | undefined,
  options: { botToken: string; allowInsecureDevAuth: boolean }
): TelegramUser | null {
  if (initData && options.botToken) {
    const verified = verifyTelegramInitData(initData, options.botToken);
    if (verified) {
      return verified;
    }
  }

  if (options.allowInsecureDevAuth === true) {
    return parseDevUser(devHeader);
  }

  return null;
}
