import path from 'node:path';
import { existsSync } from 'node:fs';
import { Router } from 'express';
import { config } from '../config.js';
import { resolveTelegramUser } from '../auth/telegramAuth.js';
import type { AppDatabase } from '../db/database.js';
import type { SessionManager } from '../game/SessionManager.js';
import type { TelegramBotService } from '../bot/telegramBot.js';

const TEMPLATE_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,160}\.(png|jpe?g|webp|gif)$/i;
const RENDER_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,160}\.(jpe?g|png|webp)$/i;
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;

function isPathInsideDir(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

export interface AppRouterDeps {
  db: AppDatabase;
  sessionManager: SessionManager;
  bot: TelegramBotService;
}

export function createAppRouter(deps: AppRouterDeps): Router {
  const { sessionManager, bot } = deps;
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      uptime: Math.floor(process.uptime()),
      bot: bot.getStatus(),
      timestamp: Date.now(),
    });
  });

  router.get('/me', (req, res) => {
    const initData = req.header('X-Telegram-Init-Data') || undefined;
    const devHeader = req.header('X-Dev-User') || undefined;

    const user = resolveTelegramUser(initData, devHeader, {
      botToken: config.telegramBotToken,
      allowInsecureDevAuth: config.allowInsecureDevAuth,
    });

    if (!user) {
      res.status(401).json({ error: 'Invalid or missing Telegram authentication.' });
      return;
    }

    res.json({
      user,
      botUsername: bot.getStatus().botUsername,
    });
  });

  router.get('/sessions/:code/preview', (req, res) => {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    if (!rawCode || !/^[A-Z0-9]{4,10}$/.test(rawCode)) {
      res.status(404).json({ error: 'Party not found or expired.' });
      return;
    }

    const active = sessionManager.getActiveSessionByCode(rawCode) as {
      code?: string;
      status?: string;
      config?: { mode?: string };
      mode?: string;
      players?: unknown[] | Map<string, unknown>;
      playerCount?: number;
    } | null;

    if (!active) {
      res.status(404).json({ error: 'Party not found or expired.' });
      return;
    }

    const playerCount =
      typeof active.playerCount === 'number'
        ? active.playerCount
        : active.players instanceof Map
          ? active.players.size
          : Array.isArray(active.players)
            ? active.players.length
            : 0;

    res.json({
      code: active.code || rawCode,
      mode: active.config?.mode || active.mode || 'normal',
      status: active.status || 'lobby',
      playerCount,
      exists: true,
    });
  });

  const serveTemplateAsset = (req: import('express').Request, res: import('express').Response) => {
    const rawName = String(req.params.filename || '');
    const safeName = path.basename(rawName);
    if (!safeName || safeName !== rawName || !TEMPLATE_FILENAME_RE.test(safeName)) {
      res.status(400).json({ error: 'Invalid template filename.' });
      return;
    }

    const filePath = path.resolve(config.templatesDir, safeName);
    if (!isPathInsideDir(filePath, config.templatesDir) || !existsSync(filePath)) {
      res.status(404).json({ error: 'Template asset not found.' });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  };

  const serveRenderAsset = (req: import('express').Request, res: import('express').Response) => {
    const rawSessionId = String(req.params.sessionId || '');
    const rawFilename = String(req.params.filename || '');
    const safeSessionId = path.basename(rawSessionId);
    const safeFilename = path.basename(rawFilename);

    if (
      !safeSessionId ||
      safeSessionId !== rawSessionId ||
      !SESSION_ID_RE.test(safeSessionId) ||
      !safeFilename ||
      safeFilename !== rawFilename ||
      !RENDER_FILENAME_RE.test(safeFilename)
    ) {
      res.status(400).json({ error: 'Invalid render asset path.' });
      return;
    }

    const filePath = path.resolve(config.rendersDir, safeSessionId, safeFilename);
    if (!isPathInsideDir(filePath, config.rendersDir) || !existsSync(filePath)) {
      res.status(404).json({ error: 'Rendered meme not found.' });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  };

  router.get('/assets/templates/:filename', serveTemplateAsset);
  router.get('/templates/image/:filename', serveTemplateAsset);
  router.get('/templates/:filename', serveTemplateAsset);
  router.get('/assets/renders/:sessionId/:filename', serveRenderAsset);
  router.get('/renders/:sessionId/:filename', serveRenderAsset);

  // Intentionally NO POST /api/sessions route — parties are created only via Telegram bot.

  return router;
}
