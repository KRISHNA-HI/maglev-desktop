import React, { useRef, useState } from 'react';
import { formatBytes } from '../../../constants/format';
import { PROVIDERS, resolveResult, searchAll, type Category, type MergedResult, type SortKey, type SourceStatus } from '../../../utils/search/aggregate';
import { PixelIcon } from '../components/PixelIcon';

const CATEGORIES: Array<{ id: Category; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'TV' },
  { id: 'anime', label: 'Anime' },
  { id: 'books', label: 'Books' },
  { id: 'music', label: 'Music' },
  { id: 'games', label: 'Games' },
  { id: 'apps', label: 'Apps' },
];

const PROVIDER_NAMES = new Map(PROVIDERS.map((p) => [p.id, p.name]));

export function SearchPage({
  onAddMagnet,
  onAddDirectUrl,
}: {
  onAddMagnet: (magnet: string) => void;
  onAddDirectUrl: (url: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('all');
  const [sort, setSort] = useState<SortKey>('seeders');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<MergedResult[]>([]);
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = async () => {
    const q = query.trim();
    if (!q) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setSearching(true);
    setError(null);
    setResults([]);
    setSources([]);

    try {
      const enabled = PROVIDERS.filter((p) => p.enabledByDefault !== false).map((p) => p.id);
      await searchAll(q, category, {
        enabled,
        sort,
        waitSeconds: 8,
        limit: 50,
        hideDead: true,
        signal: ac.signal,
        onUpdate: (u) => {
          setResults(u.results);
          setSources(u.sources);
        },
      });
    } catch (e) {
      if (!ac.signal.aborted) {
        setError(e instanceof Error ? e.message : 'Search failed');
      }
    } finally {
      if (!ac.signal.aborted) setSearching(false);
    }
  };

  const handleDownload = async (r: MergedResult) => {
    if (r.directUrl) {
      onAddDirectUrl(r.directUrl);
      return;
    }
    if (r.magnet) {
      onAddMagnet(r.magnet);
      return;
    }
    setResolvingId(r.infoHash);
    try {
      const ac = new AbortController();
      const resolved = await resolveResult(r, ac.signal);
      if (resolved.magnet) onAddMagnet(resolved.magnet);
      else if (resolved.directUrl) onAddDirectUrl(resolved.directUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not resolve magnet');
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder="Search torrents across built-in sources…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void runSearch();
          }}
        />
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="seeders">Most seeds</option>
          <option value="size">Largest</option>
          <option value="newest">Newest</option>
          <option value="best">Best match</option>
          <option value="name">Name</option>
        </select>
        {searching ? (
          <button className="btn" onClick={() => abortRef.current?.abort()}>Stop</button>
        ) : (
          <button className="btn btn-primary" onClick={() => void runSearch()}>
            <PixelIcon name="search" size={16} /> Search
          </button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={`btn btn-sm ${category === c.id ? 'btn-primary' : ''}`}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      {sources.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {sources.map((s) => (
            <span
              key={s.providerId}
              className="pill"
              style={{
                borderColor: s.state === 'done' && s.count > 0 ? 'var(--accent)' : undefined,
                color: s.state === 'error' || s.state === 'blocked' ? 'var(--danger)' : 'var(--text-muted)',
              }}
            >
              {PROVIDER_NAMES.get(s.providerId) ?? s.providerId}: {s.state === 'searching' ? '…' : s.count}
            </span>
          ))}
        </div>
      )}

      {error && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {results.map((r) => (
          <div key={r.infoHash} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 13, wordBreak: 'break-word' }}>{r.name}</div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                {r.sizeBytes ? formatBytes(r.sizeBytes) : '—'} ·{' '}
                <span style={{ color: 'var(--accent-text)' }}>{r.seeders ?? 0} seeds</span> ·{' '}
                {r.leechers ?? 0} peers · {r.sources.map((id) => PROVIDER_NAMES.get(id) ?? id).join(', ')}
              </div>
            </div>
            <button
              className="btn btn-sm btn-primary"
              disabled={resolvingId === r.infoHash}
              onClick={() => void handleDownload(r)}
            >
              {resolvingId === r.infoHash ? 'Resolving…' : 'Add'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
