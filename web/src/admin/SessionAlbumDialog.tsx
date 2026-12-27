import { useEffect, useRef } from 'react';
import type { AdminSessionDetail } from '../types';
import { MemeCanvas } from '../components/MemeCanvas';

interface SessionAlbumDialogProps {
  open: boolean;
  detail: AdminSessionDetail | null;
  loading: boolean;
  onClose: () => void;
  onResendAlbum: (sessionId: string) => void;
  onFinishSession: (sessionId: string) => void;
  actionBusy: boolean;
}

export function SessionAlbumDialog({
  open,
  detail,
  loading,
  onClose,
  onResendAlbum,
  onFinishSession,
  actionBusy,
}: SessionAlbumDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-labelledby="session-album-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
    >
      <div className="dialog-header">
        <h1 id="session-album-title">
          {detail ? `Party ${detail.code} (${detail.mode})` : 'Session Details'}
        </h1>
        <form method="dialog">
          <button className="btn btn-sm btn-ghost" autoFocus>
            Close
          </button>
        </form>
      </div>

      <div className="dialog-body stack">
        {loading && !detail && (
          <div style={{ textAlign: 'center', padding: 36 }}>
            <div className="spinner" style={{ margin: '0 auto 10px' }} />
            <div className="muted">Loading session details…</div>
          </div>
        )}

        {detail && (
          <>
            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <div className="row-wrap">
                <span className="badge badge-brand">Status: {detail.status}</span>
                <span className="badge">Host: {detail.hostName}</span>
                <span className="badge">{detail.players.length} players</span>
                <span className="badge">{detail.memes.length} memes</span>
              </div>
              <div className="row-wrap">
                {detail.status !== 'finished' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={actionBusy}
                    onClick={() => onFinishSession(detail.id)}
                  >
                    Force Finish
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={actionBusy || detail.memes.length === 0}
                  onClick={() => onResendAlbum(detail.id)}
                >
                  📨 Re-send Album via Bot
                </button>
              </div>
            </div>

            <section className="stack-sm">
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>Players & Album Delivery</h2>
              <div className="table-wrapper" tabIndex={0} role="region" aria-label="Session players">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Player</th>
                      <th scope="col">Score</th>
                      <th scope="col">Buddies</th>
                      <th scope="col">Reactions</th>
                      <th scope="col">Album</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.players.map((p) => (
                      <tr key={p.telegramId}>
                        <th scope="row">
                          {p.firstName}{' '}
                          {p.username ? <span className="muted">@{p.username}</span> : null}
                        </th>
                        <td data-label="Score">{p.score}</td>
                        <td data-label="Buddies">{p.memeBuddyReceived}</td>
                        <td data-label="Reactions">{p.reactionsReceived}</td>
                        <td data-label="Album">
                          <span
                            className={`badge ${
                              p.albumStatus === 'sent'
                                ? 'badge-success'
                                : p.albumStatus === 'failed' || p.albumStatus === 'blocked'
                                  ? 'badge-danger'
                                  : ''
                            }`}
                          >
                            {p.albumStatus}
                          </span>
                          {p.albumError && (
                            <div className="muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>
                              {p.albumError}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="stack-sm">
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
                Memes ({detail.memes.length})
              </h2>
              {detail.memes.length === 0 ? (
                <div className="card muted" style={{ textAlign: 'center' }}>
                  No memes were created in this session.
                </div>
              ) : (
                <div className="template-grid">
                  {detail.memes.map((m) => (
                    <article key={m.id} className="template-card">
                      <div style={{ background: '#0d0a16' }}>
                        {m.renderedUrl ? (
                          <img
                            src={m.renderedUrl}
                            alt={m.templateName}
                            style={{ width: '100%', display: 'block' }}
                          />
                        ) : (
                          <MemeCanvas
                            imageUrl={`/api/assets/templates/${m.templateFilename}`}
                            alt={m.templateName}
                            boxes={m.templateBoxes}
                            captions={m.captions}
                          />
                        )}
                      </div>
                      <div className="template-card__body">
                        <div className="row-between">
                          <strong>{m.authorName}</strong>
                          <span className="badge">R{m.roundNumber}</span>
                        </div>
                        <div className="muted" style={{ fontSize: '0.78rem' }}>
                          {m.templateName}
                        </div>
                        {m.topicText && (
                          <div style={{ fontSize: '0.78rem' }}>
                            <strong>Topic:</strong> {m.topicText}
                          </div>
                        )}
                        <div className="row-wrap" style={{ gap: 4 }}>
                          <span className="tag-pill">{m.score} pts</span>
                          <span className="tag-pill">😂 {m.upvoteCount}</span>
                          <span className="tag-pill">😐 {m.mehCount}</span>
                          <span className="tag-pill">👎 {m.downvoteCount}</span>
                          {m.buddyCount > 0 && (
                            <span className="badge badge-warn">⭐ {m.buddyCount}</span>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </dialog>
  );
}
