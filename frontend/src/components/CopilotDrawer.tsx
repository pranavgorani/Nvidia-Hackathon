"use client";

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { Bot, Send, Sparkles, X } from 'lucide-react';
import { api } from '@/lib/api';
import { localTime, message, type CopilotResponse } from '@/lib/types';

interface MessageEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: CopilotResponse;
}

const SUGGESTIONS = [
  'How many leads and pending approvals exist right now?',
  'Summarize workspace workflow status and failures.',
  'Which documents need human review?',
];

export default function CopilotDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<MessageEntry[]>([]);

  async function ask(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    setPrompt('');
    setError('');
    const userId = `u-${Date.now()}`;
    setEntries((prev) => [...prev, { id: userId, role: 'user', text: clean }]);
    setBusy(true);

    try {
      const workflowId =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('workflow') || undefined : undefined;
      const res = await api.intelligence.askCopilot({
        prompt: clean,
        current_route: pathname || '/',
        workflow_id: workflowId,
      });
      setEntries((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: res.answer, response: res },
      ]);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer-panel"
        aria-label="Global AI Copilot"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-head">
          <div className="actions">
            <span className="brand-icon" style={{ width: 32, height: 32 }}>
              <Bot size={17} />
            </span>
            <div>
              <strong style={{ display: 'block' }}>DocuFlow AI Copilot</strong>
              <small className="muted">Context-aware · Route {pathname}</small>
            </div>
          </div>
          <button type="button" className="icon" onClick={onClose} aria-label="Close Copilot">
            <X size={16} />
          </button>
        </div>

        <div className="banner banner-demo" style={{ fontSize: 12 }}>
          Read-only workspace intelligence grounded in tenant data. Sensitive CRM writes always require human approval.
        </div>

        <div className="actions">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="secondary" style={{ fontSize: 12, padding: '6px 10px' }} onClick={() => void ask(s)}>
              <Sparkles size={12} />
              {s}
            </button>
          ))}
        </div>

        <div className="stack" style={{ flex: 1, overflowY: 'auto', paddingRight: 4 }}>
          {entries.length === 0 ? (
            <p className="empty">Ask about leads, pending approvals, workflows, or documents in this workspace.</p>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className={entry.role === 'user' ? 'panel' : 'panel panel-sage'}
                style={{ padding: 12 }}
              >
                <div className="section-head" style={{ marginBottom: 4 }}>
                  <strong style={{ fontSize: 12 }}>{entry.role === 'user' ? 'You' : 'Copilot'}</strong>
                  {entry.response ? (
                    <span className={`tag ${entry.response.used_live_model ? 'ai' : ''}`}>
                      {entry.response.used_live_model ? entry.response.provider.name : 'Grounded summary'}
                    </span>
                  ) : null}
                </div>
                <p style={{ margin: 0, fontSize: 13 }}>{entry.text}</p>
                {entry.response?.citations?.length ? (
                  <div className="actions" style={{ marginTop: 8 }}>
                    {entry.response.citations.map((c) => (
                      <span key={c.id} className="tag mono">
                        {c.type}:{c.label}
                      </span>
                    ))}
                  </div>
                ) : null}
                {entry.response ? (
                  <small className="muted" style={{ display: 'block', marginTop: 6, fontSize: 11 }}>
                    {localTime(entry.response.generated_at)}
                  </small>
                ) : null}
              </div>
            ))
          )}
        </div>

        {error ? <div className="error">{error}</div> : null}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(prompt);
          }}
          className="actions"
        >
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask Copilot about this workspace…"
            style={{ flex: 1 }}
            disabled={busy}
          />
          <button className="primary" disabled={busy || !prompt.trim()} aria-label="Send prompt">
            <Send size={14} />
          </button>
        </form>
      </aside>
    </div>
  );
}
