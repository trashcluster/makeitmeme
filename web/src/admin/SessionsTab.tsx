import { useEffect, useRef, useState } from 'react';
import type { AdminSessionDetail, AdminSessionSummary } from '../types';
import { SessionAlbumDialog } from './SessionAlbumDialog';

interface SessionsTabProps {
  active: AdminSessionSummary[];
  archived: AdminSessionSummary[];
  loading: boolean;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

function formatCountdown(expiresAt: number | null, now: number): string | null {
  if (!expiresAt) return null;
  const remainingSec = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function formatDate(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SessionsTab({
  active,
  archived,
  loading,
  onRefresh,
  onNotify,
}: SessionsTabProps) {
  const [now, setNow] = useState(() => Date.now());
  const [inspectOpen, setInspectOpen] = useState(false);
  const [detail, setDetail] = useState<AdminSessionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [deleting, setDeleting] = useState<AdminSessionSummary | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const d = deleteDialogRef.current;
    if (!d) return;
    if (deleting && !d.open) d.showModal();
    else if (!deleting && d.open) d.close();
  }, [deleting]);

  const openInspect = async (summary: AdminSessionSummary) => {
    setInspectOpen(true);
    setDetail(null);
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/admin/sessions/${summary.id}`, {
        credentials: 'include',
      });
      if (res.ok) {
        setDetail((await res.json()) as AdminSessionDetail);
      } else {
        onNotify('Could not load session details.');
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const handleFinish = async (sessionId: string) => {
    setActionBusy(true);
    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/finish`, {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        onNotify('Session marked finished.');
        onRefresh();
        if (detail?.id === sessionId) {
          const fresh = await fetch(`/api/admin/sessions/${sessionId}`, { credentials: 'include' });
          if (fresh.ok) setDetail((await fresh.json()) as AdminSessionDetail);
        }
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleResendAlbum = async (sessionId: string) => {
    setActionBusy(true);
    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/resend-album`, {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        onNotify('Album re-send triggered via Telegram bot.');
        if (detail?.id === sessionId) {
          const fresh = await fetch(`/api/admin/sessions/${sessionId}`, { credentials: 'include' });
          if (fresh.ok) setDetail((await fresh.json()) as AdminSessionDetail);
        }
      } else {
        onNotify('Failed to re-send album.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setActionBusy(true);
    try {
      const res = await fetch(`/api/admin/sessions/${deleting.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        onNotify(`Deleted session ${deleting.code}.`);
        setDeleting(null);
        onRefresh();
      }
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="admin-page-head">
        <div>
          <h1>Sessions</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Monitor live parties, inspect meme albums, or clean up sessions. Empty active parties auto-delete after 5 minutes.
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onRefresh}>
          ↻ Refresh
        </button>
      </div>

      <section className="stack-sm">
        <h2 id="active-sessions-heading" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
          Active Parties ({active.length})
        </h2>
        {loading && active.length === 0 ? (
          <div className="card muted" style={{ textAlign: 'center' }}>Loading…</div>
        ) : active.length === 0 ? (
          <div className="card muted" style={{ textAlign: 'center' }}>
            No active parties right now.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="active-sessions-heading"
            className="table-wrapper"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Host</th>
                  <th scope="col">Mode</th>
                  <th scope="col">Status</th>
                  <th scope="col">Players</th>
                  <th scope="col">Auto-Delete</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {active.map((s) => {
                  const countdown = s.connectedCount === 0 ? formatCountdown(s.expiresAt, now) : null;
                  return (
                    <tr key={s.id}>
                      <th scope="row" className="mono">{s.code}</th>
                      <td data-label="Host">{s.hostName}</td>
                      <td data-label="Mode">{s.mode}</td>
                      <td data-label="Status">
                        <span className="badge badge-brand">{s.status}</span>
                      </td>
                      <td data-label="Players">
                        {s.connectedCount}/{s.playerCount} online
                      </td>
                      <td data-label="Auto-Delete">
                        {countdown ? (
                          <span className="badge badge-warn mono">⏱ {countdown}</span>
                        ) : (
                          <span className="muted">Active</span>
                        )}
                      </td>
                      <td data-label="Actions">
                        <div className="row-wrap" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => openInspect(s)}
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            disabled={actionBusy}
                            onClick={() => handleFinish(s.id)}
                          >
                            Finish
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-outline"
                            disabled={actionBusy}
                            onClick={() => setDeleting(s)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="stack-sm">
        <h2 id="archived-sessions-heading" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
          Archived Parties ({archived.length})
        </h2>
        {archived.length === 0 ? (
          <div className="card muted" style={{ textAlign: 'center' }}>
            No completed parties yet.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="archived-sessions-heading"
            className="table-wrapper"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Host</th>
                  <th scope="col">Mode</th>
                  <th scope="col">Players</th>
                  <th scope="col">Memes</th>
                  <th scope="col">Finished</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {archived.map((s) => (
                  <tr key={s.id}>
                    <th scope="row" className="mono">{s.code}</th>
                    <td data-label="Host">{s.hostName}</td>
                    <td data-label="Mode">{s.mode}</td>
                    <td data-label="Players">{s.playerCount}</td>
                    <td data-label="Memes">{s.memeCount}</td>
                    <td data-label="Finished">{formatDate(s.finishedAt || s.createdAt)}</td>
                    <td data-label="Actions">
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => openInspect(s)}
                        >
                          Album
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={actionBusy || s.memeCount === 0}
                          onClick={() => handleResendAlbum(s.id)}
                        >
                          Re-send
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-outline"
                          disabled={actionBusy}
                          onClick={() => setDeleting(s)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <SessionAlbumDialog
        open={inspectOpen}
        detail={detail}
        loading={detailLoading}
        onClose={() => setInspectOpen(false)}
        onResendAlbum={handleResendAlbum}
        onFinishSession={handleFinish}
        actionBusy={actionBusy}
      />

      <dialog
        ref={deleteDialogRef}
        className="app-dialog app-dialog--narrow"
        aria-labelledby="delete-session-title"
        onClose={() => {
          if (deleteDialogRef.current) deleteDialogRef.current.returnValue = '';
          setDeleting(null);
        }}
      >
        <div className="dialog-header">
          <h1 id="delete-session-title">Delete Session?</h1>
        </div>
        <div className="dialog-body">
          <p style={{ margin: 0 }}>
            Permanently delete party <strong className="mono">{deleting?.code}</strong> and all its rendered memes?
          </p>
        </div>
        <div className="dialog-footer">
          <button
            type="button"
            className="btn btn-ghost"
            autoFocus
            onClick={() => setDeleting(null)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={actionBusy}
            onClick={confirmDelete}
          >
            Delete Session
          </button>
        </div>
      </dialog>
    </div>
  );
}
