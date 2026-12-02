import React, { useEffect, useState } from 'react';
import { getItemAsync } from '../../shims/expo-secure-store';
import Storage from '../../shims/kv-store';
import { PixelIcon } from '../components/PixelIcon';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
}

export function AssistantPage({ torrents, downloads }: { torrents: any[]; downloads: any[] }) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const key = await getItemAsync('maglev.assistant.apiKey');
      setHasKey(Boolean(key));
    })();
  }, []);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setError(null);
    const key = await getItemAsync('maglev.assistant.apiKey');
    if (!key) {
      setError('Add your OpenRouter / OpenAI API key in Settings → Assistant first.');
      return;
    }

    const baseUrl = Storage.getItemSync('maglev.assistant.baseUrl') || 'https://openrouter.ai/api/v1';
    const model = Storage.getItemSync('maglev.assistant.model') || 'openai/gpt-4o-mini';

    const nextMsgs: ChatMsg[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMsgs);
    setInput('');
    setSending(true);

    try {
      const contextSummary = `Active torrents: ${torrents.length}, Active downloads: ${downloads.length}.`;
      const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: `You are Maglev Assistant, helping the user manage torrents, direct downloads, video streams, and subtitles. ${contextSummary}`,
            },
            ...nextMsgs,
          ],
        }),
      });
      const json = (await res.json()) as any;
      const reply = json?.choices?.[0]?.message?.content;
      if (!res.ok || !reply) {
        setError(json?.error?.message || `Provider returned HTTP ${res.status}`);
      } else {
        setMessages([...nextMsgs, { role: 'assistant', content: String(reply) }]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 12 }}>
      {!hasKey && (
        <div className="card" style={{ borderColor: 'var(--warning)', fontSize: 13 }}>
          No API key configured yet. Open <strong>Settings → Assistant</strong> to save an OpenRouter or OpenAI-compatible API key (encrypted via Windows/macOS OS keychain).
        </div>
      )}

      <div className="card" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', textAlign: 'center', margin: 'auto' }}>
            <PixelIcon name="assistant" size={28} />
            <div style={{ marginTop: 8 }}>Ask about your downloads, file formats, or release naming.</div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              style={{
                alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '78%',
                padding: '8px 12px',
                borderRadius: 8,
                background: m.role === 'user' ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'var(--surface-raised)',
                border: '1px solid var(--border)',
                whiteSpace: 'pre-wrap',
                fontSize: 13,
              }}
            >
              {m.content}
            </div>
          ))
        )}
      </div>

      {error && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder="Message Maglev Assistant…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void send();
          }}
        />
        <button className="btn btn-primary" onClick={() => void send()} disabled={sending || !input.trim()}>
          {sending ? 'Thinking…' : 'Send'}
        </button>
      </div>
    </div>
  );
}
