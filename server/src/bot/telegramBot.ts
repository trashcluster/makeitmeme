import { existsSync } from 'node:fs';
import { Bot, InlineKeyboard, InputFile } from 'grammy';
import type { AppDatabase } from '../db/database.js';
import type { SessionManager } from '../game/SessionManager.js';
import type {
  AlbumDeliveryStatus,
  BotStatus,
  GameMode,
  SessionMemeRecord,
} from '../types.js';

export interface HistorySessionItem {
  id: string;
  code: string;
  mode: GameMode;
  status: string;
  createdAt: number;
  finishedAt?: number | null;
  score: number;
  memeCount?: number;
}

export interface ScoreboardPlayer {
  telegramId: string;
  firstName: string;
  score: number;
  memeBuddyReceived: number;
  reactionsReceived: number;
  joinedAt: number;
}

export interface ScoreboardSessionMeta {
  id?: string;
  code: string | null;
  mode: GameMode;
  finishedAt?: number | null;
  createdAt?: number;
}

const MODE_LABELS: Record<GameMode, string> = {
  normal: 'Normal',
  same_meme: 'Same Meme',
  topics: 'Topics',
  relaxed: 'Relaxed',
};

const HISTORY_PAGE_SIZE = 5;
const TELEGRAM_PLAYER_DELAY_MS = 150;
const TELEGRAM_MAX_MEDIA_GROUP = 10;
const TELEGRAM_MAX_CAPTION_LENGTH = 900;

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Pure helper that splits an array into chunks of at most `maxGroupSize` items
 * (default 10, matching Telegram sendMediaGroup's limit).
 */
export function chunkMediaForTelegram<T>(items: T[], maxGroupSize = TELEGRAM_MAX_MEDIA_GROUP): T[][] {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  const size = Math.max(1, Math.min(TELEGRAM_MAX_MEDIA_GROUP, Math.floor(maxGroupSize)));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function truncateCaption(text: string, maxLen = TELEGRAM_MAX_CAPTION_LENGTH): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function formatShortDate(timestamp: number): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return 'Unknown date';
  return d.toISOString().slice(0, 10);
}

function formatMemeCaption(meme: SessionMemeRecord, mode: GameMode): string {
  const lines: string[] = [];
  lines.push(`R${meme.roundNumber} · ${meme.authorName} · ${meme.templateName}`);
  if (meme.topicText) {
    lines.push(`Topic: ${meme.topicText}`);
  }
  if (mode === 'relaxed') {
    const totalReactions = Object.values(meme.reactions || {}).reduce((acc, v) => acc + v, 0);
    lines.push(`Reactions: ${totalReactions}${meme.buddyCount > 0 ? ` · ⭐ ${meme.buddyCount}` : ''}`);
  } else {
    lines.push(
      `Score: ${meme.score} pts (👍 ${meme.upvoteCount} · 😐 ${meme.mehCount} · 👎 ${meme.downvoteCount}${
        meme.buddyCount > 0 ? ` · ⭐ ${meme.buddyCount}` : ''
      })`
    );
  }
  return truncateCaption(lines.join('\n'));
}

export function formatScoreboardHtml(
  session: ScoreboardSessionMeta,
  players: ScoreboardPlayer[],
  memes: SessionMemeRecord[]
): string {
  const modeLabel = MODE_LABELS[session.mode] || session.mode;
  const dateLabel = formatShortDate(session.finishedAt || session.createdAt || Date.now());
  const codeBadge = session.code ? ` · <code>${escapeHtml(session.code)}</code>` : '';
  const header = [
    `🏆 <b>MakeItMeme Results</b>${codeBadge}`,
    `Mode: <b>${escapeHtml(modeLabel)}</b> · ${escapeHtml(dateLabel)} · ${memes.length} meme${
      memes.length === 1 ? '' : 's'
    }`,
    '',
  ];

  const sorted = [...players].sort((a, b) => {
    if (session.mode === 'relaxed') {
      if (b.reactionsReceived !== a.reactionsReceived) return b.reactionsReceived - a.reactionsReceived;
      if (b.memeBuddyReceived !== a.memeBuddyReceived) return b.memeBuddyReceived - a.memeBuddyReceived;
    } else {
      if (b.score !== a.score) return b.score - a.score;
      if (b.memeBuddyReceived !== a.memeBuddyReceived) return b.memeBuddyReceived - a.memeBuddyReceived;
    }
    return a.joinedAt - b.joinedAt;
  });

  if (sorted.length === 0) {
    header.push('<i>No players recorded.</i>');
    return header.join('\n');
  }

  const medals = ['🥇', '🥈', '🥉'];
  for (let i = 0; i < sorted.length; i += 1) {
    const p = sorted[i];
    const badge = i < 3 ? medals[i] : `${i + 1}.`;
    const name = escapeHtml(p.firstName);
    const buddySuffix = p.memeBuddyReceived > 0 ? ` · ⭐ ${p.memeBuddyReceived}` : '';
    if (session.mode === 'relaxed') {
      const rx = p.reactionsReceived || 0;
      header.push(`${badge} <b>${name}</b> — ${rx} reaction${rx === 1 ? '' : 's'}${buddySuffix}`);
    } else {
      header.push(`${badge} <b>${name}</b> — ${p.score} pts${buddySuffix}`);
    }
  }

  const topMeme = [...memes].sort((a, b) => b.score - a.score || b.buddyCount - a.buddyCount)[0];
  if (topMeme) {
    header.push('');
    header.push(
      `🔥 Top Meme: <b>${escapeHtml(topMeme.templateName)}</b> by ${escapeHtml(topMeme.authorName)}`
    );
  }

  return header.join('\n');
}

function classifyTelegramError(err: unknown): { status: AlbumDeliveryStatus; message: string } {
  const errObj = err as { error_code?: number; description?: string; message?: string } | null;
  const message =
    errObj?.description || errObj?.message || (typeof err === 'string' ? err : 'Unknown Telegram error');
  const lower = message.toLowerCase();
  if (
    errObj?.error_code === 403 ||
    lower.includes('blocked') ||
    lower.includes('chat not found') ||
    lower.includes("can't initiate") ||
    lower.includes('deactivated')
  ) {
    return { status: 'blocked', message };
  }
  return { status: 'failed', message };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

export interface TelegramBotServiceOptions {
  db: AppDatabase;
  sessionManager: SessionManager;
  botToken: string;
  publicUrl: string;
}

export class TelegramBotService {
  private readonly db: AppDatabase;
  private readonly sessionManager: SessionManager;
  private readonly botToken: string;
  private readonly publicUrl: string;
  private bot: Bot | null = null;
  private starting = false;
  private stopping = false;
  private status: BotStatus = {
    configured: false,
    connected: false,
    botUsername: null,
    botName: null,
    lastError: null,
  };

  constructor(options: TelegramBotServiceOptions) {
    this.db = options.db;
    this.sessionManager = options.sessionManager;
    this.botToken = (options.botToken || '').trim();
    this.publicUrl = normalizeBaseUrl(options.publicUrl || 'http://localhost:3000');
    this.status.configured = this.botToken.length > 0;
  }

  getStatus(): BotStatus {
    return { ...this.status };
  }

  private buildLaunchButton(label: string, code: string): InlineKeyboard {
    const webAppUrl = `${this.publicUrl}/?code=${encodeURIComponent(code)}`;
    const kb = new InlineKeyboard();
    if (this.publicUrl.startsWith('https://')) {
      kb.webApp(label, webAppUrl);
    } else {
      kb.url(label, webAppUrl);
    }
    return kb;
  }

  private buildPartyCreatedKeyboard(code: string): InlineKeyboard {
    const webAppUrl = `${this.publicUrl}/?code=${encodeURIComponent(code)}`;
    const shareTarget = this.status.botUsername
      ? `https://t.me/${this.status.botUsername}?start=join_${code}`
      : webAppUrl;
    const shareText = `Join my MakeItMeme party! Code: ${code}`;
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(
      shareTarget
    )}&text=${encodeURIComponent(shareText)}`;

    const kb = new InlineKeyboard();
    if (this.publicUrl.startsWith('https://')) {
      kb.webApp('🚀 Open Party Lobby', webAppUrl);
    } else {
      kb.url('🚀 Open Party Lobby', webAppUrl);
    }
    kb.row().url('📨 Share Invite Link', shareUrl);
    return kb;
  }

  private setupHandlers(bot: Bot): void {
    bot.catch((err) => {
      const msg = err.error instanceof Error ? err.error.message : String(err.error);
      console.error('[TelegramBot] Middleware error:', msg);
      this.status.lastError = msg;
    });

    bot.command('start', async (ctx) => {
      const payload = (ctx.match || '').trim();
      if (payload.startsWith('join_')) {
        const code = payload.slice('join_'.length).trim().toUpperCase();
        const active = code ? this.sessionManager.getActiveSessionByCode(code) : null;
        if (active) {
          await ctx.reply(
            `🎮 Party <code>${escapeHtml(code)}</code> is live!\n\nTap below to jump into the lobby.`,
            {
              parse_mode: 'HTML',
              reply_markup: this.buildLaunchButton(`🎮 Join Party ${code}`, code),
            }
          );
          return;
        }
        await ctx.reply(
          `😕 Party code <code>${escapeHtml(code || 'INVALID')}</code> expired or was deleted.\n\nEmpty rooms are automatically cleaned up after 5 minutes.`,
          {
            parse_mode: 'HTML',
            reply_markup: new InlineKeyboard()
              .text('🎉 Create New Party', 'create_party')
              .row()
              .text('🏆 Past Parties & Albums', 'history:0'),
          }
        );
        return;
      }

      const kb = new InlineKeyboard()
        .text('🎉 Create New Party', 'create_party')
        .row()
        .text('🏆 Past Parties & Albums', 'history:0');

      await ctx.reply(
        `<b>Welcome to MakeItMeme!</b> 🎭\n\nCreate a party to get a temporary 6-character join code, invite friends, caption memes, and vote in real time.\n\n<i>Tip: Empty party rooms auto-delete after 5 minutes.</i>`,
        {
          parse_mode: 'HTML',
          reply_markup: kb,
        }
      );
    });

    bot.command('newparty', async (ctx) => {
      await this.handleCreateParty(ctx);
    });

    bot.callbackQuery('create_party', async (ctx) => {
      await ctx.answerCallbackQuery({ text: 'Creating your party…' });
      await this.handleCreateParty(ctx);
    });

    bot.command('history', async (ctx) => {
      await this.handleHistory(ctx, 0, false);
    });

    bot.callbackQuery(/^history:(\d+)$/, async (ctx) => {
      const page = Number.parseInt(ctx.match[1], 10);
      await ctx.answerCallbackQuery();
      await this.handleHistory(ctx, Number.isFinite(page) && page >= 0 ? page : 0, true);
    });

    bot.callbackQuery(/^album:(.+)$/, async (ctx) => {
      const sessionId = ctx.match[1];
      const telegramId = ctx.from?.id ? String(ctx.from.id) : null;
      if (!telegramId) {
        await ctx.answerCallbackQuery({ text: 'Could not identify user.', show_alert: true });
        return;
      }
      await ctx.answerCallbackQuery({ text: 'Sending scoreboard & album…' });
      await this.sendSessionResultsToPlayer(sessionId, telegramId);
    });
  }

  private async handleCreateParty(ctx: {
    from?: { id: number; username?: string; first_name?: string };
    reply: (text: string, other?: Record<string, unknown>) => Promise<unknown>;
  }): Promise<void> {
    if (!ctx.from) {
      await ctx.reply('Unable to determine your Telegram profile.');
      return;
    }

    try {
      const created = this.sessionManager.createSession({
        telegramId: String(ctx.from.id),
        username: ctx.from.username || null,
        firstName: ctx.from.first_name || 'Host',
        avatarUrl: null,
      }) as { sessionId?: string; id?: string; code: string };

      const code = created.code;
      const text = [
        `🎉 <b>Your MakeItMeme Party Is Ready!</b>`,
        ``,
        `Join Code: <code>${escapeHtml(code)}</code>`,
        ``,
        `Share the invite link or open the lobby below. Once everyone joins, hit <b>Start Game</b> inside the app.`,
        `<i>Empty rooms auto-delete after 5 minutes.</i>`,
      ].join('\n');

      await ctx.reply(text, {
        parse_mode: 'HTML',
        reply_markup: this.buildPartyCreatedKeyboard(code),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create party';
      console.error('[TelegramBot] createSession error:', message);
      await ctx.reply(`❌ Could not create a party right now: ${escapeHtml(message)}`, {
        parse_mode: 'HTML',
      });
    }
  }

  private async handleHistory(
    ctx: {
      from?: { id: number };
      reply: (text: string, other?: Record<string, unknown>) => Promise<unknown>;
      editMessageText?: (text: string, other?: Record<string, unknown>) => Promise<unknown>;
    },
    page: number,
    preferEdit: boolean
  ): Promise<void> {
    const telegramId = ctx.from?.id ? String(ctx.from.id) : null;
    if (!telegramId) {
      await ctx.reply('Unable to determine your Telegram profile.');
      return;
    }

    // AppDatabase.listPlayerHistory is 1-indexed; bot callbacks use 0-indexed pages
    const historyResult = this.db.listPlayerHistory(telegramId, page + 1, HISTORY_PAGE_SIZE);
    const rawItems = historyResult.items || [];
    const total = historyResult.total;
    const hasMore = (page + 1) * HISTORY_PAGE_SIZE < total;

    const respond = async (text: string, keyboard?: InlineKeyboard) => {
      const opts: Record<string, unknown> = { parse_mode: 'HTML' };
      if (keyboard) opts.reply_markup = keyboard;
      if (preferEdit && ctx.editMessageText) {
        try {
          await ctx.editMessageText(text, opts);
          return;
        } catch {
          // Fallback to sending a fresh message if message cannot be edited
        }
      }
      await ctx.reply(text, opts);
    };

    if (rawItems.length === 0) {
      const kb = new InlineKeyboard().text('🎉 Create New Party', 'create_party');
      await respond(
        page === 0
          ? `🏆 <b>Past Parties & Albums</b>\n\nYou haven't finished any parties yet. Create one and make some memes!`
          : `🏆 <b>Past Parties & Albums</b>\n\nNo more parties on page ${page + 1}.`,
        kb
      );
      return;
    }

    const kb = new InlineKeyboard();
    for (const item of rawItems) {
      const sessionId = item.sessionId;
      if (!sessionId) continue;
      const mode = item.mode;
      const modeLabel = (MODE_LABELS[mode] || mode).toUpperCase();
      const score = item.score;
      const ts = item.finishedAt ?? item.createdAt;
      const label = `📅 ${formatShortDate(ts)} · ${modeLabel} · ${score} pts`;
      kb.text(label, `album:${sessionId}`).row();
    }

    const navButtons: Array<{ text: string; callback_data: string }> = [];
    if (page > 0) {
      navButtons.push({ text: '⬅️ Prev', callback_data: `history:${page - 1}` });
    }
    if (hasMore) {
      navButtons.push({ text: 'Next ➡️', callback_data: `history:${page + 1}` });
    }
    if (navButtons.length > 0) {
      for (const btn of navButtons) {
        kb.text(btn.text, btn.callback_data);
      }
      kb.row();
    }
    kb.text('🎉 Create New Party', 'create_party');

    const totalPages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
    await respond(
      `🏆 <b>Past Parties & Albums</b> (Page ${page + 1}/${totalPages})\n\nTap any party below to re-send its scoreboard and photo album.`,
      kb
    );
  }

  async start(): Promise<void> {
    if (this.starting || this.stopping) return;

    if (!this.botToken) {
      this.status = {
        configured: false,
        connected: false,
        botUsername: null,
        botName: null,
        lastError: null,
      };
      console.log(
        '[TelegramBot] TELEGRAM_BOT_TOKEN is not configured — running without Telegram bot.'
      );
      return;
    }

    this.starting = true;
    try {
      const bot = new Bot(this.botToken);
      this.bot = bot;
      this.setupHandlers(bot);

      const me = await bot.api.getMe();
      this.status = {
        configured: true,
        connected: true,
        botUsername: me.username || null,
        botName: me.first_name || null,
        lastError: null,
      };

      await bot.api
        .setMyCommands([
          { command: 'start', description: 'Open MakeItMeme menu' },
          { command: 'newparty', description: 'Create a new meme party' },
          { command: 'history', description: 'View past parties & albums' },
        ])
        .catch((err) => {
          console.warn('[TelegramBot] Failed to set bot commands:', err);
        });

      console.log(`[TelegramBot] Connected as @${me.username} (${me.first_name})`);

      // Start long polling in the background without blocking HTTP server startup
      void bot
        .start({
          drop_pending_updates: true,
          onStart: (botInfo) => {
            this.status.connected = true;
            this.status.botUsername = botInfo.username || this.status.botUsername;
            this.status.botName = botInfo.first_name || this.status.botName;
            this.status.lastError = null;
          },
        })
        .catch((err) => {
          if (this.stopping) return;
          const message = err instanceof Error ? err.message : String(err);
          console.error('[TelegramBot] Polling stopped with error:', message);
          this.status.connected = false;
          this.status.lastError = message;
        });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[TelegramBot] Failed to initialize bot:', message);
      this.status = {
        configured: true,
        connected: false,
        botUsername: null,
        botName: null,
        lastError: message,
      };
    } finally {
      this.starting = false;
    }
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.bot) {
      try {
        await this.bot.stop();
      } catch {
        // Ignore shutdown errors
      }
      this.bot = null;
    }
    this.status.connected = false;
  }

  private setAlbumStatus(
    sessionId: string,
    telegramId: string,
    status: AlbumDeliveryStatus,
    error: string | null = null
  ): void {
    this.db.updatePlayerAlbumStatus(sessionId, telegramId, status, error);
    this.sessionManager.updatePlayerAlbumStatus?.(sessionId, telegramId, status, error);
  }

  async sendSessionResultsToPlayer(
    sessionId: string,
    telegramId: string
  ): Promise<AlbumDeliveryStatus> {
    if (!this.bot || !this.status.connected) {
      this.setAlbumStatus(sessionId, telegramId, 'skipped', 'Bot not connected');
      return 'skipped';
    }

    const sessionRow = this.db.getSessionRow(sessionId) as
      | (ScoreboardSessionMeta & { config?: { mode?: GameMode } })
      | null
      | undefined;

    if (!sessionRow) {
      return 'failed';
    }

    const mode: GameMode = sessionRow.mode || sessionRow.config?.mode || 'normal';
    const players = this.db.getSessionPlayers(sessionId);
    const memes = this.db.getSessionMemes(sessionId);

    const scoreboardHtml = formatScoreboardHtml(
      {
        id: sessionId,
        code: sessionRow.code,
        mode,
        finishedAt: sessionRow.finishedAt,
        createdAt: sessionRow.createdAt,
      },
      players,
      memes
    );

    const chatId = telegramId;

    try {
      await this.bot.api.sendMessage(chatId, scoreboardHtml, { parse_mode: 'HTML' });

      const renderableMemes = memes.filter(
        (m) => typeof m.renderedPath === 'string' && m.renderedPath.length > 0 && existsSync(m.renderedPath)
      );

      const chunks = chunkMediaForTelegram(renderableMemes, TELEGRAM_MAX_MEDIA_GROUP);
      for (const chunk of chunks) {
        if (chunk.length === 1) {
          const single = chunk[0];
          await this.bot.api.sendPhoto(chatId, new InputFile(single.renderedPath!), {
            caption: formatMemeCaption(single, mode),
          });
        } else if (chunk.length >= 2) {
          await this.bot.api.sendMediaGroup(
            chatId,
            chunk.map((meme) => ({
              type: 'photo' as const,
              media: new InputFile(meme.renderedPath!),
              caption: formatMemeCaption(meme, mode),
            }))
          );
        }
      }

      this.setAlbumStatus(sessionId, telegramId, 'sent', null);
      return 'sent';
    } catch (err) {
      const classified = classifyTelegramError(err);
      console.warn(
        `[TelegramBot] Failed sending album for session ${sessionId} to ${telegramId} (${classified.status}): ${classified.message}`
      );
      this.setAlbumStatus(
        sessionId,
        telegramId,
        classified.status,
        classified.message.slice(0, 300)
      );
      return classified.status;
    }
  }

  async deliverSessionResults(
    sessionId: string
  ): Promise<{ sent: number; failed: number; blocked: number; skipped: number }> {
    const counts = { sent: 0, failed: 0, blocked: 0, skipped: 0 };
    const players = this.db.getSessionPlayers(sessionId);

    for (let i = 0; i < players.length; i += 1) {
      const player = players[i];
      const status = await this.sendSessionResultsToPlayer(sessionId, player.telegramId);
      if (status === 'sent') counts.sent += 1;
      else if (status === 'blocked') counts.blocked += 1;
      else if (status === 'skipped') counts.skipped += 1;
      else counts.failed += 1;

      if (i < players.length - 1 && this.bot && this.status.connected) {
        await sleep(TELEGRAM_PLAYER_DELAY_MS);
      }
    }

    return counts;
  }
}
