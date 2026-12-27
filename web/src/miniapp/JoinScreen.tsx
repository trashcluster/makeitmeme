import { useState, type FormEvent } from 'react';

interface JoinScreenProps {
  isInsideTelegram: boolean;
  botUsername: string | null;
  initialCode?: string;
  errorMessage?: string | null;
  connecting?: boolean;
  onJoin: (code: string) => void;
}

export function JoinScreen({
  isInsideTelegram,
  botUsername,
  initialCode = '',
  errorMessage,
  connecting = false,
  onJoin,
}: JoinScreenProps) {
  const [code, setCode] = useState(initialCode.toUpperCase().slice(0, 6));
  const [localError, setLocalError] = useState<string | null>(null);
  const [previewInfo, setPreviewInfo] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 6) {
      setLocalError('Enter a 6-character party code.');
      return;
    }
    setLocalError(null);
    setChecking(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(cleaned)}/preview`);
      if (res.ok) {
        const data = (await res.json()) as {
          exists: boolean;
          playerCount: number;
          status: string;
        };
        if (!data.exists) {
          setPreviewInfo(null);
          setLocalError('Party not found or already expired. Start a new one in the bot chat with /newparty.');
          setChecking(false);
          return;
        }
        setPreviewInfo(`Joining party (${data.playerCount} player${data.playerCount === 1 ? '' : 's'})…`);
      }
    } catch {
      // Fall through to WebSocket join attempt so transient fetch issues don't block
    } finally {
      setChecking(false);
    }
    onJoin(cleaned);
  };

  if (!isInsideTelegram) {
    return (
      <main className="mini-shell">
        <header className="mini-topbar">
          <div className="mini-brand">
            <span className="mini-brand-logo" aria-hidden="true">😂</span>
            <span>Make It Meme</span>
          </div>
          <a className="btn btn-sm btn-ghost" href="/admin">
            Admin
          </a>
        </header>

        <section className="card mini-hero">
          <div className="mini-hero-emoji" aria-hidden="true">🎭</div>
          <h1 className="display-title" style={{ margin: 0, fontSize: '2rem' }}>
            Play Inside Telegram
          </h1>
          <p className="muted" style={{ margin: 0, maxWidth: '38ch' }}>
            Parties run right inside the Telegram Mini App so everyone can create memes, vote live, and receive the final meme album straight in chat.
          </p>

          {botUsername ? (
            <a
              className="btn btn-lg btn-primary btn-block"
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open @{botUsername} in Telegram
            </a>
          ) : (
            <div className="alert alert-info" style={{ width: '100%', textAlign: 'left' }}>
              <span aria-hidden="true">ℹ️</span>
              <span>
                Open the configured Telegram bot and send <strong>/newparty</strong> to start a game.
              </span>
            </div>
          )}

          <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
            Managing templates, topics, or sessions? <a href="/admin">Open the Admin Dashboard →</a>
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="mini-shell">
      <header className="mini-topbar">
        <div className="mini-brand">
          <span className="mini-brand-logo" aria-hidden="true">😂</span>
          <span>Make It Meme</span>
        </div>
        <span className="badge badge-brand">Mini App</span>
      </header>

      <section className="card mini-hero">
        <div className="mini-hero-emoji" aria-hidden="true">🔥</div>
        <h1 className="display-title" style={{ margin: 0, fontSize: '2rem' }}>
          Join a Party
        </h1>
        <p className="muted" style={{ margin: 0, maxWidth: '34ch' }}>
          Enter the 6-character code shared by your host.
        </p>

        {(errorMessage || localError) && (
          <div className="alert alert-error" style={{ width: '100%', textAlign: 'left' }} role="alert">
            <span aria-hidden="true">⚠️</span>
            <span>{localError || errorMessage}</span>
          </div>
        )}

        {previewInfo && !localError && (
          <div className="alert alert-info" style={{ width: '100%' }}>
            <span>{previewInfo}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack" style={{ width: '100%' }}>
          <label htmlFor="party-code-input" className="sr-only">
            Party code
          </label>
          <input
            id="party-code-input"
            className="code-input"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
              setLocalError(null);
            }}
            placeholder="ABC123"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={6}
            inputMode="text"
          />
          <button
            type="submit"
            className="btn btn-lg btn-primary btn-block"
            disabled={connecting || checking || code.length !== 6}
          >
            {connecting || checking ? 'Joining…' : 'Join Party 🚀'}
          </button>
        </form>

        <div className="alert alert-info" style={{ width: '100%', textAlign: 'left', marginTop: 4 }}>
          <span aria-hidden="true">💬</span>
          <span>
            Start a new party by messaging the bot with <strong>/newparty</strong>!
          </span>
        </div>
      </section>
    </main>
  );
}
