import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(currentDir, '../..');

const nodeEnv = process.env.NODE_ENV || 'development';
const dataDir = path.resolve(process.env.DATA_DIR || path.join(repoRoot, 'data'));

let sessionSecret = process.env.SESSION_SECRET || '';
if (!sessionSecret) {
  sessionSecret = crypto.randomBytes(32).toString('hex');
  if (nodeEnv !== 'production') {
    console.warn('[config] SESSION_SECRET is not set; generated ephemeral dev secret.');
  } else {
    console.warn('[config] SESSION_SECRET is not set in production; using ephemeral secret.');
  }
}

export const config = {
  repoRoot,
  port: Number(process.env.PORT || 3000),
  nodeEnv,
  publicUrl: (process.env.PUBLIC_URL || 'https://makeitmeme.iab.lu').replace(/\/+$/, ''),
  dataDir,
  templatesDir: path.join(dataDir, 'templates'),
  rendersDir: path.join(dataDir, 'renders'),
  dbPath: path.join(dataDir, 'makeitmeme.sqlite'),
  seedDir: path.join(repoRoot, 'seed'),
  fontsDir: path.join(repoRoot, 'server', 'assets', 'fonts'),
  webDistDir: path.join(repoRoot, 'web', 'dist'),
  telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  sessionSecret,
  emptySessionTtlMs: Number(process.env.EMPTY_SESSION_TTL_MS || 5 * 60 * 1000),
  allowInsecureDevAuth: process.env.ALLOW_INSECURE_DEV_AUTH === 'true',
} as const;

export function ensureDataDirs(): void {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.templatesDir, { recursive: true });
  fs.mkdirSync(config.rendersDir, { recursive: true });
}
