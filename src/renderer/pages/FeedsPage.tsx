import React, { useState } from 'react';
import { formatBytes } from '../../../constants/format';
import { fetchFeed, loadFeeds, saveFeeds, type Feed, type FeedItem } from '../../../utils/feeds';
import { PixelIcon } from '../components/PixelIcon';

export function FeedsPage({ onAddMagnet }: { onAddMagnet: (source: string) => void }) {
  const [feeds, setFeeds] = useState<Feed[]>(() => loadFeeds());
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addFeed = () => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return;
    const next: Feed[] = [
      ...feeds,
      { id: `${Date.now()}`, name: name.trim() || cleanUrl, url: cleanUrl },
    ];
    saveFeeds(next);
    setFeeds(next);
    setName('');
    setUrl('');
  };

  const removeFeed = (id: string) => {
    const next = feeds.filter((f) => f.id !== id);
    saveFeeds(next);
    setFeeds(next);
  };

  const refreshAll = async () => {
    setLoading(true);
    setError(null);
    const collected: FeedItem[] = [];
    for (const f of feeds) {
      try {
        const res = await fetchFeed(f.url);
        for (const item of res.items) {
          collected.push({ ...item, feedId: f.id });
        }
      } catch (e) {
        setError(`${f.name}: ${e instanceof Error ? e.message : 'Failed to load feed'}`);
      }
    }
    collected.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0));
    setItems(collected);
    setLoading(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input className="input" style={{ width: 180 }} placeholder="Feed name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" style={{ flex: 1, minWidth: 220 }} placeholder="https://example.com/rss.xml" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn btn-primary" onClick={addFeed}>Add Feed</button>
        <button className="btn" onClick={() => void refreshAll()} disabled={loading || feeds.length === 0}>
          {loading ? 'Refreshing…' : 'Refresh All'}
        </button>
      </div>

      {feeds.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {feeds.map((f) => (
            <span key={f.id} className="pill" style={{ gap: 6 }}>
              {f.name}
              <button
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
                onClick={() => removeFeed(f.id)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {error && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}

      {items.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
          <PixelIcon name="feeds" size={28} />
          <div style={{ marginTop: 8 }}>Add an RSS torrent feed and click Refresh All to browse releases.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((it) => (
            <div key={it.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{it.title}</div>
                <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                  {it.sizeBytes ? formatBytes(it.sizeBytes) : 'Unknown size'}
                </div>
              </div>
              {it.source && (
                <button className="btn btn-sm btn-primary" onClick={() => onAddMagnet(it.source!)}>
                  Download
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
