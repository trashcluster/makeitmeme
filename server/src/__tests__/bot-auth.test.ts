import { describe, expect, it } from 'vitest';
import {
  buildTelegramInitDataForTest,
  verifyTelegramInitData,
} from '../auth/telegramAuth.js';
import {
  chunkMediaForTelegram,
  formatScoreboardHtml,
} from '../bot/telegramBot.js';
import {
  createAdminCookieValue,
  verifyAdminCookieValue,
  verifyAdminPassword,
} from '../auth/adminAuth.js';

describe('Telegram Auth, Admin Auth & Album Chunking', () => {
  it('validates authentic Telegram initData and rejects tampered/expired payloads', () => {
    const token = '123456:TEST_BOT_TOKEN_SECRET';
    const nowSec = Math.floor(Date.now() / 1000);
    const valid = buildTelegramInitDataForTest(
      { id: 42, username: 'axel', first_name: 'Axel' },
      token,
      nowSec,
    );
    const parsed = verifyTelegramInitData(valid, token);
    expect(parsed).not.toBeNull();
    expect(parsed?.telegramId).toBe('42');
    expect(parsed?.firstName).toBe('Axel');

    expect(verifyTelegramInitData(valid.replace('Axel', 'Mallory'), token)).toBeNull();
    expect(verifyTelegramInitData(valid, '999999:WRONG_TOKEN')).toBeNull();

    const expired = buildTelegramInitDataForTest(
      { id: 42, first_name: 'Axel' },
      token,
      nowSec - 100000,
    );
    expect(verifyTelegramInitData(expired, token, 86400)).toBeNull();
  });

  it('verifies admin passwords and signed cookies safely', () => {
    expect(verifyAdminPassword('secret-123', 'secret-123')).toBe(true);
    expect(verifyAdminPassword('secret-124', 'secret-123')).toBe(false);
    expect(verifyAdminPassword('short', 'secret-123')).toBe(false);
    expect(verifyAdminPassword('secret-123', '')).toBe(false);

    const cookie = createAdminCookieValue('signing-key');
    expect(verifyAdminCookieValue(cookie, 'signing-key')).toBe(true);
    expect(verifyAdminCookieValue(cookie, 'other-key')).toBe(false);
    expect(verifyAdminCookieValue(cookie + 'x', 'signing-key')).toBe(false);
  });

  it('chunks media arrays safely for Telegram sendMediaGroup (max 10, isolating remainder 1)', () => {
    expect(chunkMediaForTelegram([], 10)).toEqual([]);
    expect(chunkMediaForTelegram([1], 10)).toEqual([[1]]);
    expect(chunkMediaForTelegram([1, 2, 3, 4, 5], 10)).toEqual([[1, 2, 3, 4, 5]]);
    const eleven = Array.from({ length: 11 }, (_, i) => i + 1);
    const chunks = chunkMediaForTelegram(eleven, 10);
    expect(chunks.map((c) => c.length)).toEqual([10, 1]);
  });

  it('formats escaped HTML scoreboard cleanly', () => {
    const html = formatScoreboardHtml(
      {
        id: 'sess1',
        code: null,
        mode: 'normal',
        createdAt: Date.now(),
        finishedAt: Date.now(),
      },
      [
        {
          telegramId: '1',
          username: 'alice',
          firstName: '<Alice & Bob>',
          score: 350,
          memeBuddyReceived: 1,
          reactionsReceived: 2,
        },
      ],
      [],
    );
    expect(html).toContain('&lt;Alice &amp; Bob&gt;');
    expect(html).toContain('350 pts');
    expect(html).toContain('🥇');
  });
});
