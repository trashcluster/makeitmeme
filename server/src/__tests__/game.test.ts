import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDatabase } from '../db/database.js';
import { SessionManager, type SessionEventPayload } from '../game/SessionManager.js';
import { renderMemeToJpeg } from '../services/memeRenderer.js';
import { filterText } from '../services/profanityFilter.js';
import type { CaptionBox, MemeTemplate } from '../types.js';

const DEFAULT_BOXES: CaptionBox[] = [
  {
    id: 'top',
    x: 0.05,
    y: 0.05,
    width: 0.9,
    height: 0.25,
    align: 'center',
    color: '#ffffff',
    strokeColor: '#000000',
    uppercase: true,
    placeholder: 'Top text',
  },
  {
    id: 'bottom',
    x: 0.05,
    y: 0.7,
    width: 0.9,
    height: 0.25,
    align: 'center',
    color: '#111111',
    strokeColor: '#ffffff',
    uppercase: false,
    placeholder: 'Bottom text',
  },
];

function createSolidPng(filePath: string, width = 800, height = 600, color = '#3366cc'): void {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  // Add a contrasting stripe so JPEG compression yields a healthy image > 1KB
  ctx.fillStyle = '#f5f5f5';
  ctx.fillRect(0, height * 0.65, width, height * 0.35);
  ctx.fillStyle = '#222222';
  ctx.fillRect(40, 40, width - 80, height * 0.5);
  const buf = canvas.toBuffer('image/png');
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
}

describe('Make It Meme — Engine, DB & Renderer', () => {
  let tmpDir: string;
  let dbPath: string;
  let templatesDir: string;
  let rendersDir: string;
  let seedDir: string;
  let db: AppDatabase;
  let manager: SessionManager;
  let seededTemplates: MemeTemplate[];
  let events: Array<{ sessionId: string; event: SessionEventPayload }>;
  let finishedIds: string[];

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'makeitmeme-test-'));
    dbPath = path.join(tmpDir, 'test.sqlite');
    templatesDir = path.join(tmpDir, 'templates');
    rendersDir = path.join(tmpDir, 'renders');
    seedDir = path.join(tmpDir, 'seed');
    fs.mkdirSync(templatesDir, { recursive: true });
    fs.mkdirSync(rendersDir, { recursive: true });
    fs.mkdirSync(seedDir, { recursive: true });

    db = new AppDatabase({ dbPath, templatesDir, seedDir });

    seededTemplates = [];
    for (let i = 1; i <= 4; i += 1) {
      const filename = `tpl_${i}.png`;
      createSolidPng(path.join(templatesDir, filename), 800, 600, `#2${i}4${i}8${i}`);
      seededTemplates.push(
        db.createTemplate({
          slug: `template-${i}`,
          name: `Template ${i}`,
          filename,
          width: 800,
          height: 600,
          boxes: DEFAULT_BOXES,
          tags: ['funny'],
          enabled: true,
          isDefault: true,
        }),
      );
    }

    db.createTopic('When production goes down on Friday');
    db.createTopic('Explaining Telegram bots to grandma');
    db.updateSettings({ profanityEnabled: true, profanityWords: ['heck', 'badword', 'f*ck', 'c++'] });

    events = [];
    finishedIds = [];

    manager = new SessionManager({
      db,
      rendersDir,
      templatesDir,
      emptySessionTtlMs: 5 * 60 * 1000,
      botUsernameGetter: () => 'makeitmeme_test_bot',
      onBroadcastEvent: (sessionId, event) => {
        events.push({ sessionId, event });
      },
      onSessionFinished: (sessionId) => {
        finishedIds.push(sessionId);
      },
    });
  });

  afterEach(() => {
    manager.stop();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('generates temporary 6-char join codes and resolves them case-insensitively', () => {
    const { sessionId, code } = manager.createSession({
      telegramId: '100',
      firstName: 'Host',
      username: 'host_user',
    });

    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    const foundUpper = manager.getActiveSessionByCode(code);
    const foundLower = manager.getActiveSessionByCode(`  ${code.toLowerCase()}  `);

    expect(foundUpper?.sessionId).toBe(sessionId);
    expect(foundLower?.sessionId).toBe(sessionId);
    expect(manager.getActiveSessionByCode('ZZZZZZ')).toBeNull();
  });

  it('auto-deletes empty sessions strictly at TTL (5m), resetting when players join/leave', () => {
    vi.useFakeTimers();
    try {
      const baseTime = new Date('2026-12-27T12:00:00Z').getTime();
      vi.setSystemTime(baseTime);

      const { sessionId, code } = manager.createSession({
        telegramId: '1',
        firstName: 'Alice',
      });

      // Survives at 4m59s
      expect(manager.sweepEmptySessions(baseTime + 4 * 60 * 1000 + 59 * 1000)).toEqual([]);
      expect(manager.getActiveSessionByCode(code)).not.toBeNull();
      expect(db.getSessionRow(sessionId)).not.toBeNull();

      // Player connects at 4m59s -> resets emptySince to null
      manager.connectPlayer(sessionId, { telegramId: '1', firstName: 'Alice' });
      expect(manager.sweepEmptySessions(baseTime + 10 * 60 * 1000)).toEqual([]);
      expect(db.getSessionRow(sessionId)?.emptySince).toBeNull();

      // Disconnect last player -> restarts emptySince clock
      const disconnectAt = baseTime + 10 * 60 * 1000;
      vi.setSystemTime(disconnectAt);
      manager.disconnectPlayer(sessionId, '1');
      expect(db.getSessionRow(sessionId)?.emptySince).toBe(disconnectAt);

      // Still alive at 4m59s after disconnect
      expect(manager.sweepEmptySessions(disconnectAt + 4 * 60 * 1000 + 59 * 1000)).toEqual([]);

      // Deleted at 5m00s after disconnect
      const deleted = manager.sweepEmptySessions(disconnectAt + 5 * 60 * 1000);
      expect(deleted).toEqual([sessionId]);
      expect(manager.getActiveSessionByCode(code)).toBeNull();
      expect(db.getSessionRow(sessionId)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('expires join code when a session finishes so it cannot be reused', async () => {
    const { sessionId, code } = manager.createSession({
      telegramId: '1',
      firstName: 'Solo',
    });
    manager.connectPlayer(sessionId, { telegramId: '1', firstName: 'Solo' });
    manager.updateConfig(sessionId, '1', { rounds: 1 });
    manager.startGame(sessionId, '1');
    await manager.submitMeme(sessionId, '1', ['Hello', 'World']);

    const finished = manager.finishSession(sessionId, 'completed');
    expect(finished?.status).toBe('finished');
    expect(finished?.code).toBe('');
    expect(manager.getActiveSessionByCode(code)).toBeNull();
    expect(db.getSessionByCode(code)).toBeNull();
    expect(db.getSessionRow(sessionId)?.code).toBeNull();
    expect(finishedIds).toContain(sessionId);
  });

  it('supports normal mode full flow with exact scoring (+100/-50/0/+150) and forbids self-voting', async () => {
    const { sessionId } = manager.createSession({ telegramId: '1', firstName: 'Alice' });
    manager.connectPlayer(sessionId, { telegramId: '1', firstName: 'Alice' });
    manager.connectPlayer(sessionId, { telegramId: '2', firstName: 'Bob' });
    manager.connectPlayer(sessionId, { telegramId: '3', firstName: 'Carol' });

    manager.updateConfig(sessionId, '1', { mode: 'normal', rounds: 1, createSeconds: 60, voteSeconds: 25 });
    manager.startGame(sessionId, '1');

    // Submit memes (test profanity filter on Bob's meme too)
    await manager.submitMeme(sessionId, '1', ['Alice top', 'Alice bottom']);
    await manager.submitMeme(sessionId, '2', ['Bob badword', 'ok']);
    const afterAllSubmitted = await manager.submitMeme(sessionId, '3', ['Carol top', 'Carol bottom']);

    expect(afterAllSubmitted.status).toBe('voting');
    expect(afterAllSubmitted.votingTotal).toBe(3);

    // Walk through all 3 memes in showcase order
    const authorByMemeId = new Map<string, string>();
    const dbMemes = db.getSessionMemes(sessionId);
    for (const m of dbMemes) {
      authorByMemeId.set(m.id, m.authorTelegramId);
      if (m.authorTelegramId === '2') {
        expect(m.captions[0]).toBe('Bob *******');
      }
      expect(m.renderedPath).toBeTruthy();
      expect(fs.existsSync(m.renderedPath!)).toBe(true);
    }

    for (let i = 0; i < 3; i += 1) {
      const snap = manager.getSnapshotForPlayer(sessionId, '1')!;
      expect(snap.status).toBe('voting');
      const memeId = snap.votingMeme!.id;
      const authorId = authorByMemeId.get(memeId)!;

      // Author cannot vote on own meme
      expect(() => manager.castVote(sessionId, authorId, memeId, 'upvote')).toThrow(/own meme/i);
      expect(() => manager.toggleMemeBuddy(sessionId, authorId, memeId)).toThrow(/own meme/i);

      const others = ['1', '2', '3'].filter((id) => id !== authorId);
      if (authorId === '1') {
        // Alice gets: upvote (+100) + downvote (-50) + buddy from Bob (+150) = +200
        manager.toggleMemeBuddy(sessionId, '2', memeId);
        manager.castVote(sessionId, '2', memeId, 'upvote');
        manager.castVote(sessionId, '3', memeId, 'downvote');
      } else if (authorId === '2') {
        // Bob gets: upvote (+100) + meh (0) = +100
        manager.castVote(sessionId, others[0], memeId, 'upvote');
        manager.castVote(sessionId, others[1], memeId, 'meh');
      } else {
        // Carol gets: downvote (-50) + downvote (-50) = -100
        manager.castVote(sessionId, others[0], memeId, 'downvote');
        manager.castVote(sessionId, others[1], memeId, 'downvote');
      }
    }

    const roundResultSnap = manager.getSnapshotForPlayer(sessionId, '1')!;
    expect(roundResultSnap.status).toBe('round_results');
    const scoreByAuthor = new Map(roundResultSnap.players.map((p) => [p.telegramId, p.score]));
    expect(scoreByAuthor.get('1')).toBe(200);
    expect(scoreByAuthor.get('2')).toBe(100);
    expect(scoreByAuthor.get('3')).toBe(-100);

    const finishedSnap = await manager.skipPhase(sessionId, '1');
    expect(finishedSnap.status).toBe('finished');
    expect(finishedSnap.finalScoreboard[0].telegramId).toBe('1');
    expect(finishedSnap.finalScoreboard[0].score).toBe(200);
    expect(finishedSnap.finalScoreboard[0].memeBuddyReceived).toBe(1);
    expect(finishedSnap.finalScoreboard[1].telegramId).toBe('2');
    expect(finishedSnap.finalScoreboard[2].telegramId).toBe('3');
  });

  it('supports same_meme mode (shared template, swaps disabled)', () => {
    const { sessionId } = manager.createSession({ telegramId: '1', firstName: 'Host' });
    manager.connectPlayer(sessionId, { telegramId: '1', firstName: 'Host' });
    manager.connectPlayer(sessionId, { telegramId: '2', firstName: 'Friend' });
    manager.updateConfig(sessionId, '1', { mode: 'same_meme', rounds: 2 });
    manager.startGame(sessionId, '1');

    const s1 = manager.getSnapshotForPlayer(sessionId, '1')!;
    const s2 = manager.getSnapshotForPlayer(sessionId, '2')!;
    expect(s1.myDraft?.template.id).toBe(s2.myDraft?.template.id);
    expect(s1.myDraft?.swapsRemaining).toBe(0);
    expect(() => manager.swapTemplate(sessionId, '1')).toThrow(/disabled/i);
  });

  it('supports topics mode with round topic prompts and cycling', async () => {
    const { sessionId } = manager.createSession({ telegramId: '1', firstName: 'Host' });
    manager.connectPlayer(sessionId, { telegramId: '1', firstName: 'Host' });
    manager.connectPlayer(sessionId, { telegramId: '2', firstName: 'Friend' });
    manager.updateConfig(sessionId, '1', { mode: 'topics', rounds: 3 });
    manager.startGame(sessionId, '1');

    const seenTopics: string[] = [];
    for (let r = 1; r <= 3; r += 1) {
      const snap = manager.getSnapshotForPlayer(sessionId, '1')!;
      expect(snap.topicText).toBeTruthy();
      seenTopics.push(snap.topicText!);

      await manager.submitMeme(sessionId, '1', ['A', 'B']);
      await manager.submitMeme(sessionId, '2', ['C', 'D']);
      await manager.skipPhase(sessionId, '1'); // voting meme 1 -> 2
      await manager.skipPhase(sessionId, '1'); // voting meme 2 -> round_results
      await manager.skipPhase(sessionId, '1'); // next round or finish
    }

    // First two rounds should be distinct because there are 2 seeded topics
    expect(seenTopics[0]).not.toBe(seenTopics[1]);
    expect(manager.getSnapshotForPlayer(sessionId, '1')?.status).toBe('finished');
  });

  it('supports relaxed mode with reactions only and zero competitive points', async () => {
    const { sessionId } = manager.createSession({ telegramId: '1', firstName: 'Host' });
    manager.connectPlayer(sessionId, { telegramId: '1', firstName: 'Host' });
    manager.connectPlayer(sessionId, { telegramId: '2', firstName: 'Friend' });
    manager.updateConfig(sessionId, '1', { mode: 'relaxed', rounds: 1 });
    manager.startGame(sessionId, '1');

    const createSnap = manager.getSnapshotForPlayer(sessionId, '1')!;
    // Relaxed mode enforces at least 90s creation time
    const remainingSec = ((createSnap.phaseEndsAt ?? 0) - createSnap.serverNow) / 1000;
    expect(remainingSec).toBeGreaterThan(85);

    await manager.submitMeme(sessionId, '1', ['Chill', 'Meme']);
    const voteSnap = await manager.submitMeme(sessionId, '2', ['Cozy', 'Vibe']);
    expect(voteSnap.status).toBe('voting');

    const memeId = voteSnap.votingMeme!.id;
    // Competitive votes rejected in relaxed mode
    expect(() => manager.castVote(sessionId, '1', memeId, 'upvote')).toThrow(/Relaxed/i);
    expect(() => manager.toggleMemeBuddy(sessionId, '1', memeId)).toThrow(/Relaxed/i);

    // Author is revealed in relaxed mode
    expect(voteSnap.votingMeme?.authorName).toBeTruthy();

    // Send reactions
    manager.sendReaction(sessionId, '1', memeId, '😂');
    manager.sendReaction(sessionId, '2', memeId, '🔥');
    manager.sendReaction(sessionId, '2', memeId, '😂');

    const burstEvents = events.filter((e) => e.event.type === 'reaction_burst');
    expect(burstEvents).toHaveLength(3);

    await manager.skipPhase(sessionId, '1'); // -> meme 2
    const resultsSnap = await manager.skipPhase(sessionId, '1'); // -> round_results
    expect(resultsSnap.status).toBe('round_results');
    expect(resultsSnap.players.every((p) => p.score === 0)).toBe(true);
    const reacted = resultsSnap.roundResults.find((r) => r.memeId === memeId)!;
    expect(reacted.score).toBe(0);
    expect(reacted.reactions['😂']).toBe(2);
    expect(reacted.reactions['🔥']).toBe(1);
  });

  it('filters profanity safely with word boundaries and regex metacharacters', () => {
    const words = ['hell', 'f*ck', 'c++', 'bad(word)'];
    expect(filterText('What the hell in a shell?', words, true)).toBe(
      'What the **** in a shell?',
    );
    expect(filterText('No f*ck given and bad(word) here', words, true)).toBe(
      'No **** given and ********* here',
    );
    expect(filterText('Learning c++ today', words, true)).toBe('Learning *** today');
    expect(filterText('What the hell?', words, false)).toBe('What the hell?');
    expect(filterText('Check regex [a-z]+', ['[a-z]+'], true)).toBe('Check regex ******');
  });

  it('renders a valid JPEG meme > 1KB starting with FF D8 FF using @napi-rs/canvas', async () => {
    const srcPath = path.join(templatesDir, seededTemplates[0].filename);
    const outPath = path.join(rendersDir, 'unit-render.jpg');

    const result = await renderMemeToJpeg({
      templateImagePath: srcPath,
      boxes: DEFAULT_BOXES,
      captions: [
        'When the WebSocket reconnects on the very first try',
        'SUPERCALIFRAGILISTICEXPIALIDOCIOUS meme panel text',
      ],
      outputPath: outPath,
      quality: 85,
    });

    expect(result.width).toBe(800);
    expect(result.height).toBe(600);
    expect(fs.existsSync(outPath)).toBe(true);

    const buffer = fs.readFileSync(outPath);
    expect(buffer.length).toBeGreaterThan(1024);
    expect(buffer[0]).toBe(0xff);
    expect(buffer[1]).toBe(0xd8);
    expect(buffer[2]).toBe(0xff);
  });
});
