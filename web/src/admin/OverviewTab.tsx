import type { BotStatus } from '../types';

export interface AdminStatusResponse {
  stats: {
    templatesCount: number;
    enabledTemplatesCount: number;
    topicsCount: number;
    activeSessionsCount: number;
    finishedSessionsCount: number;
    totalMemesCount: number;
  };
  bot: BotStatus;
  publicUrl: string;
  emptySessionTtlMs: number;
}

interface OverviewTabProps {
  status: AdminStatusResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onReseed: () => void;
  reseeding: boolean;
  onNavigate: (tab: 'templates' | 'sessions' | 'topics') => void;
}

export function OverviewTab({
  status,
  loading,
  onRefresh,
  onReseed,
  reseeding,
  onNavigate,
}: OverviewTabProps) {
  if (loading && !status) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 36 }}>
        <div className="spinner" style={{ margin: '0 auto 10px' }} />
        <div className="muted">Loading server status…</div>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="alert alert-error">
        <span>Unable to load admin status.</span>
      </div>
    );
  }

  const { stats, bot } = status;
  const ttlMin = Math.round(status.emptySessionTtlMs / 60000);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="admin-page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Live health, Telegram bot connection, and party statistics.
          </p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-ghost" onClick={onRefresh}>
            ↻ Refresh
          </button>
          <button type="button" className="btn btn-primary" disabled={reseeding} onClick={onReseed}>
            {reseeding ? 'Reseeding…' : '✨ Reseed Default Memes'}
          </button>
        </div>
      </div>

      {!bot.configured ? (
        <section className="card" style={{ borderColor: 'color-mix(in srgb, var(--warn) 60%, transparent)' }}>
          <div className="stack-sm">
            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
                🤖 Telegram Bot Not Configured Yet
              </h2>
              <span className="badge badge-warn">Action required</span>
            </div>
            <p style={{ margin: 0 }}>
              Parties are created exclusively from your Telegram bot chat (<code>/newparty</code>). Add{' '}
              <code>TELEGRAM_BOT_TOKEN</code> to Kubernetes Secret <strong>makeitmeme-secrets</strong> in namespace{' '}
              <strong>makeitmeme</strong> and restart the pod:
            </p>
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: 12,
                borderRadius: 10,
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                fontSize: '0.82rem',
                overflowX: 'auto',
              }}
            >
{`kubectl -n makeitmeme create secret generic makeitmeme-secrets \\
  --from-literal=TELEGRAM_BOT_TOKEN="YOUR_BOT_TOKEN" \\
  --dry-run=client -o yaml | kubectl apply -f -
kubectl -n makeitmeme rollout restart deployment/makeitmeme`}
            </pre>
            <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
              You can also create the bot with <strong>@BotFather</strong> and point its Mini App URL to{' '}
              <code>{status.publicUrl}</code>.
            </p>
          </div>
        </section>
      ) : (
        <section className="card row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="row" style={{ gap: 12 }}>
            <span style={{ fontSize: '1.6rem' }} aria-hidden="true">🤖</span>
            <div>
              <div style={{ fontWeight: 800 }}>
                {bot.botName || 'Telegram Bot'}{' '}
                {bot.botUsername ? <span className="muted">@{bot.botUsername}</span> : null}
              </div>
              <div className="muted" style={{ fontSize: '0.84rem' }}>
                Public URL: <code>{status.publicUrl}</code>
                {bot.lastError ? ` · Last error: ${bot.lastError}` : ''}
              </div>
            </div>
          </div>
          <span className={`badge ${bot.connected ? 'badge-success' : 'badge-danger'}`}>
            {bot.connected ? '● Connected' : '● Disconnected'}
          </span>
        </section>
      )}

      <section className="stat-grid">
        <div className="stat-card">
          <span className="stat-card__label">Active Templates</span>
          <span className="stat-card__value">{stats.enabledTemplatesCount}</span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            of {stats.templatesCount} total
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Active Parties</span>
          <span className="stat-card__value">{stats.activeSessionsCount}</span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            Empty auto-delete: {ttlMin} min
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Archived Parties</span>
          <span className="stat-card__value">{stats.finishedSessionsCount}</span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            Completed sessions
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Memes Created</span>
          <span className="stat-card__value">{stats.totalMemesCount}</span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            Across all games
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">Topics Pool</span>
          <span className="stat-card__value">{stats.topicsCount}</span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            For Topics mode
          </span>
        </div>
      </section>

      <section className="card stack-sm">
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>Quick Actions</h2>
        <div className="row-wrap">
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('templates')}>
            🖼️ Manage Meme Templates
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('sessions')}>
            🎮 Inspect Active & Archived Sessions
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('topics')}>
            💬 Edit Topics & SFW Filter
          </button>
        </div>
      </section>
    </div>
  );
}
