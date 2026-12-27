import { useEffect, useState, type FormEvent } from 'react';
import type { AdminSettings, Topic } from '../types';

interface TopicsSettingsTabProps {
  topics: Topic[];
  settings: AdminSettings | null;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function TopicsSettingsTab({
  topics,
  settings,
  onRefresh,
  onNotify,
}: TopicsSettingsTabProps) {
  const [newTopic, setNewTopic] = useState('');
  const [adding, setAdding] = useState(false);
  const [busyTopicId, setBusyTopicId] = useState<string | null>(null);

  const [profanityEnabled, setProfanityEnabled] = useState(false);
  const [wordsText, setWordsText] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    if (settings) {
      setProfanityEnabled(settings.profanityEnabled);
      setWordsText(settings.profanityWords.join('\n'));
    }
  }, [settings]);

  const handleAddTopic = async (e: FormEvent) => {
    e.preventDefault();
    const text = newTopic.trim();
    if (!text) return;
    setAdding(true);
    try {
      const res = await fetch('/api/admin/topics', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        setNewTopic('');
        onNotify('Topic added.');
        onRefresh();
      }
    } finally {
      setAdding(false);
    }
  };

  const toggleTopic = async (topic: Topic) => {
    setBusyTopicId(topic.id);
    try {
      const res = await fetch(`/api/admin/topics/${topic.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !topic.enabled }),
      });
      if (res.ok) onRefresh();
    } finally {
      setBusyTopicId(null);
    }
  };

  const deleteTopic = async (topic: Topic) => {
    setBusyTopicId(topic.id);
    try {
      const res = await fetch(`/api/admin/topics/${topic.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        onNotify('Topic deleted.');
        onRefresh();
      }
    } finally {
      setBusyTopicId(null);
    }
  };

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    const words = wordsText
      .split(/[\n,]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profanityEnabled,
          profanityWords: words,
        }),
      });
      if (res.ok) {
        onNotify('Moderation settings saved.');
        onRefresh();
      } else {
        onNotify('Failed to save settings.');
      }
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="admin-page-head">
        <div>
          <h1>Topics & Settings</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Curate prompts for Topics mode and manage the optional SFW profanity filter.
          </p>
        </div>
      </div>

      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
          SFW Profanity Filter
        </h2>
        <form onSubmit={saveSettings} className="stack">
          <label className="switch-row">
            <div>
              <div style={{ fontWeight: 700 }}>Enable global profanity masking</div>
              <div className="muted" style={{ fontSize: '0.8rem' }}>
                Applies when a party has SFW filter enabled in the lobby.
              </div>
            </div>
            <input
              type="checkbox"
              checked={profanityEnabled}
              onChange={(e) => setProfanityEnabled(e.target.checked)}
            />
          </label>
          <div className="field">
            <label htmlFor="profanity-words">Blocked Words (one per line or comma-separated)</label>
            <textarea
              id="profanity-words"
              className="textarea mono"
              rows={5}
              value={wordsText}
              onChange={(e) => setWordsText(e.target.value)}
              placeholder="word1&#10;word2"
            />
          </div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={savingSettings}>
              {savingSettings ? 'Saving…' : 'Save Filter Settings'}
            </button>
          </div>
        </form>
      </section>

      <section className="stack-sm">
        <h2 id="topics-table-heading" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
          Topics Pool ({topics.length})
        </h2>

        <form onSubmit={handleAddTopic} className="row" style={{ gap: 8 }}>
          <label htmlFor="new-topic-input" className="sr-only">
            New topic prompt
          </label>
          <input
            id="new-topic-input"
            className="input"
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            placeholder="e.g. When the prod deploy happens on Friday at 5 PM…"
            maxLength={180}
          />
          <button
            type="submit"
            className="btn btn-primary"
            style={{ whiteSpace: 'nowrap' }}
            disabled={adding || !newTopic.trim()}
          >
            {adding ? 'Adding…' : '+ Add Topic'}
          </button>
        </form>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="topics-table-heading"
          className="table-wrapper"
        >
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Prompt</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {topics.map((topic) => (
                <tr key={topic.id}>
                  <th scope="row" style={{ fontWeight: 600 }}>
                    {topic.text}
                  </th>
                  <td data-label="Status">
                    <span className={`badge ${topic.enabled ? 'badge-success' : ''}`}>
                      {topic.enabled ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td data-label="Actions">
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={busyTopicId === topic.id}
                        onClick={() => toggleTopic(topic)}
                      >
                        {topic.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-outline"
                        disabled={busyTopicId === topic.id}
                        onClick={() => deleteTopic(topic)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {topics.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ textAlign: 'center' }} className="muted">
                    No topics yet. Add one above or reseed defaults from Overview.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
