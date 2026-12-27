import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config, ensureDataDirs } from './config.js';
import { AppDatabase } from './db/database.js';
import { SessionManager } from './game/SessionManager.js';
import { TelegramBotService } from './bot/telegramBot.js';
import { createAppRouter } from './routes/app.js';
import { createAdminRouter } from './routes/admin.js';
import { attachWebSocketServer, type WebSocketHub } from './ws.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveWebDistDir(): string {
  const candidates = [
    path.resolve(__dirname, '../../../web/dist'),
    path.resolve(__dirname, '../../web/dist'),
    path.resolve(process.cwd(), 'web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return candidates[0];
}

async function main(): Promise<void> {
  ensureDataDirs();

  const db = new AppDatabase({
    dbPath: config.dbPath,
    templatesDir: config.templatesDir,
    seedDir: config.seedDir,
  });
  db.seedDefaultsIfNeeded();

  let wsHub: WebSocketHub | null = null;
  let bot: TelegramBotService | null = null;

  const sessionManager = new SessionManager({
    db,
    rendersDir: config.rendersDir,
    templatesDir: config.templatesDir,
    emptySessionTtlMs: config.emptySessionTtlMs,
    fontsDir: config.fontsDir,
    botUsernameGetter: () => bot?.getStatus().botUsername ?? null,
    onBroadcastState: (sessionId: string) => {
      wsHub?.broadcastState(sessionId);
    },
    onBroadcastEvent: (sessionId: string, event) => {
      wsHub?.broadcastEvent(sessionId, event);
    },
    onPlayerKicked: (sessionId: string, telegramId: string, reason?: string) => {
      wsHub?.disconnectUser(sessionId, telegramId, reason);
    },
    onSessionFinished: (sessionId: string) => {
      if (bot) {
        void bot.deliverSessionResults(sessionId).then((res) => {
          console.log(`[Server] Delivered results for session ${sessionId}:`, res);
          wsHub?.broadcastState(sessionId);
        });
      }
    },
  });

  bot = new TelegramBotService({
    db,
    sessionManager,
    botToken: config.telegramBotToken,
    publicUrl: config.publicUrl,
  });

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  app.use('/api/admin', createAdminRouter({ db, sessionManager, bot }));
  app.use('/api', createAppRouter({ db, sessionManager, bot }));

  const webDistDir = resolveWebDistDir();
  if (existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
  }

  // Express 5 safe SPA fallback (avoids app.get('*', ...) path-to-regexp v8 error)
  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'API route not found' });
      return;
    }
    const indexHtml = path.join(webDistDir, 'index.html');
    if (existsSync(indexHtml)) {
      res.sendFile(indexHtml);
      return;
    }
    res.status(503).send('Web client build not found. Run web build first.');
  });

  const server = http.createServer(app);
  wsHub = attachWebSocketServer({ server, sessionManager, bot });

  sessionManager.startSweeper();

  await new Promise<void>((resolve) => {
    server.listen(config.port, () => {
      console.log(`[Server] MakeItMeme listening on http://0.0.0.0:${config.port}`);
      resolve();
    });
  });

  // Start Telegram bot non-blocking so /api/health responds immediately
  void bot.start();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] Received ${signal}, shutting down gracefully…`);

    sessionManager.stop();
    await bot?.stop();
    await wsHub?.close();

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 5000).unref?.();
    });

    db.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

main().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
