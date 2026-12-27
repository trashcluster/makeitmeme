import type { ReactionEmoji, SessionStateSnapshot, VoteChoice } from '../types';
import { MemeCanvas } from '../components/MemeCanvas';
import { TimerRing } from '../components/TimerRing';

export interface ReactionBurstItem {
  id: string;
  memeId: string;
  emoji: string;
  fromName: string;
  leftPct: number;
}

interface VotePhaseViewProps {
  state: SessionStateSnapshot;
  myTelegramId: string | null;
  serverOffsetMs: number;
  bursts: ReactionBurstItem[];
  onCastVote: (memeId: string, choice: VoteChoice) => void;
  onToggleBuddy: (memeId: string) => void;
  onSendReaction: (memeId: string, emoji: ReactionEmoji) => void;
  onSkipPhase: () => void;
}

const REACTIONS: ReactionEmoji[] = ['😂', '🔥', '💀', '👏', '❤️'];

export function VotePhaseView({
  state,
  myTelegramId,
  serverOffsetMs,
  bursts,
  onCastVote,
  onToggleBuddy,
  onSendReaction,
  onSkipPhase,
}: VotePhaseViewProps) {
  const meme = state.votingMeme;
  const isHost = myTelegramId !== null && state.hostTelegramId === myTelegramId;
  const isRelaxed = state.config.mode === 'relaxed';

  if (!meme) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 28 }}>
        <div className="spinner" style={{ margin: '0 auto 12px' }} />
        <div style={{ fontWeight: 700 }}>Preparing the next meme…</div>
      </div>
    );
  }

  const memeBursts = bursts.filter((b) => b.memeId === meme.id);
  const buddyDisabled =
    meme.isOwn || (!meme.myBuddy && state.buddyUsedThisRound);

  return (
    <div className="stack">
      <div className="card phase-header">
        <div className="phase-header__info">
          <div className="row-wrap" style={{ gap: 6 }}>
            <span className="badge badge-brand">
              Round {meme.roundNumber} / {state.totalRounds}
            </span>
            <span className="badge">
              Meme {state.votingIndex + 1} / {state.votingTotal}
            </span>
          </div>
          <h2 style={{ marginTop: 6 }}>
            {isRelaxed ? 'React to This Meme!' : 'Vote Time!'}
          </h2>
        </div>
        <TimerRing
          endsAt={state.phaseEndsAt}
          totalSeconds={state.config.voteSeconds}
          serverOffsetMs={serverOffsetMs}
        />
      </div>

      {meme.topicText && (
        <div className="topic-banner">
          <div className="topic-banner__eyebrow">Topic</div>
          <div className="topic-banner__text">{meme.topicText}</div>
        </div>
      )}

      <div className="vote-stage">
        {meme.renderedUrl ? (
          <div className="meme-canvas">
            <img
              src={meme.renderedUrl}
              alt={`${meme.templateName} meme`}
              className="meme-canvas__img"
            />
          </div>
        ) : (
          <MemeCanvas
            imageUrl={meme.templateImageUrl}
            alt={meme.templateName}
            boxes={meme.boxes}
            captions={meme.captions}
          />
        )}

        <div className="reaction-burst-layer" aria-hidden="true">
          {memeBursts.map((b) => (
            <div
              key={b.id}
              className="reaction-burst-item"
              style={{ left: `${b.leftPct}%` }}
            >
              <span>{b.emoji}</span>
              <span className="reaction-burst-item__from">{b.fromName}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="row-between">
        <span className="badge">
          {isRelaxed
            ? `By ${meme.authorName || 'Player'}`
            : meme.isOwn
              ? 'Your meme ✨'
              : '🕵️ Anonymous until reveal'}
        </span>
        <span className="muted" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
          {meme.templateName}
        </span>
      </div>

      {isRelaxed ? (
        <section className="card stack-sm">
          <div className="reaction-bar">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="reaction-btn"
                onClick={() => onSendReaction(meme.id, emoji)}
                aria-label={`React with ${emoji}`}
              >
                <span>{emoji}</span>
                <span className="reaction-btn__count">
                  {meme.reactions[emoji] ?? 0}
                </span>
              </button>
            ))}
          </div>
          <p className="muted" style={{ margin: 0, fontSize: '0.8rem', textAlign: 'center' }}>
            Tap reactions freely — they burst live on everyone’s screen!
          </p>
        </section>
      ) : meme.isOwn ? (
        <section className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>
            Sit tight — it’s your meme!
          </div>
          <div className="muted" style={{ fontSize: '0.86rem' }}>
            Other players are voting on it right now.
          </div>
        </section>
      ) : (
        <section className="card stack-sm">
          <div className="vote-buttons">
            <button
              type="button"
              className={`vote-btn vote-btn--upvote ${meme.myVote === 'upvote' ? 'vote-btn--active' : ''}`}
              aria-pressed={meme.myVote === 'upvote'}
              onClick={() => onCastVote(meme.id, 'upvote')}
            >
              <span className="vote-btn__emoji" aria-hidden="true">😂</span>
              <span>Upvote</span>
            </button>
            <button
              type="button"
              className={`vote-btn vote-btn--meh ${meme.myVote === 'meh' ? 'vote-btn--active' : ''}`}
              aria-pressed={meme.myVote === 'meh'}
              onClick={() => onCastVote(meme.id, 'meh')}
            >
              <span className="vote-btn__emoji" aria-hidden="true">😐</span>
              <span>Meh</span>
            </button>
            <button
              type="button"
              className={`vote-btn vote-btn--downvote ${meme.myVote === 'downvote' ? 'vote-btn--active' : ''}`}
              aria-pressed={meme.myVote === 'downvote'}
              onClick={() => onCastVote(meme.id, 'downvote')}
            >
              <span className="vote-btn__emoji" aria-hidden="true">👎</span>
              <span>Down</span>
            </button>
          </div>

          <button
            type="button"
            className={`buddy-btn ${meme.myBuddy ? 'buddy-btn--active' : ''}`}
            disabled={buddyDisabled}
            aria-pressed={meme.myBuddy}
            onClick={() => onToggleBuddy(meme.id)}
          >
            <span aria-hidden="true">⭐</span>
            <span>
              {meme.myBuddy
                ? 'Meme Buddy Selected! (+bonus)'
                : state.buddyUsedThisRound
                  ? 'Meme Buddy used this round'
                  : 'Crown Meme Buddy (1× / round)'}
            </span>
          </button>

          <div className="reaction-bar" style={{ marginTop: 4 }}>
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="reaction-btn"
                style={{ padding: '6px 4px', fontSize: '1.15rem' }}
                onClick={() => onSendReaction(meme.id, emoji)}
                aria-label={`Send ${emoji} reaction`}
              >
                <span>{emoji}</span>
                <span className="reaction-btn__count">
                  {meme.reactions[emoji] ?? 0}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {isHost && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          style={{ alignSelf: 'center' }}
          onClick={onSkipPhase}
        >
          ⏭️ Next meme
        </button>
      )}
    </div>
  );
}
