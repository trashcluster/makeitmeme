import { useCallback, useEffect, useState } from 'react';
import type { AdminSessionSummary, AdminSettings, MemeTemplate, Topic } from '../types';
import { AdminLogin } from './AdminLogin';
import { OverviewTab, type AdminStatusResponse } from './OverviewTab';
import { TemplatesTab } from './TemplatesTab';
import { SessionsTab } from './SessionsTab';
import { TopicsSettingsTab } from './TopicsSettingsTab';

type AdminTab = 'overview' | 'templates' | 'sessions' | 'topics';

export function AdminApp() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [tab, setTab] = useState<AdminTab>('overview');

  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [templates, setTemplates] = useState<MemeTemplate[]>([]);
  const [activeSessions, setActiveSessions] = useState<AdminSessionSummary[]>([]);
  const [archivedSessions, setArchivedSessions] = useState<AdminSessionSummary[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [settings, setSettings] = useState<AdminSettings | null>(null);

  const [loading, setLoading] = useState(false);
  const [reseeding, setReseeding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2800);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/me', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as { authenticated: boolean };
        setAuthenticated(Boolean(data.authenticated));
      } else {
        setAuthenticated(false);
      }
    } catch {
      setAuthenticated(false);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, tplRes, sessRes, topicsRes, settingsRes] = await Promise.all([
        fetch('/api/admin/status', { credentials: 'include' }),
        fetch('/api/admin/templates', { credentials: 'include' }),
        fetch('/api/admin/sessions', { credentials: 'include' }),
        fetch('/api/admin/topics', { credentials: 'include' }),
        fetch('/api/admin/settings', { credentials: 'include' }),
      ]);

      if (statusRes.status === 401) {
        setAuthenticated(false);
        return;
      }

      if (statusRes.ok) setStatus((await statusRes.json()) as AdminStatusResponse);
      if (tplRes.ok) setTemplates((await tplRes.json()) as MemeTemplate[]);
      if (sessRes.ok) {
        const s = (await sessRes.json()) as {
          active: AdminSessionSummary[];
          archived: AdminSessionSummary[];
        };
        setActiveSessions(s.active);
        setArchivedSessions(s.archived);
      }
      if (topicsRes.ok) setTopics((await topicsRes.json()) as Topic[]);
      if (settingsRes.ok) setSettings((await settingsRes.json()) as AdminSettings);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      loadAll();
    }
  }, [authenticated, loadAll]);

  const handleReseed = async () => {
    setReseeding(true);
    try {
      const res = await fetch('/api/admin/templates/reseed', {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as { templatesAdded: number; topicsAdded: number };
        notify(`Reseeded ${data.templatesAdded} templates and ${data.topicsAdded} topics.`);
        loadAll();
      } else {
        notify('Reseed failed.');
      }
    } finally {
      setReseeding(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
    setAuthenticated(false);
  };

  if (!authChecked) {
    return (
      <main className="login-shell">
        <div className="spinner" aria-label="Loading" />
      </main>
    );
  }

  if (!authenticated) {
    return (
      <AdminLogin
        onSuccess={() => {
          setAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span className="mini-brand-logo" aria-hidden="true">😂</span>
          <div>
            <div className="admin-brand__title">Make It Meme</div>
            <div className="admin-brand__sub">Admin Studio</div>
          </div>
        </div>

        <nav className="admin-nav" aria-label="Admin sections">
          <button
            type="button"
            className={`admin-nav-btn ${tab === 'overview' ? 'admin-nav-btn--active' : ''}`}
            onClick={() => setTab('overview')}
          >
            <span aria-hidden="true">📊</span> Overview
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${tab === 'templates' ? 'admin-nav-btn--active' : ''}`}
            onClick={() => setTab('templates')}
          >
            <span aria-hidden="true">🖼️</span> Memes ({templates.length})
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${tab === 'sessions' ? 'admin-nav-btn--active' : ''}`}
            onClick={() => setTab('sessions')}
          >
            <span aria-hidden="true">🎮</span> Sessions ({activeSessions.length})
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${tab === 'topics' ? 'admin-nav-btn--active' : ''}`}
            onClick={() => setTab('topics')}
          >
            <span aria-hidden="true">💬</span> Topics & Settings
          </button>
        </nav>

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <a className="btn btn-sm btn-ghost" href="/">
            ↗ Open Mini App
          </a>
          <button type="button" className="btn btn-sm btn-danger-outline" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </aside>

      <main className="admin-main">
        {tab === 'overview' && (
          <OverviewTab
            status={status}
            loading={loading}
            onRefresh={loadAll}
            onReseed={handleReseed}
            reseeding={reseeding}
            onNavigate={(next) => setTab(next)}
          />
        )}
        {tab === 'templates' && (
          <TemplatesTab
            templates={templates}
            loading={loading}
            onRefresh={loadAll}
            onReseed={handleReseed}
            reseeding={reseeding}
          />
        )}
        {tab === 'sessions' && (
          <SessionsTab
            active={activeSessions}
            archived={archivedSessions}
            loading={loading}
            onRefresh={loadAll}
            onNotify={notify}
          />
        )}
        {tab === 'topics' && (
          <TopicsSettingsTab
            topics={topics}
            settings={settings}
            onRefresh={loadAll}
            onNotify={notify}
          />
        )}
      </main>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
