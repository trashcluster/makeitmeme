import type { GameMode, SessionConfig, SessionStateSnapshot } from '../types';
import { useState } from 'react';

interface LobbyViewProps {
  state: SessionStateSnapshot;
  myTelegramId: string | null;
  onUpdateConfig: (patch: Partial<SessionConfig>) => void;
  onKickPlayer: (targetTelegramId: string) => void;
  onStartGame: () => void;
  onShareInvite: (url: string, text: string) => void;
  onNotify: (msg: string) => void;
}

const MODES: Array<{ id: GameMode; icon: string; title: string; desc: string }> = [
  { id: 'normal', icon: '🎲', title: 'Normal', desc: 'Random template per player' },
  { id: 'same_meme', icon: '👯', title: 'Same Meme', desc: 'Everyone captions one template' },
  { id: 'topics', icon: '💬', title: 'Topics', desc: 'Caption to fit a fun prompt' },
  { id: 'relaxed', icon: '🌴', title: 'Relaxed', desc: 'No scores — pure reactions!' },
];

export function LobbyView({
  state,
  myTelegramId,
  onUpdateConfig,
  onKickPlayer,
  onStartGame,
  onShareInvite,
  onNotify,
}: LobbyViewProps) {
  const isHost = myTelegramId !== null && state.hostTelegramId === myTelegramId;
  const [copied, setCopied] = useState(false);

  const inviteUrl = state.botUsername
    ? `https://t.me/${state.botUsername}?startapp=join_${state.code}`
    : `${window.location.origin}/?code=${state.code}`;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(state.code);
      setCopied(true);
      onNotify(`Copied code ${state.code}!`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify(`Code: ${state.code}`);
    }
  };

  const handleShare = () => {
    onShareInvite(inviteUrl, `Join my Make It Meme party! Code: ${state.code} 😂`);
  };

  const activePlayers = state.players.filter((p) => p.connected);
  const soloPreview = activePlayers.length <= 1;

  return (
    <div className="stack">
      <section className="room-code-card">
        <span style={{ fontSize: '0.78rem', fontWeight: 800, letterSpacing: '0.1em', opacity: 0.9 }}>
          PARTY CODE · TAP TO COPY
        </span>
        <button
          type="button"
          className="room-code-value"
          onClick={copyCode}
          aria-label={`Copy room code ${state.code}`}
        >
          {state.code}
        </button>
        <div className="room-code-actions">
          <button type="button" className="btn btn-sm" onClick={copyCode}>
            {copied ? '✅ Copied' : '📋 Copy Code'}
          </button>
          <button type="button" className="btn btn-sm" onClick={handleShare}>
            📤 Share Invite
          </button>
        </div>
      </section>

      <section className="card stack-sm">
        <div className="row-between">
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
            Players ({state.players.length})
          </h2>
          <span className="badge badge-success">
            {activePlayers.length} online
          </span>
        </div>

        <div className="player-grid">
          {state.players.map((p) => {
            const initial = (p.firstName || '?').slice(0, 1).toUpperCase();
            return (
              <div
                key={p.telegramId}
                className={`player-chip ${p.connected ? '' : 'player-chip--offline'}`}
              >
                {p.avatarUrl ? (
                  <img src={p.avatarUrl} alt="" className="player-avatar" />
                ) : (
                  <div className="player-avatar" aria-hidden="true">
                    {initial}
                  </div>
                )}
                <div className="player-chip__meta">
                  <div className="player-chip__name">
                    {p.isHost ? '👑 ' : ''}
                    {p.firstName}
                  </div>
                  <div className="player-chip__sub">
                    {p.telegramId === myTelegramId
                      ? 'You'
                      : p.connected
                        ? 'Ready'
                        : 'Offline'}
                  </div>
                </div>
                {isHost && p.telegramId !== myTelegramId && (
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 28, height: 28, fontSize: '0.78rem' }}
                    aria-label={`Kick ${p.firstName}`}
                    title={`Kick ${p.firstName}`}
                    onClick={() => onKickPlayer(p.telegramId)}
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="card stack">
        <div className="row-between">
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>Game Settings</h2>
          {!isHost && <span className="badge">Host controls</span>}
        </div>

        <div className="mode-grid">
          {MODES.map((m) => {
            const selected = state.config.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={!isHost}
                onClick={() => onUpdateConfig({ mode: m.id })}
                className={`mode-card mode-card--${m.id} ${selected ? 'mode-card--selected' : ''}`}
                aria-pressed={selected}
              >
                <span className="mode-card__icon" aria-hidden="true">{m.icon}</span>
                <span className="mode-card__title">{m.title}</span>
                <span className="mode-card__desc">{m.desc}</span>
              </button>
            );
          })}
        </div>

        <div className="config-sliders">
          <div className="field">
            <label htmlFor="cfg-rounds">Rounds</label>
            <select
              id="cfg-rounds"
              className="select"
              disabled={!isHost}
              value={state.config.rounds}
              onChange={(e) => onUpdateConfig({ rounds: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((r) => (
                <option key={r} value={r}>
                  {r} {r === 1 ? 'round' : 'rounds'}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cfg-create">Caption</label>
            <select
              id="cfg-create"
              className="select"
              disabled={!isHost}
              value={state.config.createSeconds}
              onChange={(e) => onUpdateConfig({ createSeconds: Number(e.target.value) })}
            >
              {[30, 45, 60, 75, 90, 120].map((s) => (
                <option key={s} value={s}>
                  {s}s
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cfg-vote">Vote</label>
            <select
              id="cfg-vote"
              className="select"
              disabled={!isHost}
              value={state.config.voteSeconds}
              onChange={(e) => onUpdateConfig({ voteSeconds: Number(e.target.value) })}
            >
              {[10, 15, 20, 25, 30, 45].map((s) => (
                <option key={s} value={s}>
                  {s}s
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="switch-row">
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>SFW filter</div>
            <div className="muted" style={{ fontSize: '0.78rem' }}>
              Mask profanity on submitted captions
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!isHost}
            checked={state.config.sfwFilter}
            onChange={(e) => onUpdateConfig({ sfwFilter: e.target.checked })}
          />
        </label>
      </section>

      {isHost ? (
        <div className="stack-sm">
          {soloPreview && (
            <div className="alert alert-warn">
              <span aria-hidden="true">👀</span>
              <span>
                <strong>Solo preview mode:</strong> you can start right now to test meme creation, or invite friends first.
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn btn-lg btn-party btn-block"
            onClick={onStartGame}
          >
            Start Game 🎉
          </button>
        </div>
      ) : (
        <div className="card" style={{ textAlign: 'center', fontWeight: 700 }}>
          ⏳ Waiting for the host to start the game…
        </div>
      )}
    </div>
  );
}
