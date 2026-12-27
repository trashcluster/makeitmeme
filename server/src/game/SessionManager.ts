import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRenderedUrl,
  type AppDatabase,
  type SessionDbRecord,
} from '../db/database.js';
import { renderMemeToJpeg } from '../services/memeRenderer.js';
import { filterText } from '../services/profanityFilter.js';
import type {
  ActiveMemeDraft,
  AdminSessionSummary,
  AlbumDeliveryStatus,
  CaptionBox,
  GameMode,
  MemeTemplate,
  PlayerInfo,
  ReactionEmoji,
  RoundResultEntry,
  ScoreboardEntry,
  SessionConfig,
  SessionStateSnapshot,
  SessionStatus,
  VoteChoice,
  VotingShowcaseMeme,
} from '../types.js';

const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const JOIN_CODE_LENGTH = 6;
const MAX_CAPTION_LENGTH = 160;
const ROUND_RESULTS_DURATION_MS = 8_000;
const FINISHED_RETENTION_MS = 15 * 60 * 1000;
const SWEEPER_INTERVAL_MS = 15_000;

const VALID_MODES: readonly GameMode[] = ['normal', 'same_meme', 'topics', 'relaxed'];
const VALID_VOTES: readonly VoteChoice[] = ['upvote', 'meh', 'downvote'];
const VALID_REACTIONS: readonly ReactionEmoji[] = ['😂', '🔥', '💀', '👏', '❤️'];

const POINTS_UPVOTE = 100;
const POINTS_MEH = 0;
const POINTS_DOWNVOTE = -50;
const POINTS_BUDDY = 150;

export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  mode: 'normal',
  rounds: 3,
  createSeconds: 60,
  voteSeconds: 25,
  sfwFilter: true,
};

export interface PlayerIdentity {
  telegramId: string;
  username?: string | null;
  firstName: string;
  avatarUrl?: string | null;
}

export interface SessionEventPayload {
  type: 'reaction_burst' | 'kicked' | 'error' | 'info';
  [key: string]: unknown;
}

export interface ActiveSessionLookup {
  id: string;
  sessionId: string;
  code: string;
  status: SessionStatus;
  mode: GameMode;
  hostTelegramId: string;
  hostName: string;
  config: SessionConfig;
  playerCount: number;
  connectedCount: number;
}

export interface SessionManagerOptions {
  db: AppDatabase;
  rendersDir: string;
  templatesDir: string;
  emptySessionTtlMs?: number;
  fontsDir?: string;
  botUsernameGetter?: () => string | null;
  onSessionFinished?: (sessionId: string) => void | Promise<void>;
  onBroadcastState?: (sessionId: string) => void;
  onBroadcastEvent?: (sessionId: string, event: SessionEventPayload) => void;
  onPlayerKicked?: (sessionId: string, telegramId: string, reason?: string) => void;
}

interface InternalPlayer {
  telegramId: string;
  username: string | null;
  firstName: string;
  avatarUrl: string | null;
  connected: boolean;
  score: number;
  memeBuddyReceived: number;
  reactionsReceived: number;
  albumStatus: AlbumDeliveryStatus;
  albumError: string | null;
  joinedAt: number;
}

interface InternalDraft {
  template: MemeTemplate;
  captions: string[];
  submitted: boolean;
  swapsRemaining: number;
}

interface InternalRoundMeme {
  id: string;
  roundNumber: number;
  authorTelegramId: string;
  authorName: string;
  template: MemeTemplate;
  topicText: string | null;
  captions: string[];
  renderedPath: string | null;
  votes: Map<string, VoteChoice>;
  reactions: Record<string, number>;
  score: number;
  upvoteCount: number;
  mehCount: number;
  downvoteCount: number;
  buddyCount: number;
  createdAt: number;
}

interface InternalSession {
  id: string;
  code: string | null;
  hostTelegramId: string;
  hostName: string;
  status: SessionStatus;
  config: SessionConfig;
  currentRound: number;
  topicText: string | null;
  usedTopicIds: Set<string>;
  phaseEndsAt: number | null;
  emptySince: number | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  soloMode: boolean;
  players: Map<string, InternalPlayer>;
  drafts: Map<string, InternalDraft>;
  roundMemes: InternalRoundMeme[];
  allMemes: InternalRoundMeme[];
  buddyByVoter: Map<string, string>;
  votingIndex: number;
  roundResults: RoundResultEntry[];
  timer: NodeJS.Timeout | null;
  transitioning: boolean;
  roundScored: boolean;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function templateImageUrl(filename: string): string {
  return `/api/templates/image/${encodeURIComponent(filename)}`;
}

function totalReactions(reactions: Record<string, number>): number {
  let sum = 0;
  for (const value of Object.values(reactions)) {
    sum += Number(value) || 0;
  }
  return sum;
}

function sanitizeCaption(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, MAX_CAPTION_LENGTH);
}

function clampInt(value: unknown, min: number, max: number, label: string): number {
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}`);
  }
  return num;
}

function safeRemoveDir(dirPath: string, baseDir: string): void {
  const resolvedTarget = path.resolve(dirPath);
  const resolvedBase = path.resolve(baseDir);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return;
  }
  if (fs.existsSync(resolvedTarget)) {
    try {
      fs.rmSync(resolvedTarget, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

export class SessionManager {
  private readonly db: AppDatabase;
  private readonly rendersDir: string;
  private readonly templatesDir: string;
  private readonly emptySessionTtlMs: number;
  private readonly fontsDir?: string;
  private readonly botUsernameGetter?: () => string | null;
  private readonly onSessionFinished?: (sessionId: string) => void | Promise<void>;
  private readonly onBroadcastState?: (sessionId: string) => void;
  private readonly onBroadcastEvent?: (sessionId: string, event: SessionEventPayload) => void;
  private readonly onPlayerKicked?: (sessionId: string, telegramId: string, reason?: string) => void;

  private readonly sessions = new Map<string, InternalSession>();
  private sweeperTimer: NodeJS.Timeout | null = null;

  constructor(options: SessionManagerOptions) {
    this.db = options.db;
    this.rendersDir = options.rendersDir;
    this.templatesDir = options.templatesDir;
    this.emptySessionTtlMs = options.emptySessionTtlMs ?? 5 * 60 * 1000;
    this.fontsDir = options.fontsDir;
    this.botUsernameGetter = options.botUsernameGetter;
    this.onSessionFinished = options.onSessionFinished;
    this.onBroadcastState = options.onBroadcastState;
    this.onBroadcastEvent = options.onBroadcastEvent;
    this.onPlayerKicked = options.onPlayerKicked;

    fs.mkdirSync(this.rendersDir, { recursive: true });
    this.markStaleDbSessionsOnBoot();
  }

  private markStaleDbSessionsOnBoot(): void {
    const now = Date.now();
    const unfinished = this.db.listSessions(['lobby', 'creating', 'voting', 'round_results']);
    for (const row of unfinished) {
      if (row.emptySince === null) {
        this.db.setSessionEmptySince(row.id, now);
      }
      const players = new Map<string, InternalPlayer>();
      for (const p of this.db.getSessionPlayers(row.id)) {
        players.set(p.telegramId, {
          telegramId: p.telegramId,
          username: p.username,
          firstName: p.firstName,
          avatarUrl: p.avatarUrl,
          connected: false,
          score: p.score,
          memeBuddyReceived: p.memeBuddyReceived,
          reactionsReceived: p.reactionsReceived,
          albumStatus: p.albumStatus,
          albumError: p.albumError,
          joinedAt: p.joinedAt,
        });
      }
      this.sessions.set(row.id, {
        id: row.id,
        code: row.code,
        hostTelegramId: row.hostTelegramId,
        hostName: row.hostName,
        status: row.status,
        config: { ...DEFAULT_SESSION_CONFIG, ...row.config },
        currentRound: 0,
        topicText: null,
        usedTopicIds: new Set(),
        phaseEndsAt: null,
        emptySince: row.emptySince ?? now,
        createdAt: row.createdAt,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
        soloMode: players.size === 1,
        players,
        drafts: new Map(),
        roundMemes: [],
        allMemes: [],
        buddyByVoter: new Map(),
        votingIndex: 0,
        roundResults: [],
        timer: null,
        transitioning: false,
        roundScored: false,
      });
    }
  }

  public startSweeper(): void {
    if (this.sweeperTimer) return;
    this.sweeperTimer = setInterval(() => {
      this.sweepEmptySessions(Date.now());
    }, SWEEPER_INTERVAL_MS);
    this.sweeperTimer.unref?.();
  }

  public stop(): void {
    if (this.sweeperTimer) {
      clearInterval(this.sweeperTimer);
      this.sweeperTimer = null;
    }
    for (const session of this.sessions.values()) {
      this.clearSessionTimer(session);
    }
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      let code = '';
      for (let i = 0; i < JOIN_CODE_LENGTH; i += 1) {
        code += JOIN_CODE_ALPHABET[crypto.randomInt(0, JOIN_CODE_ALPHABET.length)];
      }
      let collision = false;
      for (const s of this.sessions.values()) {
        if (s.status !== 'finished' && s.code && s.code.toUpperCase() === code) {
          collision = true;
          break;
        }
      }
      if (!collision && !this.db.getSessionByCode(code)) {
        return code;
      }
    }
    throw new Error('Failed to generate unique session join code');
  }

  private clearSessionTimer(session: InternalSession): void {
    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = null;
    }
  }

  private schedulePhase(session: InternalSession, durationMs: number, handler: () => void | Promise<void>): void {
    this.clearSessionTimer(session);
    const safeMs = Math.max(50, durationMs);
    session.phaseEndsAt = Date.now() + safeMs;
    session.timer = setTimeout(() => {
      session.timer = null;
      if (!this.sessions.has(session.id)) return;
      Promise.resolve(handler()).catch((err) => {
        console.error(`[SessionManager] timer handler failed for session ${session.id}:`, err);
      });
    }, safeMs);
    session.timer.unref?.();
  }

  private persistSession(session: InternalSession): void {
    const record: SessionDbRecord = {
      id: session.id,
      code: session.status === 'finished' ? null : session.code,
      hostTelegramId: session.hostTelegramId,
      hostName: session.hostName,
      mode: session.config.mode,
      status: session.status,
      config: session.config,
      emptySince: session.emptySince,
      createdAt: session.createdAt,
      startedAt: session.startedAt,
      finishedAt: session.finishedAt,
    };
    this.db.upsertSession(record);
  }

  private persistPlayer(sessionId: string, player: InternalPlayer): void {
    this.db.upsertSessionPlayer({
      sessionId,
      telegramId: player.telegramId,
      username: player.username,
      firstName: player.firstName,
      avatarUrl: player.avatarUrl,
      score: player.score,
      memeBuddyReceived: player.memeBuddyReceived,
      reactionsReceived: player.reactionsReceived,
      albumStatus: player.albumStatus,
      albumError: player.albumError,
      joinedAt: player.joinedAt,
    });
  }

  private persistMeme(sessionId: string, meme: InternalRoundMeme): void {
    this.db.upsertSessionMeme({
      id: meme.id,
      sessionId,
      roundNumber: meme.roundNumber,
      authorTelegramId: meme.authorTelegramId,
      authorName: meme.authorName,
      templateId: meme.template.id,
      templateName: meme.template.name,
      templateFilename: meme.template.filename,
      templateBoxes: meme.template.boxes,
      topicText: meme.topicText,
      captions: meme.captions,
      renderedPath: meme.renderedPath,
      score: meme.score,
      upvoteCount: meme.upvoteCount,
      mehCount: meme.mehCount,
      downvoteCount: meme.downvoteCount,
      buddyCount: meme.buddyCount,
      reactions: meme.reactions,
      createdAt: meme.createdAt,
    });
  }

  private broadcastState(sessionId: string): void {
    this.onBroadcastState?.(sessionId);
  }

  private broadcastEvent(sessionId: string, event: SessionEventPayload): void {
    this.onBroadcastEvent?.(sessionId, event);
  }

  private requireSession(sessionId: string): InternalSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error('Session not found');
    }
    return session;
  }

  private countConnected(session: InternalSession): number {
    let count = 0;
    for (const p of session.players.values()) {
      if (p.connected) count += 1;
    }
    return count;
  }

  private applyProfanityFilterIfEnabled(session: InternalSession, captions: string[]): string[] {
    if (!session.config.sfwFilter) {
      return captions;
    }
    const settings = this.db.getSettings();
    if (!settings.profanityEnabled || settings.profanityWords.length === 0) {
      return captions;
    }
    return captions.map((text) => filterText(text, settings.profanityWords, true));
  }

  public createSession(host: PlayerIdentity): { sessionId: string; code: string } {
    const now = Date.now();
    const sessionId = `ses_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const code = this.generateUniqueCode();
    const hostPlayer: InternalPlayer = {
      telegramId: host.telegramId,
      username: host.username ?? null,
      firstName: host.firstName,
      avatarUrl: host.avatarUrl ?? null,
      connected: false,
      score: 0,
      memeBuddyReceived: 0,
      reactionsReceived: 0,
      albumStatus: 'pending',
      albumError: null,
      joinedAt: now,
    };

    const session: InternalSession = {
      id: sessionId,
      code,
      hostTelegramId: host.telegramId,
      hostName: host.firstName,
      status: 'lobby',
      config: { ...DEFAULT_SESSION_CONFIG },
      currentRound: 0,
      topicText: null,
      usedTopicIds: new Set(),
      phaseEndsAt: null,
      emptySince: now,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      soloMode: true,
      players: new Map([[host.telegramId, hostPlayer]]),
      drafts: new Map(),
      roundMemes: [],
      allMemes: [],
      buddyByVoter: new Map(),
      votingIndex: 0,
      roundResults: [],
      timer: null,
      transitioning: false,
      roundScored: false,
    };

    this.sessions.set(sessionId, session);
    this.persistSession(session);
    this.persistPlayer(sessionId, hostPlayer);

    return { sessionId, code };
  }

  public getActiveSessionByCode(code: string): ActiveSessionLookup | null {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return null;

    for (const session of this.sessions.values()) {
      if (session.status !== 'finished' && session.code && session.code.toUpperCase() === normalized) {
        return {
          id: session.id,
          sessionId: session.id,
          code: session.code,
          status: session.status,
          mode: session.config.mode,
          hostTelegramId: session.hostTelegramId,
          hostName: session.hostName,
          config: { ...session.config },
          playerCount: session.players.size,
          connectedCount: this.countConnected(session),
        };
      }
    }

    return null;
  }

  public hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId) || this.db.getSessionRow(sessionId) !== null;
  }

  public connectPlayer(sessionId: string, user: PlayerIdentity): SessionStateSnapshot {
    const session = this.sessions.get(sessionId);
    if (!session) {
      // Check if evicted finished session exists in DB for podium viewing
      const dbSnap = this.buildFinishedSnapshotFromDb(sessionId, user.telegramId);
      if (dbSnap) {
        return dbSnap;
      }
      throw new Error('Session not found or expired');
    }

    const existing = session.players.get(user.telegramId);
    if (!existing) {
      if (session.status !== 'lobby') {
        throw new Error('Game has already started; only existing players can reconnect');
      }
      const newPlayer: InternalPlayer = {
        telegramId: user.telegramId,
        username: user.username ?? null,
        firstName: user.firstName,
        avatarUrl: user.avatarUrl ?? null,
        connected: true,
        score: 0,
        memeBuddyReceived: 0,
        reactionsReceived: 0,
        albumStatus: 'pending',
        albumError: null,
        joinedAt: Date.now(),
      };
      session.players.set(user.telegramId, newPlayer);
      this.persistPlayer(sessionId, newPlayer);
    } else {
      existing.username = user.username ?? existing.username;
      existing.firstName = user.firstName || existing.firstName;
      existing.avatarUrl = user.avatarUrl ?? existing.avatarUrl;
      existing.connected = true;
      if (existing.telegramId === session.hostTelegramId) {
        session.hostName = existing.firstName;
      }
      this.persistPlayer(sessionId, existing);
    }

    if (session.status !== 'finished') {
      session.emptySince = null;
      this.persistSession(session);
    }

    this.broadcastState(sessionId);
    return this.buildSnapshot(session, user.telegramId);
  }

  public disconnectPlayer(sessionId: string, telegramId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const player = session.players.get(telegramId);
    if (!player) return;

    player.connected = false;
    if (this.countConnected(session) === 0 && session.status !== 'finished') {
      session.emptySince = Date.now();
      this.persistSession(session);
    }
    this.broadcastState(sessionId);
  }

  public sweepEmptySessions(now: number = Date.now()): string[] {
    const deletedIds: string[] = [];

    for (const [id, session] of Array.from(this.sessions.entries())) {
      if (session.status === 'finished') {
        const finishedAt = session.finishedAt ?? session.createdAt;
        if (now - finishedAt >= FINISHED_RETENTION_MS) {
          this.clearSessionTimer(session);
          this.sessions.delete(id);
        }
        continue;
      }

      if (session.emptySince !== null && now - session.emptySince >= this.emptySessionTtlMs) {
        this.clearSessionTimer(session);
        this.sessions.delete(id);
        this.db.deleteSession(id);
        safeRemoveDir(path.join(this.rendersDir, id), this.rendersDir);
        deletedIds.push(id);
      }
    }

    return deletedIds;
  }

  public updateConfig(
    sessionId: string,
    actorId: string,
    patch: Partial<SessionConfig>,
  ): SessionStateSnapshot {
    const session = this.requireSession(sessionId);
    if (session.status !== 'lobby') {
      throw new Error('Cannot change settings after the game has started');
    }
    if (session.hostTelegramId !== actorId) {
      throw new Error('Only the host can update session settings');
    }

    const next: SessionConfig = { ...session.config };
    if (patch.mode !== undefined) {
      if (!VALID_MODES.includes(patch.mode)) {
        throw new Error(`Invalid game mode: ${String(patch.mode)}`);
      }
      next.mode = patch.mode;
    }
    if (patch.rounds !== undefined) {
      next.rounds = clampInt(patch.rounds, 1, 8, 'rounds');
    }
    if (patch.createSeconds !== undefined) {
      next.createSeconds = clampInt(patch.createSeconds, 20, 180, 'createSeconds');
    }
    if (patch.voteSeconds !== undefined) {
      next.voteSeconds = clampInt(patch.voteSeconds, 10, 60, 'voteSeconds');
    }
    if (patch.sfwFilter !== undefined) {
      next.sfwFilter = Boolean(patch.sfwFilter);
    }

    session.config = next;
    this.persistSession(session);
    this.broadcastState(sessionId);
    return this.buildSnapshot(session, actorId);
  }

  public kickPlayer(sessionId: string, actorId: string, targetTelegramId: string): void {
    const session = this.requireSession(sessionId);
    if (session.status !== 'lobby') {
      throw new Error('Players can only be kicked in the lobby');
    }
    if (session.hostTelegramId !== actorId) {
      throw new Error('Only the host can kick players');
    }
    if (targetTelegramId === actorId) {
      throw new Error('Host cannot kick themselves');
    }
    const target = session.players.get(targetTelegramId);
    if (!target) {
      throw new Error('Player not found in session');
    }

    session.players.delete(targetTelegramId);
    this.db.deleteSessionPlayer(sessionId, targetTelegramId);
    this.broadcastEvent(sessionId, {
      type: 'kicked',
      targetTelegramId,
      reason: 'Removed by host',
    });
    this.onPlayerKicked?.(sessionId, targetTelegramId, 'Removed by host');
    this.broadcastState(sessionId);
  }

  public startGame(sessionId: string, actorId: string): SessionStateSnapshot {
    const session = this.requireSession(sessionId);
    if (session.status !== 'lobby') {
      throw new Error('Game has already started');
    }
    if (session.hostTelegramId !== actorId) {
      throw new Error('Only the host can start the game');
    }
    if (session.players.size < 1) {
      throw new Error('At least 1 player is required to start');
    }

    const enabledTemplates = this.db.listTemplates(true);
    if (enabledTemplates.length === 0) {
      throw new Error('No enabled meme templates available');
    }

    session.soloMode = session.players.size === 1;
    session.startedAt = Date.now();
    session.currentRound = 0;
    this.startNextRound(session, enabledTemplates);
    return this.buildSnapshot(session, actorId);
  }

  private pickRoundTopic(session: InternalSession): string | null {
    if (session.config.mode !== 'topics') {
      return null;
    }
    const enabledTopics = this.db.listTopics(true);
    if (enabledTopics.length === 0) {
      return null;
    }

    let available = enabledTopics.filter((t) => !session.usedTopicIds.has(t.id));
    if (available.length === 0) {
      session.usedTopicIds.clear();
      available = enabledTopics;
    }

    const chosen = available[crypto.randomInt(0, available.length)];
    session.usedTopicIds.add(chosen.id);
    return chosen.text;
  }

  private startNextRound(session: InternalSession, preloadedTemplates?: MemeTemplate[]): void {
    const enabledTemplates = preloadedTemplates ?? this.db.listTemplates(true);
    if (enabledTemplates.length === 0) {
      throw new Error('No enabled meme templates available');
    }

    session.currentRound += 1;
    session.status = 'creating';
    session.roundMemes = [];
    session.roundResults = [];
    session.buddyByVoter.clear();
    session.votingIndex = 0;
    session.roundScored = false;
    session.drafts.clear();
    session.topicText = this.pickRoundTopic(session);

    const mode = session.config.mode;
    const shuffledTemplates = shuffle(enabledTemplates);
    const playerList = Array.from(session.players.values());

    if (mode === 'same_meme') {
      const sharedTemplate = shuffledTemplates[0];
      for (const p of playerList) {
        session.drafts.set(p.telegramId, {
          template: sharedTemplate,
          captions: sharedTemplate.boxes.map(() => ''),
          submitted: false,
          swapsRemaining: 0,
        });
      }
    } else {
      for (let i = 0; i < playerList.length; i += 1) {
        const p = playerList[i];
        const tpl = shuffledTemplates[i % shuffledTemplates.length];
        session.drafts.set(p.telegramId, {
          template: tpl,
          captions: tpl.boxes.map(() => ''),
          submitted: false,
          swapsRemaining: 2,
        });
      }
    }

    const createSeconds =
      mode === 'relaxed'
        ? Math.max(session.config.createSeconds, 90)
        : session.config.createSeconds;

    this.persistSession(session);
    this.schedulePhase(session, createSeconds * 1000, () => this.enterVotingPhase(session));
    this.broadcastState(session.id);
  }

  public swapTemplate(sessionId: string, telegramId: string): SessionStateSnapshot {
    const session = this.requireSession(sessionId);
    if (session.status !== 'creating') {
      throw new Error('Templates can only be swapped during creation');
    }
    if (session.config.mode === 'same_meme') {
      throw new Error('Template swapping is disabled in Same Meme mode');
    }
    const draft = session.drafts.get(telegramId);
    if (!draft) {
      throw new Error('No active draft found');
    }
    if (draft.swapsRemaining <= 0) {
      throw new Error('No swaps remaining this round');
    }

    const enabledTemplates = this.db.listTemplates(true);
    const candidates = enabledTemplates.filter((t) => t.id !== draft.template.id);
    if (candidates.length === 0) {
      throw new Error('No other enabled templates available to swap');
    }

    const chosen = candidates[crypto.randomInt(0, candidates.length)];
    draft.template = chosen;
    draft.captions = chosen.boxes.map(() => '');
    draft.submitted = false;
    draft.swapsRemaining -= 1;

    this.broadcastState(sessionId);
    return this.buildSnapshot(session, telegramId);
  }

  public updateDraft(sessionId: string, telegramId: string, captions: string[]): void {
    const session = this.requireSession(sessionId);
    if (session.status !== 'creating') {
      return;
    }
    const draft = session.drafts.get(telegramId);
    if (!draft) {
      throw new Error('No active draft found');
    }

    const clipped = draft.template.boxes.map((_, idx) => sanitizeCaption(captions[idx] ?? ''));
    draft.captions = clipped;
  }

  public async submitMeme(
    sessionId: string,
    telegramId: string,
    captions?: string[],
  ): Promise<SessionStateSnapshot> {
    const session = this.requireSession(sessionId);
    if (session.status !== 'creating') {
      throw new Error('Cannot submit meme outside the creation phase');
    }
    const draft = session.drafts.get(telegramId);
    if (!draft) {
      throw new Error('No active draft found');
    }

    const rawCaptions =
      captions !== undefined
        ? draft.template.boxes.map((_, idx) => sanitizeCaption(captions[idx] ?? ''))
        : draft.captions;

    draft.captions = this.applyProfanityFilterIfEnabled(session, rawCaptions);
    draft.submitted = true;

    const connectedPlayers = Array.from(session.players.values()).filter((p) => p.connected);
    const allConnectedSubmitted =
      connectedPlayers.length > 0 &&
      connectedPlayers.every((p) => session.drafts.get(p.telegramId)?.submitted === true);

    if (allConnectedSubmitted) {
      await this.enterVotingPhase(session);
    } else {
      this.broadcastState(sessionId);
    }

    return this.buildSnapshot(session, telegramId);
  }

  public async advanceToVotingForTest(sessionId: string): Promise<void> {
    const session = this.requireSession(sessionId);
    await this.enterVotingPhase(session);
  }

  private async enterVotingPhase(session: InternalSession): Promise<void> {
    if (session.transitioning || session.status !== 'creating') {
      return;
    }
    session.transitioning = true;
    this.clearSessionTimer(session);

    try {
      const roundDir = path.join(this.rendersDir, session.id);
      fs.mkdirSync(roundDir, { recursive: true });

      const createdMemes: InternalRoundMeme[] = [];
      const now = Date.now();

      for (const player of session.players.values()) {
        const draft = session.drafts.get(player.telegramId);
        if (!draft) continue;

        const hasText = draft.captions.some((c) => c.trim().length > 0);
        if (!draft.submitted && !hasText) {
          continue;
        }

        const filteredCaptions = draft.submitted
          ? draft.captions
          : this.applyProfanityFilterIfEnabled(session, draft.captions);

        const memeId = `mem_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const templateImagePath = path.join(this.templatesDir, path.basename(draft.template.filename));
        const outputPath = path.join(roundDir, `${memeId}.jpg`);

        let renderedPath: string | null = null;
        try {
          if (fs.existsSync(templateImagePath)) {
            await renderMemeToJpeg({
              templateImagePath,
              boxes: draft.template.boxes,
              captions: filteredCaptions,
              outputPath,
              quality: 85,
              fontsDir: this.fontsDir,
            });
            renderedPath = outputPath;
          }
        } catch (err) {
          console.warn(`[SessionManager] Failed to render meme ${memeId}:`, err);
          renderedPath = null;
        }

        const meme: InternalRoundMeme = {
          id: memeId,
          roundNumber: session.currentRound,
          authorTelegramId: player.telegramId,
          authorName: player.firstName,
          template: draft.template,
          topicText: session.topicText,
          captions: filteredCaptions,
          renderedPath,
          votes: new Map(),
          reactions: {},
          score: 0,
          upvoteCount: 0,
          mehCount: 0,
          downvoteCount: 0,
          buddyCount: 0,
          createdAt: now,
        };

        createdMemes.push(meme);
      }

      // Guard if session was deleted or force-finished while awaiting canvas rendering
      const currentSession = this.sessions.get(session.id);
      if (!currentSession || currentSession.status !== 'creating') {
        return;
      }

      session.roundMemes = shuffle(createdMemes);
      for (const meme of session.roundMemes) {
        session.allMemes.push(meme);
        this.persistMeme(session.id, meme);
      }

      if (session.roundMemes.length === 0) {
        this.enterRoundResults(session);
        return;
      }

      session.status = 'voting';
      session.votingIndex = 0;
      this.persistSession(session);
      this.schedulePhase(session, session.config.voteSeconds * 1000, () =>
        this.advanceVotingShowcase(session),
      );
      this.broadcastState(session.id);
    } finally {
      session.transitioning = false;
    }
  }

  private advanceVotingShowcase(session: InternalSession): void {
    if (session.status !== 'voting') return;
    if (session.votingIndex + 1 < session.roundMemes.length) {
      session.votingIndex += 1;
      this.schedulePhase(session, session.config.voteSeconds * 1000, () =>
        this.advanceVotingShowcase(session),
      );
      this.broadcastState(session.id);
    } else {
      this.enterRoundResults(session);
    }
  }

  public castVote(
    sessionId: string,
    telegramId: string,
    memeId: string,
    choice: VoteChoice,
  ): SessionStateSnapshot {
    const session = this.requireSession(sessionId);
    if (session.status !== 'voting') {
      throw new Error('Voting is not active');
    }
    if (session.config.mode === 'relaxed') {
      throw new Error('Voting is disabled in Relaxed mode');
    }
    if (!VALID_VOTES.includes(choice)) {
      throw new Error(`Invalid vote choice: ${String(choice)}`);
    }
    if (!session.players.has(telegramId)) {
      throw new Error('Player is not in this session');
    }

    const activeMeme = session.roundMemes[session.votingIndex];
    if (!activeMeme || activeMeme.id !== memeId) {
      throw new Error('This meme is not currently open for voting');
    }
    if (activeMeme.authorTelegramId === telegramId) {
      throw new Error('You cannot vote on your own meme');
    }

    activeMeme.votes.set(telegramId, choice);

    const eligibleConnectedVoters = Array.from(session.players.values()).filter(
      (p) => p.connected && p.telegramId !== activeMeme.authorTelegramId,
    );
    const allVoted =
      eligibleConnectedVoters.length > 0 &&
      eligibleConnectedVoters.every((p) => activeMeme.votes.has(p.telegramId));

    if (allVoted) {
      this.advanceVotingShowcase(session);
    } else {
      this.broadcastState(sessionId);
    }

    return this.buildSnapshot(session, telegramId);
  }

  public toggleMemeBuddy(
    sessionId: string,
    telegramId: string,
    memeId: string,
  ): SessionStateSnapshot {
    const session = this.requireSession(sessionId);
    if (session.status !== 'voting') {
      throw new Error('Meme Buddy can only be awarded during voting');
    }
    if (session.config.mode === 'relaxed') {
      throw new Error('Meme Buddy is disabled in Relaxed mode');
    }
    if (!session.players.has(telegramId)) {
      throw new Error('Player is not in this session');
    }

    const targetMeme = session.roundMemes.find((m) => m.id === memeId);
    if (!targetMeme) {
      throw new Error('Meme not found in current round');
    }
    if (targetMeme.authorTelegramId === telegramId) {
      throw new Error('You cannot give Meme Buddy to your own meme');
    }

    const currentBuddyMemeId = session.buddyByVoter.get(telegramId);
    if (currentBuddyMemeId === memeId) {
      session.buddyByVoter.delete(telegramId);
    } else {
      session.buddyByVoter.set(telegramId, memeId);
    }

    this.broadcastState(sessionId);
    return this.buildSnapshot(session, telegramId);
  }

  public sendReaction(
    sessionId: string,
    telegramId: string,
    memeId: string,
    emoji: ReactionEmoji,
  ): void {
    const session = this.requireSession(sessionId);
    if (session.status !== 'voting' && session.status !== 'round_results') {
      throw new Error('Reactions are only available during voting or results');
    }
    if (!VALID_REACTIONS.includes(emoji)) {
      throw new Error(`Invalid reaction emoji: ${String(emoji)}`);
    }
    const player = session.players.get(telegramId);
    if (!player) {
      throw new Error('Player is not in this session');
    }

    const meme =
      session.roundMemes.find((m) => m.id === memeId) ??
      session.allMemes.find((m) => m.id === memeId);
    if (!meme) {
      throw new Error('Meme not found');
    }

    meme.reactions[emoji] = (meme.reactions[emoji] ?? 0) + 1;
    const author = session.players.get(meme.authorTelegramId);
    if (author) {
      author.reactionsReceived += 1;
      this.persistPlayer(sessionId, author);
    }
    this.persistMeme(sessionId, meme);

    // Refresh roundResults reaction snapshot if currently viewing round_results
    const resultEntry = session.roundResults.find((r) => r.memeId === meme.id);
    if (resultEntry) {
      resultEntry.reactions = { ...meme.reactions };
    }

    this.broadcastEvent(sessionId, {
      type: 'reaction_burst',
      memeId,
      emoji,
      fromName: player.firstName,
    });
    this.broadcastState(sessionId);
  }

  private scoreCurrentRound(session: InternalSession): void {
    if (session.roundScored) return;
    session.roundScored = true;

    const buddyCountsByMeme = new Map<string, number>();
    for (const memeId of session.buddyByVoter.values()) {
      buddyCountsByMeme.set(memeId, (buddyCountsByMeme.get(memeId) ?? 0) + 1);
    }

    const isRelaxed = session.config.mode === 'relaxed';

    for (const meme of session.roundMemes) {
      let upvoteCount = 0;
      let mehCount = 0;
      let downvoteCount = 0;

      for (const vote of meme.votes.values()) {
        if (vote === 'upvote') upvoteCount += 1;
        else if (vote === 'meh') mehCount += 1;
        else if (vote === 'downvote') downvoteCount += 1;
      }

      const buddyCount = isRelaxed ? 0 : (buddyCountsByMeme.get(meme.id) ?? 0);
      const memeScore = isRelaxed
        ? 0
        : upvoteCount * POINTS_UPVOTE +
          mehCount * POINTS_MEH +
          downvoteCount * POINTS_DOWNVOTE +
          buddyCount * POINTS_BUDDY;

      meme.upvoteCount = upvoteCount;
      meme.mehCount = mehCount;
      meme.downvoteCount = downvoteCount;
      meme.buddyCount = buddyCount;
      meme.score = memeScore;

      if (!isRelaxed) {
        const author = session.players.get(meme.authorTelegramId);
        if (author) {
          author.score += memeScore;
          author.memeBuddyReceived += buddyCount;
          this.persistPlayer(session.id, author);
        }
      }

      this.persistMeme(session.id, meme);
    }

    const results: RoundResultEntry[] = session.roundMemes.map((m) => this.toRoundResultEntry(session.id, m));
    results.sort((a, b) => {
      if (isRelaxed) {
        return totalReactions(b.reactions) - totalReactions(a.reactions);
      }
      if (b.score !== a.score) return b.score - a.score;
      return b.buddyCount - a.buddyCount;
    });
    session.roundResults = results;
  }

  private enterRoundResults(session: InternalSession): void {
    this.clearSessionTimer(session);
    this.scoreCurrentRound(session);

    session.status = 'round_results';
    this.persistSession(session);
    this.schedulePhase(session, ROUND_RESULTS_DURATION_MS, () => {
      if (session.currentRound < session.config.rounds) {
        this.startNextRound(session);
      } else {
        this.finishSession(session.id, 'completed');
      }
    });
    this.broadcastState(session.id);
  }

  public async skipPhase(sessionId: string, actorId: string): Promise<SessionStateSnapshot> {
    const session = this.requireSession(sessionId);
    if (session.hostTelegramId !== actorId) {
      throw new Error('Only the host can skip phases');
    }

    if (session.status === 'creating') {
      await this.enterVotingPhase(session);
    } else if (session.status === 'voting') {
      this.advanceVotingShowcase(session);
    } else if (session.status === 'round_results') {
      this.clearSessionTimer(session);
      if (session.currentRound < session.config.rounds) {
        this.startNextRound(session);
      } else {
        this.finishSession(session.id, 'completed');
      }
    }

    return this.buildSnapshot(session, actorId);
  }

  public finishSession(
    sessionId: string,
    _reason: 'completed' | 'force_finished' = 'completed',
  ): SessionStateSnapshot | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (session.status === 'finished') {
      return this.buildSnapshot(session, session.hostTelegramId);
    }

    if (session.status === 'voting' && !session.roundScored) {
      this.scoreCurrentRound(session);
    }

    this.clearSessionTimer(session);
    session.status = 'finished';
    session.finishedAt = Date.now();
    session.emptySince = null;
    session.phaseEndsAt = null;
    session.code = null;

    for (const player of session.players.values()) {
      this.persistPlayer(session.id, player);
    }
    for (const meme of session.allMemes) {
      this.persistMeme(session.id, meme);
    }

    this.persistSession(session);
    this.db.expireSessionCode(session.id);

    this.broadcastState(session.id);

    if (this.onSessionFinished) {
      Promise.resolve(this.onSessionFinished(session.id)).catch((err) => {
        console.error(`[SessionManager] onSessionFinished callback failed for ${session.id}:`, err);
      });
    }

    return this.buildSnapshot(session, session.hostTelegramId);
  }

  public forceFinishSession(sessionId: string): SessionStateSnapshot | null {
    return this.finishSession(sessionId, 'force_finished');
  }

  public deleteSessionAdmin(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (session) {
      this.clearSessionTimer(session);
      this.sessions.delete(sessionId);
    }
    const deleted = this.db.deleteSession(sessionId);
    safeRemoveDir(path.join(this.rendersDir, sessionId), this.rendersDir);
    return deleted || Boolean(session);
  }

  public updatePlayerAlbumStatus(
    sessionId: string,
    telegramId: string,
    status: AlbumDeliveryStatus,
    error: string | null = null,
  ): void {
    this.db.updatePlayerAlbumStatus(sessionId, telegramId, status, error);
    const session = this.sessions.get(sessionId);
    const player = session?.players.get(telegramId);
    if (player) {
      player.albumStatus = status;
      player.albumError = error;
      this.broadcastState(sessionId);
    }
  }

  public listActiveSummaries(): AdminSessionSummary[] {
    const summaries: AdminSessionSummary[] = [];
    for (const session of this.sessions.values()) {
      if (session.status === 'finished') continue;
      summaries.push({
        id: session.id,
        code: session.code ?? '',
        hostTelegramId: session.hostTelegramId,
        hostName: session.hostName,
        mode: session.config.mode,
        status: session.status,
        config: { ...session.config },
        emptySince: session.emptySince,
        expiresAt:
          session.emptySince !== null ? session.emptySince + this.emptySessionTtlMs : null,
        playerCount: session.players.size,
        connectedCount: this.countConnected(session),
        memeCount: session.allMemes.length,
        createdAt: session.createdAt,
        startedAt: session.startedAt,
        finishedAt: session.finishedAt,
      });
    }
    summaries.sort((a, b) => b.createdAt - a.createdAt);
    return summaries;
  }

  public getSessionPlayerIds(sessionId: string): string[] {
    const session = this.sessions.get(sessionId);
    if (!session) return [];
    return Array.from(session.players.keys());
  }

  public getSnapshotForPlayer(sessionId: string, telegramId: string): SessionStateSnapshot | null {
    const session = this.sessions.get(sessionId);
    if (session) {
      return this.buildSnapshot(session, telegramId);
    }
    return this.buildFinishedSnapshotFromDb(sessionId, telegramId);
  }

  private toRoundResultEntry(sessionId: string, meme: InternalRoundMeme): RoundResultEntry {
    return {
      memeId: meme.id,
      authorTelegramId: meme.authorTelegramId,
      authorName: meme.authorName,
      templateName: meme.template.name,
      templateImageUrl: templateImageUrl(meme.template.filename),
      boxes: meme.template.boxes,
      captions: [...meme.captions],
      renderedUrl: buildRenderedUrl(sessionId, meme.renderedPath),
      score: meme.score,
      upvoteCount: meme.upvoteCount,
      mehCount: meme.mehCount,
      downvoteCount: meme.downvoteCount,
      buddyCount: meme.buddyCount,
      reactions: { ...meme.reactions },
    };
  }

  private buildScoreboard(mode: GameMode, players: PlayerInfo[]): ScoreboardEntry[] {
    const isRelaxed = mode === 'relaxed';
    const sorted = [...players].sort((a, b) => {
      if (isRelaxed) {
        if (b.reactionsReceived !== a.reactionsReceived) {
          return b.reactionsReceived - a.reactionsReceived;
        }
        return a.firstName.localeCompare(b.firstName);
      }
      if (b.score !== a.score) return b.score - a.score;
      if (b.memeBuddyReceived !== a.memeBuddyReceived) {
        return b.memeBuddyReceived - a.memeBuddyReceived;
      }
      return a.firstName.localeCompare(b.firstName);
    });

    return sorted.map((p, idx) => ({
      rank: idx + 1,
      telegramId: p.telegramId,
      firstName: p.firstName,
      username: p.username,
      score: p.score,
      memeBuddyReceived: p.memeBuddyReceived,
      reactionsReceived: p.reactionsReceived,
      albumStatus: p.albumStatus,
    }));
  }

  private buildSnapshot(session: InternalSession, telegramId: string): SessionStateSnapshot {
    const players: PlayerInfo[] = Array.from(session.players.values())
      .map((p) => ({
        telegramId: p.telegramId,
        username: p.username,
        firstName: p.firstName,
        avatarUrl: p.avatarUrl,
        connected: p.connected,
        isHost: p.telegramId === session.hostTelegramId,
        score: p.score,
        memeBuddyReceived: p.memeBuddyReceived,
        reactionsReceived: p.reactionsReceived,
        albumStatus: p.albumStatus,
        albumError: p.albumError,
        joinedAt: p.joinedAt,
      }))
      .sort((a, b) => a.joinedAt - b.joinedAt);

    let submittedCount = 0;
    for (const draft of session.drafts.values()) {
      if (draft.submitted) submittedCount += 1;
    }

    let myDraft: ActiveMemeDraft | null = null;
    if (session.status === 'creating') {
      const draft = session.drafts.get(telegramId);
      if (draft) {
        myDraft = {
          template: {
            id: draft.template.id,
            name: draft.template.name,
            filename: draft.template.filename,
            imageUrl: templateImageUrl(draft.template.filename),
            width: draft.template.width,
            height: draft.template.height,
            boxes: draft.template.boxes,
          },
          captions: [...draft.captions],
          submitted: draft.submitted,
          swapsRemaining: draft.swapsRemaining,
        };
      }
    }

    let votingMeme: VotingShowcaseMeme | null = null;
    if (session.status === 'voting') {
      const current = session.roundMemes[session.votingIndex];
      if (current) {
        const isOwn = current.authorTelegramId === telegramId;
        const revealAuthor = isOwn || session.config.mode === 'relaxed';
        votingMeme = {
          id: current.id,
          roundNumber: current.roundNumber,
          templateName: current.template.name,
          templateImageUrl: templateImageUrl(current.template.filename),
          templateWidth: current.template.width,
          templateHeight: current.template.height,
          boxes: current.template.boxes,
          captions: [...current.captions],
          topicText: current.topicText,
          renderedUrl: buildRenderedUrl(session.id, current.renderedPath),
          isOwn,
          authorName: revealAuthor ? current.authorName : null,
          authorTelegramId: revealAuthor ? current.authorTelegramId : null,
          myVote: current.votes.get(telegramId) ?? null,
          myBuddy: session.buddyByVoter.get(telegramId) === current.id,
          reactions: { ...current.reactions },
        };
      }
    }

    const finalScoreboard =
      session.status === 'finished' ? this.buildScoreboard(session.config.mode, players) : [];

    const finalMemes =
      session.status === 'finished'
        ? session.allMemes
            .map((m) => this.toRoundResultEntry(session.id, m))
            .sort((a, b) => {
              if (session.config.mode === 'relaxed') {
                return totalReactions(b.reactions) - totalReactions(a.reactions);
              }
              return b.score - a.score;
            })
        : [];

    const viewer = session.players.get(telegramId);

    return {
      sessionId: session.id,
      code: session.code ?? '',
      status: session.status,
      hostTelegramId: session.hostTelegramId,
      config: { ...session.config },
      currentRound: session.currentRound,
      totalRounds: session.config.rounds,
      topicText: session.topicText,
      phaseEndsAt: session.phaseEndsAt,
      serverNow: Date.now(),
      emptySince: session.emptySince,
      players,
      submittedCount,
      totalPlayers: session.players.size,
      myDraft,
      votingMeme,
      votingIndex: session.votingIndex,
      votingTotal: session.roundMemes.length,
      buddyUsedThisRound: session.buddyByVoter.has(telegramId),
      roundResults: session.status === 'round_results' ? session.roundResults : [],
      finalScoreboard,
      finalMemes,
      myAlbumStatus: viewer?.albumStatus ?? null,
      soloMode: session.soloMode,
      botUsername: this.botUsernameGetter?.() ?? null,
    };
  }

  private buildFinishedSnapshotFromDb(
    sessionId: string,
    telegramId: string,
  ): SessionStateSnapshot | null {
    const row = this.db.getSessionRow(sessionId);
    if (!row || row.status !== 'finished') {
      return null;
    }

    const playerRows = this.db.getSessionPlayers(sessionId);
    const players: PlayerInfo[] = playerRows.map((p) => ({
      telegramId: p.telegramId,
      username: p.username,
      firstName: p.firstName,
      avatarUrl: p.avatarUrl,
      connected: false,
      isHost: p.telegramId === row.hostTelegramId,
      score: p.score,
      memeBuddyReceived: p.memeBuddyReceived,
      reactionsReceived: p.reactionsReceived,
      albumStatus: p.albumStatus,
      albumError: p.albumError,
      joinedAt: p.joinedAt,
    }));

    const memes = this.db.getSessionMemes(sessionId);
    const finalMemes: RoundResultEntry[] = memes
      .map((m) => ({
        memeId: m.id,
        authorTelegramId: m.authorTelegramId,
        authorName: m.authorName,
        templateName: m.templateName,
        templateImageUrl: templateImageUrl(m.templateFilename),
        boxes: m.templateBoxes as CaptionBox[],
        captions: m.captions,
        renderedUrl: m.renderedUrl,
        score: m.score,
        upvoteCount: m.upvoteCount,
        mehCount: m.mehCount,
        downvoteCount: m.downvoteCount,
        buddyCount: m.buddyCount,
        reactions: m.reactions,
      }))
      .sort((a, b) => {
        if (row.mode === 'relaxed') {
          return totalReactions(b.reactions) - totalReactions(a.reactions);
        }
        return b.score - a.score;
      });

    const viewer = players.find((p) => p.telegramId === telegramId);

    return {
      sessionId: row.id,
      code: '',
      status: 'finished',
      hostTelegramId: row.hostTelegramId,
      config: row.config,
      currentRound: row.config.rounds,
      totalRounds: row.config.rounds,
      topicText: null,
      phaseEndsAt: null,
      serverNow: Date.now(),
      emptySince: null,
      players,
      submittedCount: 0,
      totalPlayers: players.length,
      myDraft: null,
      votingMeme: null,
      votingIndex: 0,
      votingTotal: 0,
      buddyUsedThisRound: false,
      roundResults: [],
      finalScoreboard: this.buildScoreboard(row.mode, players),
      finalMemes,
      myAlbumStatus: viewer?.albumStatus ?? null,
      soloMode: players.length === 1,
      botUsername: this.botUsernameGetter?.() ?? null,
    };
  }
}
