import { useEffect, useRef, useState } from 'react';
import type { SessionStateSnapshot } from '../types';
import { MemeCanvas } from '../components/MemeCanvas';
import { TimerRing } from '../components/TimerRing';

interface CreatePhaseViewProps {
  state: SessionStateSnapshot;
  myTelegramId: string | null;
  serverOffsetMs: number;
  onUpdateDraft: (captions: string[]) => void;
  onSubmitMeme: (captions: string[]) => void;
  onSwapTemplate: () => void;
  onSkipPhase: () => void;
}

export function CreatePhaseView({
  state,
  myTelegramId,
  serverOffsetMs,
  onUpdateDraft,
  onSubmitMeme,
  onSwapTemplate,
  onSkipPhase,
}: CreatePhaseViewProps) {
  const draft = state.myDraft;
  const isHost = myTelegramId !== null && state.hostTelegramId === myTelegramId;
  const [captions, setCaptions] = useState<string[]>(draft?.captions ?? []);
  const [editingAfterSubmit, setEditingAfterSubmit] = useState(false);
  const [activeBox, setActiveBox] = useState<number | null>(0);
  const inputRefs = useRef<Array<HTMLTextAreaElement | null>>([]);
  const debounceRef = useRef<number | null>(null);
  const lastDraftKeyRef = useRef<string>('');

  const draftKey = draft
    ? `${state.currentRound}:${draft.template.id}:${draft.template.boxes.length}`
    : '';

  useEffect(() => {
    if (!draft) return;
    if (draftKey !== lastDraftKeyRef.current) {
      lastDraftKeyRef.current = draftKey;
      const padded = draft.template.boxes.map((_, i) => draft.captions[i] ?? '');
      setCaptions(padded);
      setEditingAfterSubmit(false);
      setActiveBox(0);
    }
  }, [draftKey, draft]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  if (!draft) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 28 }}>
        <div className="spinner" style={{ margin: '0 auto 12px' }} />
        <div style={{ fontWeight: 700 }}>Loading your meme template…</div>
      </div>
    );
  }

  const isLocked = draft.submitted && !editingAfterSubmit;

  const handleCaptionChange = (index: number, value: string) => {
    const next = draft.template.boxes.map((_, i) => (i === index ? value : captions[i] ?? ''));
    setCaptions(next);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      onUpdateDraft(next);
    }, 300);
  };

  const handleSelectBox = (index: number) => {
    if (isLocked) return;
    setActiveBox(index);
    const el = inputRefs.current[index];
    if (el) {
      el.focus({ preventScroll: false });
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSubmit = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const payload = draft.template.boxes.map((_, i) => (captions[i] ?? '').trim());
    onSubmitMeme(payload);
    setEditingAfterSubmit(false);
  };

  const hasAnyCaption = captions.some((c) => c.trim().length > 0);

  return (
    <div className="stack">
      <div className="card phase-header">
        <div className="phase-header__info">
          <div className="row-wrap" style={{ gap: 6 }}>
            <span className="badge badge-brand">
              Round {state.currentRound} / {state.totalRounds}
            </span>
            <span className="badge badge-success">
              {state.submittedCount}/{state.totalPlayers} ready
            </span>
          </div>
          <h2 style={{ marginTop: 6 }}>Caption Your Meme!</h2>
        </div>
        <TimerRing
          endsAt={state.phaseEndsAt}
          totalSeconds={state.config.createSeconds}
          serverOffsetMs={serverOffsetMs}
        />
      </div>

      {state.topicText && (
        <div className="topic-banner">
          <div className="topic-banner__eyebrow">Round Topic</div>
          <div className="topic-banner__text">{state.topicText}</div>
        </div>
      )}

      <MemeCanvas
        imageUrl={draft.template.imageUrl}
        alt={draft.template.name}
        boxes={draft.template.boxes}
        captions={captions}
        editable={!isLocked}
        activeBoxIndex={activeBox}
        onSelectBox={handleSelectBox}
        showPlaceholders
      />

      <div className="row-between">
        <span className="muted" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
          {draft.template.name} · Tap a box on the meme to edit
        </span>
        {draft.swapsRemaining > 0 && state.config.mode !== 'same_meme' && !isLocked && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onSwapTemplate}
          >
            🔄 Swap ({draft.swapsRemaining})
          </button>
        )}
      </div>

      <section className="card stack">
        {draft.template.boxes.map((box, index) => (
          <div className="field" key={box.id || index}>
            <label htmlFor={`caption-box-${index}`}>
              Box {index + 1}
              {box.placeholder ? ` — ${box.placeholder}` : ''}
            </label>
            <textarea
              id={`caption-box-${index}`}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              className="textarea"
              rows={2}
              maxLength={140}
              disabled={isLocked}
              value={captions[index] ?? ''}
              placeholder={box.placeholder || `Write caption ${index + 1}…`}
              onFocus={() => setActiveBox(index)}
              onChange={(e) => handleCaptionChange(index, e.target.value)}
            />
          </div>
        ))}

        {isLocked ? (
          <div className="stack-sm">
            <div className="alert alert-success">
              <span aria-hidden="true">✅</span>
              <span>
                Submitted! Waiting for the other players ({state.submittedCount}/{state.totalPlayers} ready).
              </span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => setEditingAfterSubmit(true)}
            >
              ✏️ Edit Caption
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-lg btn-party btn-block"
            onClick={handleSubmit}
          >
            {hasAnyCaption ? 'Submit Meme ✅' : 'Submit Blank Meme'}
          </button>
        )}
      </section>

      {isHost && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          style={{ alignSelf: 'center' }}
          onClick={onSkipPhase}
        >
          ⏭️ Move to voting now
        </button>
      )}
    </div>
  );
}
