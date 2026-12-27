import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { loadImage } from '@napi-rs/canvas';
import { config } from '../config.js';
import {
  ADMIN_COOKIE_MAX_AGE_MS,
  ADMIN_COOKIE_NAME,
  createAdminCookieValue,
  readAdminCookieFromRequest,
  requireAdmin,
  verifyAdminCookieValue,
  verifyAdminPassword,
} from '../auth/adminAuth.js';
import type { AppDatabase } from '../db/database.js';
import type { SessionManager } from '../game/SessionManager.js';
import type { TelegramBotService } from '../bot/telegramBot.js';
import type { AdminSessionSummary, CaptionBox } from '../types.js';

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIME_TO_EXT[file.mimetype]) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPEG, and WebP images are allowed.'));
    }
  },
});

function sanitizeSlug(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'template';
}

function clamp01(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function normalizeBoxes(raw: unknown): CaptionBox[] {
  if (!Array.isArray(raw)) {
    return [
      {
        id: 'top',
        x: 0.05,
        y: 0.05,
        width: 0.9,
        height: 0.22,
        align: 'center',
        color: '#ffffff',
        strokeColor: '#000000',
        uppercase: true,
        placeholder: 'TOP TEXT',
      },
      {
        id: 'bottom',
        x: 0.05,
        y: 0.73,
        width: 0.9,
        height: 0.22,
        align: 'center',
        color: '#ffffff',
        strokeColor: '#000000',
        uppercase: true,
        placeholder: 'BOTTOM TEXT',
      },
    ];
  }

  return raw.slice(0, 8).map((item, idx) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const align =
      obj.align === 'left' || obj.align === 'right' || obj.align === 'center'
        ? obj.align
        : 'center';
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `box_${idx + 1}`,
      x: clamp01(obj.x, 0.05),
      y: clamp01(obj.y, idx === 0 ? 0.05 : 0.7),
      width: Math.max(0.05, clamp01(obj.width, 0.9)),
      height: Math.max(0.05, clamp01(obj.height, 0.2)),
      align,
      color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : '#ffffff',
      strokeColor:
        typeof obj.strokeColor === 'string' && obj.strokeColor.trim()
          ? obj.strokeColor.trim()
          : '#000000',
      uppercase: typeof obj.uppercase === 'boolean' ? obj.uppercase : true,
      placeholder:
        typeof obj.placeholder === 'string' ? obj.placeholder.slice(0, 80) : `CAPTION ${idx + 1}`,
    };
  });
}

function parseJsonField<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  return (value as T) ?? fallback;
}

function normalizeTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((t) => String(t).trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  if (typeof raw === 'string') {
    const parsed = parseJsonField<unknown>(raw, null);
    if (Array.isArray(parsed)) {
      return parsed
        .map((t) => String(t).trim())
        .filter(Boolean)
        .slice(0, 20);
    }
    return raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

function shouldUseSecureCookie(): boolean {
  return config.publicUrl.startsWith('https://');
}

export interface AdminRouterDeps {
  db: AppDatabase;
  sessionManager: SessionManager;
  bot: TelegramBotService;
}

export function createAdminRouter(deps: AdminRouterDeps): Router {
  const { db, sessionManager, bot } = deps;
  const router = Router();

  // Public auth endpoints
  router.post('/login', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyAdminPassword(password, config.adminPassword)) {
      res.status(401).json({ error: 'Invalid password' });
      return;
    }

    const cookieValue = createAdminCookieValue(config.sessionSecret);
    res.cookie(ADMIN_COOKIE_NAME, cookieValue, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: shouldUseSecureCookie(),
      maxAge: ADMIN_COOKIE_MAX_AGE_MS,
    });

    res.json({ ok: true, authenticated: true });
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(ADMIN_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: shouldUseSecureCookie(),
    });
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    const cookieVal = readAdminCookieFromRequest(req);
    const authenticated = verifyAdminCookieValue(cookieVal, config.sessionSecret);
    res.json({ authenticated });
  });

  // Protect all remaining admin endpoints
  router.use(requireAdmin(config.sessionSecret));

  router.get('/status', (_req, res) => {
    res.json({
      stats: db.getStats(),
      bot: bot.getStatus(),
      publicUrl: config.publicUrl,
      emptySessionTtlMs: config.emptySessionTtlMs,
    });
  });

  // --- Templates CRUD ---
  router.get('/templates', (_req, res) => {
    const templates = db.listTemplates(false).map((t) => ({
      ...t,
      imageUrl: `/api/assets/templates/${encodeURIComponent(t.filename)}`,
    }));
    res.json(templates);
  });

  router.post(
    '/templates',
    (req, res, next) => {
      upload.single('image')(req, res, (err: unknown) => {
        if (err) {
          const message = err instanceof Error ? err.message : 'Invalid upload';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Image file is required (field: image).' });
          return;
        }

        const ext = ALLOWED_IMAGE_MIME_TO_EXT[file.mimetype];
        if (!ext) {
          res.status(400).json({ error: 'Unsupported image format.' });
          return;
        }

        const name = String(req.body?.name || '').trim();
        if (!name) {
          res.status(400).json({ error: 'Template name is required.' });
          return;
        }

        const slug = sanitizeSlug(name);
        const filename = `${slug}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        const destPath = path.resolve(config.templatesDir, filename);

        await fs.mkdir(config.templatesDir, { recursive: true });
        await fs.writeFile(destPath, file.buffer);

        let width = 800;
        let height = 800;
        try {
          const img = await loadImage(file.buffer);
          if (img.width > 0 && img.height > 0) {
            width = img.width;
            height = img.height;
          }
        } catch (imgErr) {
          console.warn('[AdminRoutes] Could not read uploaded image dimensions:', imgErr);
        }

        const rawBoxes = parseJsonField<unknown>(req.body?.boxes, undefined);
        const boxes = normalizeBoxes(rawBoxes);
        const tags = normalizeTags(req.body?.tags);
        const enabled =
          req.body?.enabled === undefined
            ? true
            : req.body.enabled === true || req.body.enabled === 'true' || req.body.enabled === '1';

        const created = db.createTemplate({
          slug: `${slug}-${crypto.randomBytes(2).toString('hex')}`,
          name,
          filename,
          width,
          height,
          boxes,
          tags,
          enabled,
          isDefault: false,
        });

        res.status(201).json({
          ...created,
          imageUrl: `/api/assets/templates/${encodeURIComponent(created.filename)}`,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create template';
        console.error('[AdminRoutes] POST /templates error:', message);
        res.status(500).json({ error: message });
      }
    }
  );

  router.patch('/templates/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.getTemplate(id);
    if (!existing) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }

    const patch: {
      name?: string;
      enabled?: boolean;
      boxes?: CaptionBox[];
      tags?: string[];
    } = {};

    if (req.body?.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name) {
        res.status(400).json({ error: 'Template name cannot be empty.' });
        return;
      }
      patch.name = name;
    }

    if (req.body?.enabled !== undefined) {
      patch.enabled = Boolean(req.body.enabled);
    }

    if (req.body?.boxes !== undefined) {
      patch.boxes = normalizeBoxes(req.body.boxes);
    }

    if (req.body?.tags !== undefined) {
      patch.tags = normalizeTags(req.body.tags);
    }

    const updated = db.updateTemplate(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }

    res.json({
      ...updated,
      imageUrl: `/api/assets/templates/${encodeURIComponent(updated.filename)}`,
    });
  });

  router.delete('/templates/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    const existing = db.getTemplate(id);
    if (!existing) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }

    db.deleteTemplate(id);

    if (existing.filename) {
      const filePath = path.resolve(config.templatesDir, path.basename(existing.filename));
      await fs.unlink(filePath).catch(() => undefined);
    }

    res.json({ ok: true });
  });

  router.post('/templates/reseed', (_req, res) => {
    try {
      const result = db.seedDefaultsIfNeeded({ forceReseed: true });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to reseed templates';
      console.error('[AdminRoutes] POST /templates/reseed error:', message);
      res.status(500).json({ error: message });
    }
  });

  // --- Sessions CRUD ---
  router.get('/sessions', (_req, res) => {
    const active = sessionManager.listActiveSummaries();
    const activeIds = new Set(active.map((s) => s.id));
    const allRows = db.listSessions();
    const archived: AdminSessionSummary[] = allRows
      .filter((s) => !activeIds.has(s.id))
      .map((s) => {
        const players = db.getSessionPlayers(s.id);
        const memes = db.getSessionMemes(s.id);
        return {
          id: s.id,
          code: s.code || '',
          hostTelegramId: s.hostTelegramId,
          hostName: s.hostName,
          mode: s.mode,
          status: s.status,
          config: s.config,
          emptySince: s.emptySince,
          expiresAt:
            s.emptySince !== null ? s.emptySince + config.emptySessionTtlMs : null,
          playerCount: players.length,
          connectedCount: 0,
          memeCount: memes.length,
          createdAt: s.createdAt,
          startedAt: s.startedAt,
          finishedAt: s.finishedAt,
        };
      });
    res.json({ active, archived });
  });

  router.get('/sessions/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const session = db.getSessionRow(id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const players = db.getSessionPlayers(id);
    const memes = db.getSessionMemes(id).map((m) => ({
      ...m,
      templateImageUrl: `/api/assets/templates/${encodeURIComponent(m.templateFilename)}`,
      renderedUrl:
        m.renderedUrl ||
        (m.renderedPath
          ? `/api/assets/renders/${encodeURIComponent(id)}/${encodeURIComponent(path.basename(m.renderedPath))}`
          : null),
    }));

    const activeSummary = sessionManager.listActiveSummaries().find((s) => s.id === id);

    res.json({
      id: session.id,
      code: session.code || '',
      hostTelegramId: session.hostTelegramId,
      hostName: session.hostName,
      mode: session.mode,
      status: session.status,
      config: session.config,
      emptySince: activeSummary ? activeSummary.emptySince : session.emptySince,
      expiresAt: activeSummary
        ? activeSummary.expiresAt
        : session.emptySince !== null
          ? session.emptySince + config.emptySessionTtlMs
          : null,
      playerCount: players.length,
      connectedCount: activeSummary ? activeSummary.connectedCount : 0,
      memeCount: memes.length,
      createdAt: session.createdAt,
      startedAt: session.startedAt,
      finishedAt: session.finishedAt,
      players,
      memes,
    });
  });

  router.post('/sessions/:id/finish', (req, res) => {
    const id = String(req.params.id || '').trim();
    const snapshot = sessionManager.forceFinishSession(id);
    if (!snapshot) {
      res.status(404).json({ error: 'Active session not found.' });
      return;
    }
    res.json({ ok: true, status: snapshot.status });
  });

  router.post('/sessions/:id/resend-album', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!bot.getStatus().connected) {
      res.status(400).json({ error: 'Telegram bot is not connected.' });
      return;
    }
    const session = db.getSessionRow(id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const result = await bot.deliverSessionResults(id);
    res.json({ ok: true, result });
  });

  router.delete('/sessions/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const deleted = sessionManager.deleteSessionAdmin(id);
    if (!deleted) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // --- Topics CRUD ---
  router.get('/topics', (_req, res) => {
    res.json(db.listTopics(false));
  });

  router.post('/topics', (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Topic text is required.' });
      return;
    }
    const topic = db.createTopic(text.slice(0, 200));
    res.status(201).json(topic);
  });

  router.patch('/topics/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const patch: { text?: string; enabled?: boolean } = {};
    if (req.body?.text !== undefined) {
      const text = String(req.body.text).trim();
      if (!text) {
        res.status(400).json({ error: 'Topic text cannot be empty.' });
        return;
      }
      patch.text = text.slice(0, 200);
    }
    if (req.body?.enabled !== undefined) {
      patch.enabled = Boolean(req.body.enabled);
    }

    const updated = db.updateTopic(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Topic not found.' });
      return;
    }
    res.json(updated);
  });

  router.delete('/topics/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    db.deleteTopic(id);
    res.json({ ok: true });
  });

  // --- Settings ---
  router.get('/settings', (_req, res) => {
    res.json(db.getSettings());
  });

  router.patch('/settings', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const patch: { profanityEnabled?: boolean; profanityWords?: string[] } = {};

    if (body.profanityEnabled !== undefined) {
      patch.profanityEnabled = Boolean(body.profanityEnabled);
    }
    if (body.profanityWords !== undefined) {
      if (Array.isArray(body.profanityWords)) {
        patch.profanityWords = body.profanityWords
          .map((w) => String(w).trim())
          .filter(Boolean);
      } else if (typeof body.profanityWords === 'string') {
        patch.profanityWords = body.profanityWords
          .split(/[\n,]/)
          .map((w) => w.trim())
          .filter(Boolean);
      }
    }

    const updated = db.updateSettings(patch);
    res.json(updated);
  });

  return router;
}
