import { useEffect, useRef, useState } from 'react';
import type { RoundResultEntry, SessionStateSnapshot } from '../types';
import { MemeCanvas } from '../components/MemeCanvas';
import { TimerRing } from '../components/TimerRing';

interface RoundResultsViewProps {
  state: SessionStateSnapshot;
  myTelegramId: string | null;
  serverOffsetMs: number;
  onSkipPhase: () => void;
}

export function RoundResultsView({
  state,
  myTelegramId,
  serverOffsetMs,
  onSkipPhase,
}: RoundResultsViewProps) {
  const isHost = myTelegramId !== null && state.hostTelegramId === myTelegramId;
  const isRelaxed = state.config.mode === 'relaxed';
  const [selected, setSelected] = useState<RoundResultEntry | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (selected && !d.open) {
      d.showModal();
    } else if (!selected && d.open) {
      d.close();
    }
  }, [selected]);

  const sortedPlayers = [...state.players].sort((a, b) =>
    isRelaxed ? b.reactionsReceived - a.reactionsReceived : b.score - a.score
  );

  return (
    <div className="stack">
      <div className="card phase-header">
        <div className="phase-header__info">
          <span className="badge badge-brand">
            Round {state.currentRound} / {state.totalRounds}
          </span>
          <h2 style={{ marginTop: 6 }}>Round Reveal!</h2>
        </div>
        <TimerRing
          endsAt={state.phaseEndsAt}
          totalSeconds={10}
          serverOffsetMs={serverOffsetMs}
        />
      </div>

      <section className="stack-sm">
        {state.roundResults.map((entry) => {
          const totalReactions = Object.values(entry.reactions).reduce((a, b) => a + b, 0);
          return (
            <article key={entry.memeId} className="card result-card">
              <button
                type="button"
                className="result-thumb"
                onClick={() => setSelected(entry)}
                aria-label={`Enlarge ${entry.authorName}'s meme`}
              >
                {entry.renderedUrl ? (
                  <img src={entry.renderedUrl} alt={entry.templateName} />
                ) : (
                  <MemeCanvas
                    imageUrl={entry.templateImageUrl}
                    alt={entry.templateName}
                    boxes={entry.boxes}
                    captions={entry.captions}
                  />
                )}
              </button>
              <div className="stack-sm" style={{ gap: 6, minWidth: 0 }}>
                <div className="row-between">
                  <strong style={{ fontSize: '1rem' }}>{entry.authorName}</strong>
                  {isRelaxed ? (
                    <span className="badge badge-brand">{totalReactions} reactions</span>
                  ) : (
                    <span className="badge badge-success">
                      {entry.score >= 0 ? '+' : ''}
                      {entry.score} pts
                    </span>
                  )}
                </div>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  {entry.templateName}
                </div>
                <div className="row-wrap" style={{ gap: 6 }}>
                  {!isRelaxed && (
                    <>
                      <span className="tag-pill">😂 {entry.upvoteCount}</span>
                      <span className="tag-pill">😐 {entry.mehCount}</span>
                      <span className="tag-pill">👎 {entry.downvoteCount}</span>
                      {entry.buddyCount > 0 && (
                        <span className="badge badge-warn">⭐ {entry.buddyCount}</span>
                      )}
                    </>
                  )}
                  {Object.entries(entry.reactions).map(([emoji, count]) =>
                    count > 0 ? (
                      <span key={emoji} className="tag-pill">
                        {emoji} {count}
                      </span>
                    ) : null
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </section>

      <section className="card stack-sm">
        <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800 }}>
          {isRelaxed ? 'Reaction Leaderboard' : 'Leaderboard'}
        </h3>
        {sortedPlayers.map((p, idx) => (
          <div key={p.telegramId} className="row-between" style={{ padding: '4px 0' }}>
            <div className="row" style={{ gap: 8 }}>
              <span style={{ width: 22, fontWeight: 800 }}>#{idx + 1}</span>
              <span style={{ fontWeight: 700 }}>{p.firstName}</span>
            </div>
            <span className="badge">
              {isRelaxed ? `${p.reactionsReceived} reacts` : `${p.score} pts`}
            </span>
          </div>
        ))}
      </section>

      {isHost && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          style={{ alignSelf: 'center' }}
          onClick={onSkipPhase}
        >
          ⏭️ {state.currentRound >= state.totalRounds ? 'Go to podium' : 'Start next round'}
        </button>
      )}

      <dialog
        ref={dialogRef}
        className="app-dialog app-dialog--lightbox"
        aria-labelledby="round-lightbox-title"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = '';
          setSelected(null);
        }}
      >
        <div className="dialog-header" style={{ borderColor: 'rgba(255,255,255,0.14)' }}>
          <h1 id="round-lightbox-title">
            {selected ? `${selected.authorName} · ${selected.templateName}` : 'Meme'}
          </h1>
          <form method="dialog">
            <button className="btn btn-sm btn-ghost" style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }} autoFocus>
              Close
            </button>
          </form>
        </div>
        <div className="dialog-body">
          {selected &&
            (selected.renderedUrl ? (
              <img src={selected.renderedUrl} alt={selected.templateName} style={{ width: '100%', borderRadius: 12 }} />
            ) : (
              <MemeCanvas
                imageUrl={selected.templateImageUrl}
                alt={selected.templateName}
                boxes={selected.boxes}
                captions={selected.captions}
              />
            ))}
        </div>
      </dialog>
    </div>
  );
}
