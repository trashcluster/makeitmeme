import { useEffect, useRef, useState } from 'react';
import type { AlbumDeliveryStatus, RoundResultEntry, SessionStateSnapshot } from '../types';
import { MemeCanvas } from '../components/MemeCanvas';

interface PodiumViewProps {
  state: SessionStateSnapshot;
  onLeave: () => void;
}

function albumBadge(status: AlbumDeliveryStatus | null) {
  switch (status) {
    case 'sent':
      return { cls: 'alert-success', text: '✅ Sent to your Telegram chat!' };
    case 'pending':
      return { cls: 'alert-info', text: '⏳ Sending meme album to your Telegram chat…' };
    case 'blocked':
      return { cls: 'alert-warn', text: '⚠️ Could not DM you — start the bot chat so it can send albums.' };
    case 'failed':
      return { cls: 'alert-error', text: '⚠️ Album delivery failed. An admin can re-send it from the dashboard.' };
    case 'skipped':
      return { cls: 'alert-info', text: 'ℹ️ No Telegram album sent for this session.' };
    default:
      return null;
  }
}

export function PodiumView({ state, onLeave }: PodiumViewProps) {
  const isRelaxed = state.config.mode === 'relaxed';
  const [selected, setSelected] = useState<RoundResultEntry | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (selected && !d.open) d.showModal();
    else if (!selected && d.open) d.close();
  }, [selected]);

  const scoreboard = state.finalScoreboard;
  const first = scoreboard[0];
  const second = scoreboard[1];
  const third = scoreboard[2];
  const delivery = albumBadge(state.myAlbumStatus);

  const mostBuddy = [...scoreboard].sort((a, b) => b.memeBuddyReceived - a.memeBuddyReceived)[0];
  const mostReacted = [...scoreboard].sort((a, b) => b.reactionsReceived - a.reactionsReceived)[0];

  return (
    <div className="stack">
      <section className="card" style={{ textAlign: 'center', padding: '20px 16px' }}>
        <span className="badge badge-warn">
          {isRelaxed ? '🌴 Relaxed Mode Finale' : '🏆 Final Podium'}
        </span>
        <h1 className="display-title" style={{ margin: '10px 0 4px', fontSize: '2.1rem' }}>
          {isRelaxed ? 'What a Meme Fest!' : first ? `${first.firstName} Wins!` : 'Game Over!'}
        </h1>
        <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
          {state.finalMemes.length} meme{state.finalMemes.length === 1 ? '' : 's'} created across{' '}
          {state.totalRounds} round{state.totalRounds === 1 ? '' : 's'}
        </p>

        {!isRelaxed && scoreboard.length > 0 && (
          <div className="podium-grid">
            <div className="podium-spot">
              {second && (
                <>
                  <strong style={{ fontSize: '0.86rem' }}>{second.firstName}</strong>
                  <div className="podium-bar podium-bar--2">
                    <span style={{ fontSize: '1.4rem' }}>🥈</span>
                    <span>{second.score} pts</span>
                  </div>
                </>
              )}
            </div>
            <div className="podium-spot">
              {first && (
                <>
                  <strong style={{ fontSize: '0.94rem' }}>{first.firstName}</strong>
                  <div className="podium-bar podium-bar--1">
                    <span style={{ fontSize: '1.8rem' }}>🥇</span>
                    <span>{first.score} pts</span>
                  </div>
                </>
              )}
            </div>
            <div className="podium-spot">
              {third && (
                <>
                  <strong style={{ fontSize: '0.86rem' }}>{third.firstName}</strong>
                  <div className="podium-bar podium-bar--3">
                    <span style={{ fontSize: '1.35rem' }}>🥉</span>
                    <span>{third.score} pts</span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {isRelaxed && (
          <div className="row-wrap" style={{ justifyContent: 'center', marginTop: 14 }}>
            {mostReacted && mostReacted.reactionsReceived > 0 && (
              <span className="badge badge-brand">
                🔥 Crowd Favorite: {mostReacted.firstName} ({mostReacted.reactionsReceived})
              </span>
            )}
            {mostBuddy && mostBuddy.memeBuddyReceived > 0 && (
              <span className="badge badge-warn">
                ⭐ Meme Buddy: {mostBuddy.firstName} ({mostBuddy.memeBuddyReceived})
              </span>
            )}
          </div>
        )}
      </section>

      {delivery && (
        <div className={`alert ${delivery.cls}`} role="status">
          <span>{delivery.text}</span>
        </div>
      )}

      <section className="card stack-sm">
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
          {isRelaxed ? 'Reaction Recap' : 'Full Scoreboard'}
        </h2>
        {scoreboard.map((entry) => (
          <div key={entry.telegramId} className="row-between" style={{ padding: '4px 0' }}>
            <div className="row" style={{ gap: 8 }}>
              <span style={{ width: 26, fontWeight: 800 }}>#{entry.rank}</span>
              <span style={{ fontWeight: 700 }}>{entry.firstName}</span>
              {entry.memeBuddyReceived > 0 && (
                <span className="tag-pill">⭐ {entry.memeBuddyReceived}</span>
              )}
            </div>
            <span className="badge">
              {isRelaxed ? `${entry.reactionsReceived} reacts` : `${entry.score} pts`}
            </span>
          </div>
        ))}
      </section>

      <section className="card stack-sm">
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
          Session Meme Album ({state.finalMemes.length})
        </h2>
        <div className="album-grid">
          {state.finalMemes.map((m) => (
            <button
              key={m.memeId}
              type="button"
              className="album-tile"
              onClick={() => setSelected(m)}
            >
              {m.renderedUrl ? (
                <img src={m.renderedUrl} alt={m.templateName} />
              ) : (
                <MemeCanvas
                  imageUrl={m.templateImageUrl}
                  alt={m.templateName}
                  boxes={m.boxes}
                  captions={m.captions}
                />
              )}
              <div className="album-tile__meta">
                <strong>{m.authorName}</strong>
                <span className="muted">
                  {isRelaxed
                    ? `${Object.values(m.reactions).reduce((a, b) => a + b, 0)} reacts`
                    : `${m.score} pts`}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <button type="button" className="btn btn-lg btn-ghost btn-block" onClick={onLeave}>
        Join Another Party
      </button>

      <dialog
        ref={dialogRef}
        className="app-dialog app-dialog--lightbox"
        aria-labelledby="podium-lightbox-title"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = '';
          setSelected(null);
        }}
      >
        <div className="dialog-header" style={{ borderColor: 'rgba(255,255,255,0.14)' }}>
          <h1 id="podium-lightbox-title">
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
