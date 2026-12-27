import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  AlbumDeliveryStatus,
  CaptionBox,
  GameMode,
  MemeTemplate,
  SessionConfig,
  SessionMemeRecord,
  SessionStatus,
  Topic,
} from '../types.js';

export interface AppSettings {
  profanityEnabled: boolean;
  profanityWords: string[];
}

export interface SessionDbRecord {
  id: string;
  code: string | null;
  hostTelegramId: string;
  hostName: string;
  mode: GameMode;
  status: SessionStatus;
  config: SessionConfig;
  emptySince: number | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface SessionPlayerDbRecord {
  sessionId: string;
  telegramId: string;
  username: string | null;
  firstName: string;
  avatarUrl: string | null;
  score: number;
  memeBuddyReceived: number;
  reactionsReceived: number;
  albumStatus: AlbumDeliveryStatus;
  albumError: string | null;
  joinedAt: number;
}

export interface SessionMemeDbRecord {
  id: string;
  sessionId: string;
  roundNumber: number;
  authorTelegramId: string;
  authorName: string;
  templateId: string;
  templateName: string;
  templateFilename: string;
  templateBoxes: CaptionBox[];
  topicText: string | null;
  captions: string[];
  renderedPath: string | null;
  score: number;
  upvoteCount: number;
  mehCount: number;
  downvoteCount: number;
  buddyCount: number;
  reactions: Record<string, number>;
  createdAt: number;
}

export interface PlayerHistoryItem {
  sessionId: string;
  mode: GameMode;
  status: SessionStatus;
  hostName: string;
  rounds: number;
  score: number;
  memeBuddyReceived: number;
  reactionsReceived: number;
  albumStatus: AlbumDeliveryStatus;
  playerCount: number;
  memeCount: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  rank: number;
}

export interface DbStats {
  templatesCount: number;
  enabledTemplatesCount: number;
  topicsCount: number;
  activeSessionsCount: number;
  finishedSessionsCount: number;
  totalMemesCount: number;
}

export interface CreateTemplateInput {
  id?: string;
  slug: string;
  name: string;
  filename: string;
  width: number;
  height: number;
  boxes: CaptionBox[];
  tags: string[];
  enabled?: boolean;
  isDefault?: boolean;
  createdAt?: number;
}

export type UpdateTemplatePatch = Partial<
  Pick<
    MemeTemplate,
    'slug' | 'name' | 'filename' | 'width' | 'height' | 'boxes' | 'tags' | 'enabled' | 'isDefault'
  >
>;

interface TemplateRow {
  id: string;
  slug: string;
  name: string;
  filename: string;
  width: number;
  height: number;
  boxes_json: string;
  tags_json: string;
  enabled: number;
  is_default: number;
  created_at: number;
}

interface TopicRow {
  id: string;
  text: string;
  enabled: number;
  created_at: number;
}

interface SessionRow {
  id: string;
  code: string | null;
  host_telegram_id: string;
  host_name: string;
  mode: string;
  status: string;
  config_json: string;
  empty_since: number | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

interface SessionPlayerRow {
  session_id: string;
  telegram_id: string;
  username: string | null;
  first_name: string;
  avatar_url: string | null;
  score: number;
  meme_buddy_received: number;
  reactions_received: number;
  album_status: string;
  album_error: string | null;
  joined_at: number;
}

interface SessionMemeRow {
  id: string;
  session_id: string;
  round_number: number;
  author_telegram_id: string;
  author_name: string;
  template_id: string;
  template_name: string;
  template_filename: string;
  template_boxes_json: string;
  topic_text: string | null;
  captions_json: string;
  rendered_path: string | null;
  score: number;
  upvote_count: number;
  meh_count: number;
  downvote_count: number;
  buddy_count: number;
  reactions_json: string;
  created_at: number;
}

interface SeedTemplateManifestEntry {
  slug: string;
  name: string;
  filename: string;
  width: number;
  height: number;
  boxes: CaptionBox[];
  tags?: string[];
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function buildRenderedUrl(sessionId: string, renderedPath: string | null): string | null {
  if (!renderedPath) return null;
  return `/api/renders/${encodeURIComponent(sessionId)}/${encodeURIComponent(path.basename(renderedPath))}`;
}

export interface AppDatabaseOptions {
  dbPath: string;
  templatesDir: string;
  seedDir: string;
}

export class AppDatabase {
  public readonly db: Database.Database;
  public readonly dbPath: string;
  public readonly templatesDir: string;
  public readonly seedDir: string;

  constructor(options: AppDatabaseOptions) {
    this.dbPath = options.dbPath;
    this.templatesDir = options.templatesDir;
    this.seedDir = options.seedDir;

    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    fs.mkdirSync(this.templatesDir, { recursive: true });

    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');

    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS templates (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        filename TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        boxes_json TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS topics (
        id TEXT PRIMARY KEY,
        text TEXT UNIQUE NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE,
        host_telegram_id TEXT NOT NULL,
        host_name TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        config_json TEXT NOT NULL,
        empty_since INTEGER,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS session_players (
        session_id TEXT NOT NULL,
        telegram_id TEXT NOT NULL,
        username TEXT,
        first_name TEXT NOT NULL,
        avatar_url TEXT,
        score INTEGER NOT NULL DEFAULT 0,
        meme_buddy_received INTEGER NOT NULL DEFAULT 0,
        reactions_received INTEGER NOT NULL DEFAULT 0,
        album_status TEXT NOT NULL DEFAULT 'pending',
        album_error TEXT,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (session_id, telegram_id),
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS session_memes (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        round_number INTEGER NOT NULL,
        author_telegram_id TEXT NOT NULL,
        author_name TEXT NOT NULL,
        template_id TEXT NOT NULL,
        template_name TEXT NOT NULL,
        template_filename TEXT NOT NULL,
        template_boxes_json TEXT NOT NULL,
        topic_text TEXT,
        captions_json TEXT NOT NULL,
        rendered_path TEXT,
        score INTEGER NOT NULL DEFAULT 0,
        upvote_count INTEGER NOT NULL DEFAULT 0,
        meh_count INTEGER NOT NULL DEFAULT 0,
        downvote_count INTEGER NOT NULL DEFAULT 0,
        buddy_count INTEGER NOT NULL DEFAULT 0,
        reactions_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
      CREATE INDEX IF NOT EXISTS idx_session_players_telegram_id ON session_players(telegram_id);
      CREATE INDEX IF NOT EXISTS idx_session_memes_session_round ON session_memes(session_id, round_number);
    `);
  }

  public seedDefaultsIfNeeded(options?: { forceReseed?: boolean }): {
    templatesAdded: number;
    topicsAdded: number;
  } {
    const forceReseed = Boolean(options?.forceReseed);
    let templatesAdded = 0;
    let topicsAdded = 0;
    const now = Date.now();

    // 1. Copy seed template images into templatesDir
    const seedImagesDir = path.join(this.seedDir, 'templates', 'images');
    if (fs.existsSync(seedImagesDir)) {
      const files = fs.readdirSync(seedImagesDir);
      for (const file of files) {
        const src = path.join(seedImagesDir, file);
        if (!fs.statSync(src).isFile()) continue;
        const dest = path.join(this.templatesDir, file);
        if (forceReseed || !fs.existsSync(dest)) {
          fs.copyFileSync(src, dest);
        }
      }
    }

    // 2. Insert missing templates from manifest.json
    const manifestPath = path.join(this.seedDir, 'templates', 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      const raw = safeJsonParse<unknown>(fs.readFileSync(manifestPath, 'utf8'), []);
      const list: SeedTemplateManifestEntry[] = Array.isArray(raw)
        ? (raw as SeedTemplateManifestEntry[])
        : raw && typeof raw === 'object' && Array.isArray((raw as { templates?: unknown }).templates)
          ? ((raw as { templates: SeedTemplateManifestEntry[] }).templates)
          : [];

      const insertTemplate = this.db.prepare(`
        INSERT OR IGNORE INTO templates
          (id, slug, name, filename, width, height, boxes_json, tags_json, enabled, is_default, created_at)
        VALUES
          (@id, @slug, @name, @filename, @width, @height, @boxes_json, @tags_json, 1, 1, @created_at)
      `);

      const seedTemplatesTx = this.db.transaction((entries: SeedTemplateManifestEntry[]) => {
        for (const entry of entries) {
          if (!entry.slug || !entry.name || !entry.filename) continue;
          const info = insertTemplate.run({
            id: `tpl_${crypto.createHash('sha1').update(entry.slug).digest('hex').slice(0, 12)}`,
            slug: entry.slug,
            name: entry.name,
            filename: entry.filename,
            width: Number(entry.width) || 800,
            height: Number(entry.height) || 800,
            boxes_json: JSON.stringify(entry.boxes ?? []),
            tags_json: JSON.stringify(entry.tags ?? []),
            created_at: now,
          });
          if (info.changes > 0) templatesAdded += 1;
        }
      });

      seedTemplatesTx(list);
    }

    // 3. Insert missing topics from topics.json
    const topicsPath = path.join(this.seedDir, 'topics.json');
    if (fs.existsSync(topicsPath)) {
      const raw = safeJsonParse<unknown[]>(fs.readFileSync(topicsPath, 'utf8'), []);
      const insertTopic = this.db.prepare(`
        INSERT OR IGNORE INTO topics (id, text, enabled, created_at)
        VALUES (@id, @text, 1, @created_at)
      `);

      const seedTopicsTx = this.db.transaction((entries: unknown[]) => {
        for (const item of entries) {
          const text =
            typeof item === 'string'
              ? item.trim()
              : item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string'
                ? (item as { text: string }).text.trim()
                : '';
          if (!text) continue;
          const info = insertTopic.run({
            id: `top_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
            text,
            created_at: now,
          });
          if (info.changes > 0) topicsAdded += 1;
        }
      });

      seedTopicsTx(Array.isArray(raw) ? raw : []);
    }

    // 4. Default settings
    const insertSetting = this.db.prepare(`
      INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)
    `);
    insertSetting.run('profanity_enabled', 'true');

    const profanityPath = path.join(this.seedDir, 'profanity.json');
    let defaultWords: string[] = [];
    if (fs.existsSync(profanityPath)) {
      const parsed = safeJsonParse<unknown>(fs.readFileSync(profanityPath, 'utf8'), []);
      if (Array.isArray(parsed)) {
        defaultWords = parsed.filter((w): w is string => typeof w === 'string' && w.trim().length > 0);
      }
    }
    insertSetting.run('profanity_words', JSON.stringify(defaultWords));

    return { templatesAdded, topicsAdded };
  }

  private mapTemplateRow(row: TemplateRow): MemeTemplate {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      filename: row.filename,
      width: row.width,
      height: row.height,
      boxes: safeJsonParse<CaptionBox[]>(row.boxes_json, []),
      tags: safeJsonParse<string[]>(row.tags_json, []),
      enabled: row.enabled === 1,
      isDefault: row.is_default === 1,
      createdAt: row.created_at,
    };
  }

  private mapTopicRow(row: TopicRow): Topic {
    return {
      id: row.id,
      text: row.text,
      enabled: row.enabled === 1,
      createdAt: row.created_at,
    };
  }

  private mapSessionRow(row: SessionRow): SessionDbRecord {
    return {
      id: row.id,
      code: row.code,
      hostTelegramId: row.host_telegram_id,
      hostName: row.host_name,
      mode: row.mode as GameMode,
      status: row.status as SessionStatus,
      config: safeJsonParse<SessionConfig>(row.config_json, {
        mode: row.mode as GameMode,
        rounds: 3,
        createSeconds: 60,
        voteSeconds: 25,
        sfwFilter: true,
      }),
      emptySince: row.empty_since,
      createdAt: row.created_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    };
  }

  private mapSessionPlayerRow(row: SessionPlayerRow): SessionPlayerDbRecord {
    return {
      sessionId: row.session_id,
      telegramId: row.telegram_id,
      username: row.username,
      firstName: row.first_name,
      avatarUrl: row.avatar_url,
      score: row.score,
      memeBuddyReceived: row.meme_buddy_received,
      reactionsReceived: row.reactions_received,
      albumStatus: row.album_status as AlbumDeliveryStatus,
      albumError: row.album_error,
      joinedAt: row.joined_at,
    };
  }

  private mapSessionMemeRow(row: SessionMemeRow): SessionMemeRecord {
    return {
      id: row.id,
      sessionId: row.session_id,
      roundNumber: row.round_number,
      authorTelegramId: row.author_telegram_id,
      authorName: row.author_name,
      templateId: row.template_id,
      templateName: row.template_name,
      templateFilename: row.template_filename,
      templateBoxes: safeJsonParse<CaptionBox[]>(row.template_boxes_json, []),
      topicText: row.topic_text,
      captions: safeJsonParse<string[]>(row.captions_json, []),
      renderedPath: row.rendered_path,
      renderedUrl: buildRenderedUrl(row.session_id, row.rendered_path),
      score: row.score,
      upvoteCount: row.upvote_count,
      mehCount: row.meh_count,
      downvoteCount: row.downvote_count,
      buddyCount: row.buddy_count,
      reactions: safeJsonParse<Record<string, number>>(row.reactions_json, {}),
      createdAt: row.created_at,
    };
  }

  // ==================== Templates CRUD ====================

  public listTemplates(onlyEnabled = false): MemeTemplate[] {
    const sql = onlyEnabled
      ? 'SELECT * FROM templates WHERE enabled = 1 ORDER BY created_at ASC, name ASC'
      : 'SELECT * FROM templates ORDER BY created_at ASC, name ASC';
    const rows = this.db.prepare(sql).all() as TemplateRow[];
    return rows.map((row) => this.mapTemplateRow(row));
  }

  public getTemplate(id: string): MemeTemplate | null {
    const row = this.db.prepare('SELECT * FROM templates WHERE id = ?').get(id) as TemplateRow | undefined;
    return row ? this.mapTemplateRow(row) : null;
  }

  public getTemplateBySlug(slug: string): MemeTemplate | null {
    const row = this.db.prepare('SELECT * FROM templates WHERE slug = ?').get(slug) as TemplateRow | undefined;
    return row ? this.mapTemplateRow(row) : null;
  }

  public createTemplate(input: CreateTemplateInput): MemeTemplate {
    const id = input.id || `tpl_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const createdAt = input.createdAt ?? Date.now();
    const enabled = input.enabled ?? true;
    const isDefault = input.isDefault ?? false;

    this.db
      .prepare(`
        INSERT INTO templates
          (id, slug, name, filename, width, height, boxes_json, tags_json, enabled, is_default, created_at)
        VALUES
          (@id, @slug, @name, @filename, @width, @height, @boxes_json, @tags_json, @enabled, @is_default, @created_at)
      `)
      .run({
        id,
        slug: input.slug,
        name: input.name,
        filename: input.filename,
        width: input.width,
        height: input.height,
        boxes_json: JSON.stringify(input.boxes),
        tags_json: JSON.stringify(input.tags),
        enabled: enabled ? 1 : 0,
        is_default: isDefault ? 1 : 0,
        created_at: createdAt,
      });

    return {
      id,
      slug: input.slug,
      name: input.name,
      filename: input.filename,
      width: input.width,
      height: input.height,
      boxes: input.boxes,
      tags: input.tags,
      enabled,
      isDefault,
      createdAt,
    };
  }

  public updateTemplate(id: string, patch: UpdateTemplatePatch): MemeTemplate | null {
    const existing = this.getTemplate(id);
    if (!existing) return null;

    const updated: MemeTemplate = {
      ...existing,
      slug: patch.slug ?? existing.slug,
      name: patch.name ?? existing.name,
      filename: patch.filename ?? existing.filename,
      width: patch.width ?? existing.width,
      height: patch.height ?? existing.height,
      boxes: patch.boxes ?? existing.boxes,
      tags: patch.tags ?? existing.tags,
      enabled: patch.enabled ?? existing.enabled,
      isDefault: patch.isDefault ?? existing.isDefault,
    };

    this.db
      .prepare(`
        UPDATE templates
        SET slug = @slug,
            name = @name,
            filename = @filename,
            width = @width,
            height = @height,
            boxes_json = @boxes_json,
            tags_json = @tags_json,
            enabled = @enabled,
            is_default = @is_default
        WHERE id = @id
      `)
      .run({
        id,
        slug: updated.slug,
        name: updated.name,
        filename: updated.filename,
        width: updated.width,
        height: updated.height,
        boxes_json: JSON.stringify(updated.boxes),
        tags_json: JSON.stringify(updated.tags),
        enabled: updated.enabled ? 1 : 0,
        is_default: updated.isDefault ? 1 : 0,
      });

    return updated;
  }

  public deleteTemplate(id: string): boolean {
    const existing = this.getTemplate(id);
    if (!existing) return false;

    const info = this.db.prepare('DELETE FROM templates WHERE id = ?').run(id);
    if (info.changes === 0) return false;

    const sharedCount = (
      this.db
        .prepare('SELECT COUNT(*) as cnt FROM templates WHERE filename = ?')
        .get(existing.filename) as { cnt: number }
    ).cnt;

    if (sharedCount === 0 && existing.filename) {
      const safeName = path.basename(existing.filename);
      const targetPath = path.resolve(this.templatesDir, safeName);
      const resolvedDir = path.resolve(this.templatesDir);
      if (targetPath.startsWith(resolvedDir + path.sep) && fs.existsSync(targetPath)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // Ignore filesystem unlink errors on cleanup
        }
      }
    }

    return true;
  }

  // ==================== Topics CRUD ====================

  public listTopics(onlyEnabled = false): Topic[] {
    const sql = onlyEnabled
      ? 'SELECT * FROM topics WHERE enabled = 1 ORDER BY created_at ASC, text ASC'
      : 'SELECT * FROM topics ORDER BY created_at ASC, text ASC';
    const rows = this.db.prepare(sql).all() as TopicRow[];
    return rows.map((row) => this.mapTopicRow(row));
  }

  public getTopic(id: string): Topic | null {
    const row = this.db.prepare('SELECT * FROM topics WHERE id = ?').get(id) as TopicRow | undefined;
    return row ? this.mapTopicRow(row) : null;
  }

  public createTopic(text: string, enabled = true): Topic {
    const trimmed = text.trim();
    const id = `top_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const createdAt = Date.now();
    this.db
      .prepare('INSERT INTO topics (id, text, enabled, created_at) VALUES (?, ?, ?, ?)')
      .run(id, trimmed, enabled ? 1 : 0, createdAt);
    return { id, text: trimmed, enabled, createdAt };
  }

  public updateTopic(id: string, patch: Partial<Pick<Topic, 'text' | 'enabled'>>): Topic | null {
    const existing = this.getTopic(id);
    if (!existing) return null;

    const updated: Topic = {
      ...existing,
      text: patch.text !== undefined ? patch.text.trim() : existing.text,
      enabled: patch.enabled !== undefined ? patch.enabled : existing.enabled,
    };

    this.db
      .prepare('UPDATE topics SET text = ?, enabled = ? WHERE id = ?')
      .run(updated.text, updated.enabled ? 1 : 0, id);

    return updated;
  }

  public deleteTopic(id: string): boolean {
    const info = this.db.prepare('DELETE FROM topics WHERE id = ?').run(id);
    return info.changes > 0;
  }

  // ==================== Settings ====================

  public getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const profanityEnabled = (map.get('profanity_enabled') ?? 'true') === 'true';
    const rawWords = safeJsonParse<unknown>(map.get('profanity_words') ?? '[]', []);
    const profanityWords = Array.isArray(rawWords)
      ? rawWords.filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
      : [];

    return { profanityEnabled, profanityWords };
  }

  public updateSettings(patch: Partial<AppSettings>): AppSettings {
    const upsert = this.db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);

    if (patch.profanityEnabled !== undefined) {
      upsert.run('profanity_enabled', patch.profanityEnabled ? 'true' : 'false');
    }
    if (patch.profanityWords !== undefined) {
      const cleaned = Array.from(
        new Set(
          patch.profanityWords
            .map((w) => w.trim())
            .filter((w) => w.length > 0),
        ),
      );
      upsert.run('profanity_words', JSON.stringify(cleaned));
    }

    return this.getSettings();
  }

  // ==================== Sessions ====================

  public upsertSession(session: SessionDbRecord): void {
    this.db
      .prepare(`
        INSERT INTO sessions
          (id, code, host_telegram_id, host_name, mode, status, config_json, empty_since, created_at, started_at, finished_at)
        VALUES
          (@id, @code, @host_telegram_id, @host_name, @mode, @status, @config_json, @empty_since, @created_at, @started_at, @finished_at)
        ON CONFLICT(id) DO UPDATE SET
          code = excluded.code,
          host_telegram_id = excluded.host_telegram_id,
          host_name = excluded.host_name,
          mode = excluded.mode,
          status = excluded.status,
          config_json = excluded.config_json,
          empty_since = excluded.empty_since,
          started_at = excluded.started_at,
          finished_at = excluded.finished_at
      `)
      .run({
        id: session.id,
        code: session.code,
        host_telegram_id: session.hostTelegramId,
        host_name: session.hostName,
        mode: session.mode,
        status: session.status,
        config_json: JSON.stringify(session.config),
        empty_since: session.emptySince,
        created_at: session.createdAt,
        started_at: session.startedAt,
        finished_at: session.finishedAt,
      });
  }

  public getSessionRow(id: string): SessionDbRecord | null {
    const row = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
    return row ? this.mapSessionRow(row) : null;
  }

  public getSessionByCode(code: string): SessionDbRecord | null {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return null;
    const row = this.db
      .prepare('SELECT * FROM sessions WHERE UPPER(code) = ?')
      .get(normalized) as SessionRow | undefined;
    return row ? this.mapSessionRow(row) : null;
  }

  public listSessions(statusFilter?: SessionStatus | SessionStatus[]): SessionDbRecord[] {
    if (!statusFilter) {
      const rows = this.db
        .prepare('SELECT * FROM sessions ORDER BY created_at DESC')
        .all() as SessionRow[];
      return rows.map((r) => this.mapSessionRow(r));
    }

    const statuses = Array.isArray(statusFilter) ? statusFilter : [statusFilter];
    if (statuses.length === 0) return [];
    const placeholders = statuses.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT * FROM sessions WHERE status IN (${placeholders}) ORDER BY created_at DESC`)
      .all(...statuses) as SessionRow[];
    return rows.map((r) => this.mapSessionRow(r));
  }

  public deleteSession(id: string): boolean {
    const info = this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return info.changes > 0;
  }

  public expireSessionCode(id: string): void {
    this.db.prepare('UPDATE sessions SET code = NULL WHERE id = ?').run(id);
  }

  public setSessionEmptySince(id: string, emptySince: number | null): void {
    this.db.prepare('UPDATE sessions SET empty_since = ? WHERE id = ?').run(emptySince, id);
  }

  public upsertSessionPlayer(player: SessionPlayerDbRecord): void {
    this.db
      .prepare(`
        INSERT INTO session_players
          (session_id, telegram_id, username, first_name, avatar_url, score, meme_buddy_received, reactions_received, album_status, album_error, joined_at)
        VALUES
          (@session_id, @telegram_id, @username, @first_name, @avatar_url, @score, @meme_buddy_received, @reactions_received, @album_status, @album_error, @joined_at)
        ON CONFLICT(session_id, telegram_id) DO UPDATE SET
          username = excluded.username,
          first_name = excluded.first_name,
          avatar_url = excluded.avatar_url,
          score = excluded.score,
          meme_buddy_received = excluded.meme_buddy_received,
          reactions_received = excluded.reactions_received,
          album_status = excluded.album_status,
          album_error = excluded.album_error
      `)
      .run({
        session_id: player.sessionId,
        telegram_id: player.telegramId,
        username: player.username,
        first_name: player.firstName,
        avatar_url: player.avatarUrl,
        score: player.score,
        meme_buddy_received: player.memeBuddyReceived,
        reactions_received: player.reactionsReceived,
        album_status: player.albumStatus,
        album_error: player.albumError,
        joined_at: player.joinedAt,
      });
  }

  public deleteSessionPlayer(sessionId: string, telegramId: string): void {
    this.db
      .prepare('DELETE FROM session_players WHERE session_id = ? AND telegram_id = ?')
      .run(sessionId, telegramId);
  }

  public getSessionPlayers(sessionId: string): SessionPlayerDbRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM session_players WHERE session_id = ? ORDER BY joined_at ASC')
      .all(sessionId) as SessionPlayerRow[];
    return rows.map((r) => this.mapSessionPlayerRow(r));
  }

  public updatePlayerAlbumStatus(
    sessionId: string,
    telegramId: string,
    status: AlbumDeliveryStatus,
    error: string | null = null,
  ): void {
    this.db
      .prepare(
        'UPDATE session_players SET album_status = ?, album_error = ? WHERE session_id = ? AND telegram_id = ?',
      )
      .run(status, error, sessionId, telegramId);
  }

  public upsertSessionMeme(meme: SessionMemeDbRecord): void {
    this.db
      .prepare(`
        INSERT INTO session_memes
          (id, session_id, round_number, author_telegram_id, author_name, template_id, template_name, template_filename, template_boxes_json, topic_text, captions_json, rendered_path, score, upvote_count, meh_count, downvote_count, buddy_count, reactions_json, created_at)
        VALUES
          (@id, @session_id, @round_number, @author_telegram_id, @author_name, @template_id, @template_name, @template_filename, @template_boxes_json, @topic_text, @captions_json, @rendered_path, @score, @upvote_count, @meh_count, @downvote_count, @buddy_count, @reactions_json, @created_at)
        ON CONFLICT(id) DO UPDATE SET
          rendered_path = excluded.rendered_path,
          score = excluded.score,
          upvote_count = excluded.upvote_count,
          meh_count = excluded.meh_count,
          downvote_count = excluded.downvote_count,
          buddy_count = excluded.buddy_count,
          reactions_json = excluded.reactions_json
      `)
      .run({
        id: meme.id,
        session_id: meme.sessionId,
        round_number: meme.roundNumber,
        author_telegram_id: meme.authorTelegramId,
        author_name: meme.authorName,
        template_id: meme.templateId,
        template_name: meme.templateName,
        template_filename: meme.templateFilename,
        template_boxes_json: JSON.stringify(meme.templateBoxes),
        topic_text: meme.topicText,
        captions_json: JSON.stringify(meme.captions),
        rendered_path: meme.renderedPath,
        score: meme.score,
        upvote_count: meme.upvoteCount,
        meh_count: meme.mehCount,
        downvote_count: meme.downvoteCount,
        buddy_count: meme.buddyCount,
        reactions_json: JSON.stringify(meme.reactions),
        created_at: meme.createdAt,
      });
  }

  public getSessionMemes(sessionId: string): SessionMemeRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM session_memes WHERE session_id = ? ORDER BY round_number ASC, created_at ASC')
      .all(sessionId) as SessionMemeRow[];
    return rows.map((r) => this.mapSessionMemeRow(r));
  }

  public listPlayerHistory(
    telegramId: string,
    page = 1,
    pageSize = 10,
  ): { items: PlayerHistoryItem[]; total: number; page: number; pageSize: number } {
    const safePage = Math.max(1, Math.floor(page));
    const safePageSize = Math.max(1, Math.min(50, Math.floor(pageSize)));
    const offset = (safePage - 1) * safePageSize;

    const total = (
      this.db
        .prepare(`
          SELECT COUNT(*) as cnt
          FROM sessions s
          INNER JOIN session_players sp ON sp.session_id = s.id
          WHERE sp.telegram_id = ? AND s.status = 'finished'
        `)
        .get(telegramId) as { cnt: number }
    ).cnt;

    const rows = this.db
      .prepare(`
        SELECT
          s.id as session_id,
          s.mode,
          s.status,
          s.host_name,
          s.config_json,
          s.created_at,
          s.started_at,
          s.finished_at,
          sp.score,
          sp.meme_buddy_received,
          sp.reactions_received,
          sp.album_status,
          (SELECT COUNT(*) FROM session_players p2 WHERE p2.session_id = s.id) as player_count,
          (SELECT COUNT(*) FROM session_memes m2 WHERE m2.session_id = s.id) as meme_count
        FROM sessions s
        INNER JOIN session_players sp ON sp.session_id = s.id
        WHERE sp.telegram_id = ? AND s.status = 'finished'
        ORDER BY COALESCE(s.finished_at, s.created_at) DESC
        LIMIT ? OFFSET ?
      `)
      .all(telegramId, safePageSize, offset) as Array<{
      session_id: string;
      mode: string;
      status: string;
      host_name: string;
      config_json: string;
      created_at: number;
      started_at: number | null;
      finished_at: number | null;
      score: number;
      meme_buddy_received: number;
      reactions_received: number;
      album_status: string;
      player_count: number;
      meme_count: number;
    }>;

    const items: PlayerHistoryItem[] = rows.map((row) => {
      const config = safeJsonParse<SessionConfig>(row.config_json, {
        mode: row.mode as GameMode,
        rounds: 3,
        createSeconds: 60,
        voteSeconds: 25,
        sfwFilter: true,
      });

      const players = this.getSessionPlayers(row.session_id);
      const sorted = [...players].sort((a, b) => {
        if (row.mode === 'relaxed') {
          if (b.reactionsReceived !== a.reactionsReceived) {
            return b.reactionsReceived - a.reactionsReceived;
          }
          return a.firstName.localeCompare(b.firstName);
        }
        if (b.score !== a.score) return b.score - a.score;
        return b.memeBuddyReceived - a.memeBuddyReceived;
      });
      const rankIndex = sorted.findIndex((p) => p.telegramId === telegramId);

      return {
        sessionId: row.session_id,
        mode: row.mode as GameMode,
        status: row.status as SessionStatus,
        hostName: row.host_name,
        rounds: config.rounds,
        score: row.score,
        memeBuddyReceived: row.meme_buddy_received,
        reactionsReceived: row.reactions_received,
        albumStatus: row.album_status as AlbumDeliveryStatus,
        playerCount: row.player_count,
        memeCount: row.meme_count,
        createdAt: row.created_at,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
        rank: rankIndex >= 0 ? rankIndex + 1 : players.length,
      };
    });

    return {
      items,
      total,
      page: safePage,
      pageSize: safePageSize,
    };
  }

  public getStats(): DbStats {
    const templatesCount = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM templates').get() as { cnt: number }
    ).cnt;
    const enabledTemplatesCount = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM templates WHERE enabled = 1').get() as {
        cnt: number;
      }
    ).cnt;
    const topicsCount = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM topics').get() as { cnt: number }
    ).cnt;
    const activeSessionsCount = (
      this.db
        .prepare("SELECT COUNT(*) as cnt FROM sessions WHERE status != 'finished'")
        .get() as { cnt: number }
    ).cnt;
    const finishedSessionsCount = (
      this.db
        .prepare("SELECT COUNT(*) as cnt FROM sessions WHERE status = 'finished'")
        .get() as { cnt: number }
    ).cnt;
    const totalMemesCount = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM session_memes').get() as { cnt: number }
    ).cnt;

    return {
      templatesCount,
      enabledTemplatesCount,
      topicsCount,
      activeSessionsCount,
      finishedSessionsCount,
      totalMemesCount,
    };
  }

  public close(): void {
    this.db.close();
  }
}
