import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BotStatus,
  ReactionEmoji,
  SessionConfig,
  SessionStateSnapshot,
  VoteChoice,
} from '../types';
import { useTelegram } from './useTelegram';
import { JoinScreen } from './JoinScreen';
import { LobbyView } from './LobbyView';
import { CreatePhaseView } from './CreatePhaseView';
import { VotePhaseView, type ReactionBurstItem } from './VotePhaseView';
import { RoundResultsView } from './RoundResultsView';
import { PodiumView } from './PodiumView';

type ServerMessage =
  | { type: 'state'; state: SessionStateSnapshot }
  | { type: 'error'; code?: string; message: string }
  | { type: 'reaction_burst'; memeId: string; emoji: string; fromName: string }
  | { type: 'kicked'; message: string }
  | { type: 'pong' };

export function MiniApp() {
  const tg = useTelegram();
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const [activeCode, setActiveCode] = useState<string | null>(tg.startParam);
  const [gameState, setGameState] = useState<SessionStateSnapshot | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [kickedMsg, setKickedMsg] = useState<string | null>(null);
  const [bursts, setBursts] = useState<ReactionBurstItem[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const intentionalCloseRef = useRef(false);

  const myTelegramId = tg.user?.id ? String(tg.user.id) : null;

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; bot?: BotStatus } | null) => {
        if (data?.bot?.botUsername) {
          setBotUsername(data.bot.botUsername);
        }
      })
      .catch(() => {
        // Ignore initial health probe failures
      });
  }, []);

  const sendAction = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    if (!tg.isInsideTelegram || !activeCode) {
      return;
    }

    intentionalCloseRef.current = false;
    setConnecting(true);
    setErrorMsg(null);
    setKickedMsg(null);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    let pingInterval: number | null = null;

    const connect = () => {
      if (intentionalCloseRef.current) return;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        ws.send(
          JSON.stringify({
            type: 'auth',
            initData: tg.initData,
            code: activeCode,
          })
        );
        pingInterval = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      });

      ws.addEventListener('message', (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'state') {
          setConnecting(false);
          setErrorMsg(null);
          setServerOffsetMs(msg.state.serverNow - Date.now());
          setGameState(msg.state);
          if (msg.state.botUsername) {
            setBotUsername(msg.state.botUsername);
          }
        } else if (msg.type === 'error') {
          setConnecting(false);
          setErrorMsg(msg.message);
          tg.haptic.warn();
          if (msg.code === 'SESSION_NOT_FOUND' || msg.code === 'AUTH_FAILED') {
            intentionalCloseRef.current = true;
            setGameState(null);
            setActiveCode(null);
          } else {
            notify(msg.message);
          }
        } else if (msg.type === 'kicked') {
          intentionalCloseRef.current = true;
          setKickedMsg(msg.message || 'You were removed from this party by the host.');
          setGameState(null);
          setActiveCode(null);
          tg.haptic.warn();
        } else if (msg.type === 'reaction_burst') {
          const item: ReactionBurstItem = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            memeId: msg.memeId,
            emoji: msg.emoji,
            fromName: msg.fromName,
            leftPct: 12 + Math.random() * 72,
          };
          setBursts((prev) => [...prev.slice(-18), item]);
          window.setTimeout(() => {
            setBursts((prev) => prev.filter((b) => b.id !== item.id));
          }, 1650);
        }
      });

      ws.addEventListener('close', () => {
        if (pingInterval !== null) {
          window.clearInterval(pingInterval);
          pingInterval = null;
        }
        if (!intentionalCloseRef.current) {
          setConnecting(true);
          reconnectTimerRef.current = window.setTimeout(connect, 2000);
        }
      });
    };

    connect();

    return () => {
      intentionalCloseRef.current = true;
      if (pingInterval !== null) window.clearInterval(pingInterval);
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [tg.isInsideTelegram, tg.initData, activeCode, tg.haptic, notify]);

  const handleJoin = (code: string) => {
    setKickedMsg(null);
    setErrorMsg(null);
    setActiveCode(code);
  };

  const handleLeave = () => {
    intentionalCloseRef.current = true;
    wsRef.current?.close();
    wsRef.current = null;
    setGameState(null);
    setActiveCode(null);
    setErrorMsg(null);
  };

  if (kickedMsg) {
    return (
      <main className="mini-shell">
        <section className="card mini-hero">
          <div className="mini-hero-emoji" aria-hidden="true">🚪</div>
          <h1 className="display-title" style={{ margin: 0, fontSize: '1.8rem' }}>
            Removed from Party
          </h1>
          <p className="muted" style={{ margin: 0 }}>{kickedMsg}</p>
          <button
            type="button"
            className="btn btn-lg btn-primary btn-block"
            onClick={() => setKickedMsg(null)}
          >
            Back to Join Screen
          </button>
        </section>
      </main>
    );
  }

  if (!tg.isInsideTelegram || !activeCode || !gameState) {
    return (
      <JoinScreen
        isInsideTelegram={tg.isInsideTelegram}
        botUsername={botUsername}
        initialCode={activeCode ?? tg.startParam ?? ''}
        errorMessage={errorMsg}
        connecting={connecting}
        onJoin={handleJoin}
      />
    );
  }

  return (
    <main className="mini-shell">
      <header className="mini-topbar">
        <div className="mini-brand">
          <span className="mini-brand-logo" aria-hidden="true">😂</span>
          <span>Make It Meme</span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <span className="badge mono">{gameState.code}</span>
          {connecting && <span className="badge badge-warn">Reconnecting…</span>}
        </div>
      </header>

      {errorMsg && (
        <div className="alert alert-error" role="alert">
          <span aria-hidden="true">⚠️</span>
          <span>{errorMsg}</span>
        </div>
      )}

      {gameState.status === 'lobby' && (
        <LobbyView
          state={gameState}
          myTelegramId={myTelegramId}
          onUpdateConfig={(patch: Partial<SessionConfig>) => {
            tg.haptic.select();
            sendAction({ type: 'update_config', patch });
          }}
          onKickPlayer={(targetTelegramId) => {
            tg.haptic.warn();
            sendAction({ type: 'kick_player', targetTelegramId });
          }}
          onStartGame={() => {
            tg.haptic.success();
            sendAction({ type: 'start_game' });
          }}
          onShareInvite={tg.shareInvite}
          onNotify={notify}
        />
      )}

      {gameState.status === 'creating' && (
        <CreatePhaseView
          state={gameState}
          myTelegramId={myTelegramId}
          serverOffsetMs={serverOffsetMs}
          onUpdateDraft={(captions) => sendAction({ type: 'update_draft', captions })}
          onSubmitMeme={(captions) => {
            tg.haptic.success();
            sendAction({ type: 'submit_meme', captions });
          }}
          onSwapTemplate={() => {
            tg.haptic.tap();
            sendAction({ type: 'swap_template' });
          }}
          onSkipPhase={() => sendAction({ type: 'skip_phase' })}
        />
      )}

      {gameState.status === 'voting' && (
        <VotePhaseView
          state={gameState}
          myTelegramId={myTelegramId}
          serverOffsetMs={serverOffsetMs}
          bursts={bursts}
          onCastVote={(memeId, choice: VoteChoice) => {
            tg.haptic.select();
            sendAction({ type: 'cast_vote', memeId, choice });
          }}
          onToggleBuddy={(memeId) => {
            tg.haptic.success();
            sendAction({ type: 'toggle_buddy', memeId });
          }}
          onSendReaction={(memeId, emoji: ReactionEmoji) => {
            tg.haptic.tap();
            sendAction({ type: 'send_reaction', memeId, emoji });
          }}
          onSkipPhase={() => sendAction({ type: 'skip_phase' })}
        />
      )}

      {gameState.status === 'round_results' && (
        <RoundResultsView
          state={gameState}
          myTelegramId={myTelegramId}
          serverOffsetMs={serverOffsetMs}
          onSkipPhase={() => sendAction({ type: 'skip_phase' })}
        />
      )}

      {gameState.status === 'finished' && (
        <PodiumView state={gameState} onLeave={handleLeave} />
      )}

      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </main>
  );
}
