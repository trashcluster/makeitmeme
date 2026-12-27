import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { config } from './config.js';
import { resolveTelegramUser } from './auth/telegramAuth.js';
import type { SessionManager } from './game/SessionManager.js';
import type { TelegramBotService } from './bot/telegramBot.js';
import type { ReactionEmoji, SessionConfig, VoteChoice } from './types.js';

const HEARTBEAT_INTERVAL_MS = 25_000;
const WS_CLOSE_UNAUTHORIZED = 4401;
const WS_CLOSE_SESSION_NOT_FOUND = 4404;

interface TrackedClient {
  ws: WebSocket;
  sessionId: string | null;
  telegramId: string | null;
  authenticated: boolean;
  isAlive: boolean;
}

export interface WebSocketHub {
  broadcastState: (sessionId: string) => void;
  broadcastEvent: (sessionId: string, event: Record<string, unknown>) => void;
  disconnectUser: (sessionId: string, telegramId: string, reason?: string) => void;
  close: () => Promise<void>;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export interface AttachWebSocketOptions {
  server: HttpServer;
  sessionManager: SessionManager;
  bot: TelegramBotService;
}

export function attachWebSocketServer(options: AttachWebSocketOptions): WebSocketHub {
  const { server, sessionManager, bot } = options;
  const wss = new WebSocketServer({ server, path: '/ws' });

  // sessionId -> telegramId -> active TrackedClient
  const sessionClients = new Map<string, Map<string, TrackedClient>>();
  const allClients = new Set<TrackedClient>();

  function getSessionMap(sessionId: string): Map<string, TrackedClient> {
    let map = sessionClients.get(sessionId);
    if (!map) {
      map = new Map();
      sessionClients.set(sessionId, map);
    }
    return map;
  }

  function removeClient(client: TrackedClient): void {
    allClients.delete(client);
    if (!client.sessionId || !client.telegramId) {
      return;
    }

    const map = sessionClients.get(client.sessionId);
    if (map && map.get(client.telegramId) === client) {
      map.delete(client.telegramId);
      if (map.size === 0) {
        sessionClients.delete(client.sessionId);
      }
      sessionManager.disconnectPlayer(client.sessionId, client.telegramId);
    }
  }

  function broadcastState(sessionId: string): void {
    const map = sessionClients.get(sessionId);
    if (!map || map.size === 0) {
      return;
    }
    const botUsername = bot.getStatus().botUsername;
    for (const [telegramId, client] of map.entries()) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      const snapshot = sessionManager.getSnapshotForPlayer(sessionId, telegramId);
      if (!snapshot) continue;
      if (!snapshot.botUsername && botUsername) {
        snapshot.botUsername = botUsername;
      }
      sendJson(client.ws, { type: 'state', state: snapshot });
    }
  }

  function broadcastEvent(sessionId: string, event: Record<string, unknown>): void {
    const map = sessionClients.get(sessionId);
    if (!map || map.size === 0) {
      return;
    }
    for (const client of map.values()) {
      sendJson(client.ws, event);
    }
  }

  function disconnectUser(sessionId: string, telegramId: string, reason?: string): void {
    const map = sessionClients.get(sessionId);
    const client = map?.get(telegramId);
    if (!client) return;
    if (reason) {
      sendJson(client.ws, { type: 'kicked', reason });
    }
    map!.delete(telegramId);
    if (map!.size === 0) {
      sessionClients.delete(sessionId);
    }
    client.sessionId = null;
    client.telegramId = null;
    client.authenticated = false;
    try {
      client.ws.close(4403, reason || 'Disconnected');
    } catch {
      client.ws.terminate();
    }
  }

  function authenticateClient(
    client: TrackedClient,
    params: { initData?: string; code?: string; devUser?: string }
  ): boolean {
    if (client.authenticated) {
      return true;
    }

    const user = resolveTelegramUser(params.initData, params.devUser, {
      botToken: config.telegramBotToken,
      allowInsecureDevAuth: config.allowInsecureDevAuth,
    });

    if (!user) {
      sendJson(client.ws, {
        type: 'error',
        code: 'UNAUTHORIZED',
        message: 'Invalid or missing Telegram authentication.',
      });
      client.ws.close(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
      return false;
    }

    const code = String(params.code || '').trim().toUpperCase();
    const active = code ? sessionManager.getActiveSessionByCode(code) : null;
    const sessionId = active
      ? String((active as { id?: string; sessionId?: string }).id ?? (active as { sessionId?: string }).sessionId ?? '')
      : '';

    if (!active || !sessionId) {
      sendJson(client.ws, {
        type: 'error',
        code: 'SESSION_NOT_FOUND',
        message: 'Party code expired or not found. Empty rooms auto-delete after 5 minutes.',
      });
      client.ws.close(WS_CLOSE_SESSION_NOT_FOUND, 'Session not found');
      return false;
    }

    // Replace any stale socket for the same user in this session without marking them disconnected
    const map = getSessionMap(sessionId);
    const previous = map.get(user.telegramId);
    if (previous && previous !== client) {
      previous.sessionId = null;
      previous.telegramId = null;
      previous.authenticated = false;
      try {
        previous.ws.close(4000, 'Replaced by new connection');
      } catch {
        previous.ws.terminate();
      }
    }

    client.sessionId = sessionId;
    client.telegramId = user.telegramId;
    client.authenticated = true;
    map.set(user.telegramId, client);

    sessionManager.connectPlayer(sessionId, user);

    const snapshot = sessionManager.getSnapshotForPlayer(sessionId, user.telegramId);
    if (snapshot) {
      if (!snapshot.botUsername) {
        snapshot.botUsername = bot.getStatus().botUsername;
      }
      sendJson(client.ws, { type: 'state', state: snapshot });
    }

    // Notify everyone else in the session of updated player list / presence
    broadcastState(sessionId);
    return true;
  }

  async function handleAction(client: TrackedClient, msg: Record<string, unknown>): Promise<void> {
    const type = String(msg.type || '');
    if (type === 'ping') {
      sendJson(client.ws, { type: 'pong', serverNow: Date.now() });
      return;
    }

    if (!client.authenticated || !client.sessionId || !client.telegramId) {
      sendJson(client.ws, {
        type: 'error',
        code: 'UNAUTHORIZED',
        message: 'Please authenticate first.',
      });
      return;
    }

    const sessionId = client.sessionId;
    const telegramId = client.telegramId;

    try {
      switch (type) {
        case 'update_config': {
          const patch = (msg.patch ?? msg.config ?? {}) as Partial<SessionConfig>;
          sessionManager.updateConfig(sessionId, telegramId, patch);
          broadcastState(sessionId);
          break;
        }
        case 'kick_player': {
          const targetId = String(msg.targetTelegramId ?? msg.telegramId ?? '').trim();
          if (!targetId) return;
          sessionManager.kickPlayer(sessionId, telegramId, targetId);
          disconnectUser(sessionId, targetId, 'Removed from party by host');
          broadcastState(sessionId);
          break;
        }
        case 'start_game': {
          sessionManager.startGame(sessionId, telegramId);
          broadcastState(sessionId);
          break;
        }
        case 'swap_template': {
          sessionManager.swapTemplate(sessionId, telegramId);
          broadcastState(sessionId);
          break;
        }
        case 'update_draft': {
          const captions = Array.isArray(msg.captions)
            ? msg.captions.map((c) => String(c ?? ''))
            : [];
          sessionManager.updateDraft(sessionId, telegramId, captions);
          break;
        }
        case 'submit_meme': {
          const captions = Array.isArray(msg.captions)
            ? msg.captions.map((c) => String(c ?? ''))
            : undefined;
          await sessionManager.submitMeme(sessionId, telegramId, captions);
          broadcastState(sessionId);
          break;
        }
        case 'cast_vote': {
          const memeId = String(msg.memeId || '');
          const choice = msg.choice as VoteChoice;
          if (!memeId || !['upvote', 'meh', 'downvote'].includes(choice)) return;
          sessionManager.castVote(sessionId, telegramId, memeId, choice);
          broadcastState(sessionId);
          break;
        }
        case 'toggle_buddy': {
          const memeId = String(msg.memeId || '');
          if (!memeId) return;
          sessionManager.toggleMemeBuddy(sessionId, telegramId, memeId);
          broadcastState(sessionId);
          break;
        }
        case 'send_reaction': {
          const memeId = String(msg.memeId || '');
          const emoji = String(msg.emoji || '') as ReactionEmoji;
          if (!memeId || !emoji) return;
          sessionManager.sendReaction(sessionId, telegramId, memeId, emoji);
          broadcastEvent(sessionId, {
            type: 'reaction_burst',
            memeId,
            emoji,
            fromTelegramId: telegramId,
          });
          broadcastState(sessionId);
          break;
        }
        case 'skip_phase': {
          await sessionManager.skipPhase(sessionId, telegramId);
          broadcastState(sessionId);
          break;
        }
        default: {
          sendJson(client.ws, {
            type: 'error',
            code: 'UNKNOWN_MESSAGE',
            message: `Unknown message type: ${type}`,
          });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Action failed';
      sendJson(client.ws, {
        type: 'error',
        code: 'ACTION_FAILED',
        message,
      });
    }
  }

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const client: TrackedClient = {
      ws,
      sessionId: null,
      telegramId: null,
      authenticated: false,
      isAlive: true,
    };
    allClients.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    // Optional query-parameter auth fallback
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const queryInitData = url.searchParams.get('initData') || undefined;
      const queryCode = url.searchParams.get('code') || undefined;
      const queryDevUser = url.searchParams.get('devUser') || undefined;
      if (queryCode && (queryInitData || (config.allowInsecureDevAuth && queryDevUser))) {
        authenticateClient(client, {
          initData: queryInitData,
          code: queryCode,
          devUser: queryDevUser,
        });
      }
    } catch {
      // Ignore malformed query string; wait for explicit auth message
    }

    ws.on('message', (raw) => {
      client.isAlive = true;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString('utf8'));
      } catch {
        sendJson(ws, { type: 'error', code: 'INVALID_JSON', message: 'Invalid JSON payload.' });
        return;
      }

      if (!parsed || typeof parsed !== 'object') {
        sendJson(ws, { type: 'error', code: 'INVALID_PAYLOAD', message: 'Payload must be an object.' });
        return;
      }

      const msg = parsed as Record<string, unknown>;
      if (msg.type === 'auth') {
        authenticateClient(client, {
          initData: typeof msg.initData === 'string' ? msg.initData : undefined,
          code: typeof msg.code === 'string' ? msg.code : undefined,
          devUser: typeof msg.devUser === 'string' ? msg.devUser : undefined,
        });
        return;
      }

      void handleAction(client, msg);
    });

    ws.on('close', () => {
      removeClient(client);
    });

    ws.on('error', () => {
      removeClient(client);
    });
  });

  // 25s ping/pong heartbeat so dead sockets terminate promptly and proxies stay alive
  const heartbeat = setInterval(() => {
    for (const client of allClients) {
      if (!client.isAlive) {
        removeClient(client);
        client.ws.terminate();
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        removeClient(client);
        client.ws.terminate();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  async function close(): Promise<void> {
    clearInterval(heartbeat);
    for (const client of allClients) {
      try {
        client.ws.close(1001, 'Server shutting down');
      } catch {
        client.ws.terminate();
      }
    }
    allClients.clear();
    sessionClients.clear();
    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });
  }

  return {
    broadcastState,
    broadcastEvent,
    disconnectUser,
    close,
  };
}
