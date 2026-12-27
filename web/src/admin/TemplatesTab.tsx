import { useEffect, useRef, useState } from 'react';
import type { MemeTemplate } from '../types';
import { TemplateEditorDialog } from './TemplateEditorDialog';

interface TemplatesTabProps {
  templates: MemeTemplate[];
  loading: boolean;
  onRefresh: () => void;
  onReseed: () => void;
  reseeding: boolean;
}

export function TemplatesTab({
  templates,
  loading,
  onRefresh,
  onReseed,
  reseeding,
}: TemplatesTabProps) {
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<MemeTemplate | null>(null);
  const [deleting, setDeleting] = useState<MemeTemplate | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const d = deleteDialogRef.current;
    if (!d) return;
    if (deleting && !d.open) d.showModal();
    else if (!deleting && d.open) d.close();
  }, [deleting]);

  const filtered = templates.filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.tags.some((tag) => tag.toLowerCase().includes(q))
    );
  });

  const handleToggleEnabled = async (tpl: MemeTemplate) => {
    setBusyId(tpl.id);
    try {
      const res = await fetch(`/api/admin/templates/${tpl.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !tpl.enabled }),
      });
      if (res.ok) onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusyId(deleting.id);
    try {
      const res = await fetch(`/api/admin/templates/${deleting.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setDeleting(null);
        onRefresh();
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="admin-page-head">
        <div>
          <h1>Meme Templates ({templates.length})</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Upload new images, drag caption boxes visually, and toggle availability.
          </p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-ghost" disabled={reseeding} onClick={onReseed}>
            {reseeding ? 'Reseeding…' : '✨ Reseed Defaults'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditing(null);
              setEditorOpen(true);
            }}
          >
            + Upload Meme
          </button>
        </div>
      </div>

      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <input
          type="search"
          className="input"
          style={{ maxWidth: 320 }}
          placeholder="Search by name or tag…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span className="muted" style={{ fontSize: '0.84rem' }}>
          Showing {filtered.length} of {templates.length}
        </span>
      </div>

      {loading && templates.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 36 }}>
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          <div className="muted">Loading meme templates…</div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 36 }}>
          <p className="muted" style={{ margin: 0 }}>
            No meme templates match your search.
          </p>
        </div>
      ) : (
        <div className="template-grid">
          {filtered.map((tpl) => (
            <article
              key={tpl.id}
              className={`template-card ${tpl.enabled ? '' : 'template-card--disabled'}`}
            >
              <div className="template-card__preview">
                <img
                  src={`/api/assets/templates/${tpl.filename}`}
                  alt={tpl.name}
                  loading="lazy"
                />
              </div>
              <div className="template-card__body">
                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                  <div className="template-card__title">{tpl.name}</div>
                  <span className={`badge ${tpl.enabled ? 'badge-success' : ''}`}>
                    {tpl.enabled ? 'Active' : 'Hidden'}
                  </span>
                </div>
                <div className="row-wrap" style={{ gap: 4 }}>
                  <span className="tag-pill">{tpl.boxes.length} box{tpl.boxes.length === 1 ? '' : 'es'}</span>
                  {tpl.isDefault && <span className="tag-pill">default</span>}
                  {tpl.tags.slice(0, 3).map((tag) => (
                    <span key={tag} className="tag-pill">
                      {tag}
                    </span>
                  ))}
                </div>
                <div className="template-card__actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      setEditing(tpl);
                      setEditorOpen(true);
                    }}
                  >
                    Edit Boxes
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={busyId === tpl.id}
                    onClick={() => handleToggleEnabled(tpl)}
                  >
                    {tpl.enabled ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-outline"
                    disabled={busyId === tpl.id}
                    onClick={() => setDeleting(tpl)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <TemplateEditorDialog
        open={editorOpen}
        template={editing}
        onClose={() => setEditorOpen(false)}
        onSaved={() => {
          setEditorOpen(false);
          onRefresh();
        }}
      />

      <dialog
        ref={deleteDialogRef}
        className="app-dialog app-dialog--narrow"
        aria-labelledby="delete-tpl-title"
        onClose={() => {
          if (deleteDialogRef.current) deleteDialogRef.current.returnValue = '';
          setDeleting(null);
        }}
      >
        <div className="dialog-header">
          <h1 id="delete-tpl-title">Delete Template?</h1>
        </div>
        <div className="dialog-body">
          <p style={{ margin: 0 }}>
            Permanently remove <strong>{deleting?.name}</strong> from the template pool? This cannot be undone.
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
            disabled={deleting !== null && busyId === deleting.id}
            onClick={confirmDelete}
          >
            Delete Template
          </button>
        </div>
      </dialog>
    </div>
  );
}
