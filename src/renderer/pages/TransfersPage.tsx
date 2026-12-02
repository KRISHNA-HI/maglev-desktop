import React, { useMemo, useState } from 'react';
import { formatCompactAmount, formatEta, formatSpeed } from '../../../constants/format';
import { desktop } from '../../shims/desktopBridge';
import { maglevEngine } from '../../shims/maglev-engine';
import { PixelIcon } from '../components/PixelIcon';

type Filter = 'all' | 'active' | 'seeding' | 'done' | 'paused';

export function TransfersPage({
  torrents,
  downloads,
  engineAvailable,
  engineError,
  onOpenAddTorrent,
  onOpenAddLink,
  onSelectDetail,
  onRefresh,
}: {
  torrents: any[];
  downloads: any[];
  engineAvailable: boolean;
  engineError: string | null;
  onOpenAddTorrent: () => void;
  onOpenAddLink: () => void;
  onSelectDetail: (item: { kind: 'torrent' | 'download'; raw: any }) => void;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    const tItems = torrents.map((t) => ({
      kind: 'torrent' as const,
      id: `t:${t.id}`,
      name: t.name || t.id,
      state: String(t.state || 'INITIALIZING'),
      downBps: t.downBps || 0,
      upBps: t.upBps || 0,
      doneBytes: t.progressBytes || 0,
      totalBytes: t.totalBytes || 0,
      etaSecs: t.etaSecs ?? -1,
      peersLive: t.peersLive ?? 0,
      peersSeen: t.peersSeen,
      folder: t.outputFolder,
      error: t.error?.message || null,
      addedAt: t.addedAt || 0,
      raw: t,
    }));

    const dItems = downloads.map((d) => ({
      kind: 'download' as const,
      id: `d:${d.id}`,
      name: d.name || d.urlDisplay || d.url,
      state: String(d.state || 'resolving').toUpperCase(),
      downBps: d.downBps || 0,
      upBps: 0,
      doneBytes: d.downloaded ?? d.downloadedBytes ?? 0,
      totalBytes: d.size ?? d.totalBytes ?? 0,
      etaSecs: d.eta ?? d.etaSecs ?? -1,
      peersLive: 0,
      peersSeen: null,
      folder: d.folder,
      error: d.error?.message || null,
      addedAt: d.addedAt || 0,
      raw: d,
    }));

    const merged = [...tItems, ...dItems].sort((a, b) => b.addedAt - a.addedAt);
    const q = query.trim().toLowerCase();

    return merged.filter((item) => {
      if (q && !item.name.toLowerCase().includes(q)) return false;
      if (filter === 'active') return ['INITIALIZING', 'RESOLVING', 'QUEUED', 'DOWNLOADING', 'CHECKING', 'MOVING', 'VERIFYING'].includes(item.state);
      if (filter === 'seeding') return item.state === 'SEEDING';
      if (filter === 'done') return item.state === 'COMPLETED' || item.state === 'FINISHED';
      if (filter === 'paused') return item.state === 'PAUSED' || item.state === 'ERROR' || item.state === 'NEEDS_LINK';
      return true;
    });
  }, [torrents, downloads, filter, query]);

  const pauseAll = async () => {
    await Promise.all([
      ...torrents.map((t) => maglevEngine.pause(t.id)),
      ...downloads.map((d) => maglevEngine.pauseDownload(d.id)),
    ]);
    onRefresh();
  };

  const resumeAll = async () => {
    await Promise.all([
      ...torrents.map((t) => maglevEngine.resume(t.id)),
      ...downloads.map((d) => maglevEngine.resumeDownload(d.id)),
    ]);
    onRefresh();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {!engineAvailable && (
        <div className="card" style={{ borderColor: 'var(--warning)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <strong style={{ color: 'var(--warning)' }}>Native Rust engine not loaded</strong>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
              {engineError || 'Build native/maglev-node to enable torrent & HTTP downloads.'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            {desktop().platform === 'win32' && (
              <button className="btn btn-sm" onClick={() => void desktop().openSmartAppControl()}>
                Smart App Control
              </button>
            )}
            <button className="btn btn-sm" onClick={() => void maglevEngine.init()}>Retry Engine</button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(['all', 'active', 'seeding', 'done', 'paused'] as Filter[]).map((f) => (
            <button
              key={f}
              className={`btn btn-sm ${filter === f ? 'btn-primary' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f[0].toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input"
            style={{ width: 210, height: 30 }}
            placeholder="Filter transfers…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn btn-sm" onClick={() => void pauseAll()} title="Pause all">
            <PixelIcon name="pause" size={14} /> Pause all
          </button>
          <button className="btn btn-sm" onClick={() => void resumeAll()} title="Resume all">
            <PixelIcon name="play" size={14} /> Resume all
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 36, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <PixelIcon name="transfers" size={32} color="var(--text-muted)" />
          <div className="heading" style={{ fontSize: 16, fontWeight: 700 }}>No transfers yet</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 420 }}>
            Add a magnet link, .torrent file, direct file URL, YouTube/video page, or sniff media from the built-in browser.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={onOpenAddTorrent}>
              <PixelIcon name="magnet" size={16} /> Add Torrent
            </button>
            <button className="btn" onClick={onOpenAddLink}>
              <PixelIcon name="link" size={16} /> Add Link / Video
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((item) => {
            const pct = item.totalBytes > 0 ? Math.min(100, (item.doneBytes / item.totalBytes) * 100) : 0;
            const isPaused = item.state === 'PAUSED' || item.state === 'ERROR' || item.state === 'NEEDS_LINK';
            const isDone = item.state === 'COMPLETED' || item.state === 'FINISHED' || item.state === 'SEEDING';
            return (
              <div
                key={item.id}
                className="card"
                style={{ display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer' }}
                onClick={() => onSelectDetail({ kind: item.kind, raw: item.raw })}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <PixelIcon
                        name={item.kind === 'torrent' ? 'magnet' : 'download'}
                        size={16}
                        color={isDone ? 'var(--accent-text)' : 'var(--download)'}
                      />
                      <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.name}
                      </span>
                      <span className="pill">{item.state}</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                    {isPaused ? (
                      <button
                        className="btn btn-sm"
                        onClick={async () => {
                          if (item.kind === 'torrent') await maglevEngine.resume(item.raw.id);
                          else await maglevEngine.resumeDownload(item.raw.id);
                          onRefresh();
                        }}
                      >
                        <PixelIcon name="play" size={14} />
                      </button>
                    ) : (
                      <button
                        className="btn btn-sm"
                        onClick={async () => {
                          if (item.kind === 'torrent') await maglevEngine.pause(item.raw.id);
                          else await maglevEngine.pauseDownload(item.raw.id);
                          onRefresh();
                        }}
                      >
                        <PixelIcon name="pause" size={14} />
                      </button>
                    )}
                    {item.folder && (
                      <button
                        className="btn btn-sm"
                        title="Open folder"
                        onClick={() => void desktop().showInFolder(item.folder)}
                      >
                        <PixelIcon name="folder" size={14} />
                      </button>
                    )}
                    <button
                      className="btn btn-sm btn-danger"
                      title="Remove"
                      onClick={async () => {
                        if (item.kind === 'torrent') await maglevEngine.delete(item.raw.id, false);
                        else await maglevEngine.removeDownload(item.raw.id, false);
                        onRefresh();
                      }}
                    >
                      <PixelIcon name="trash" size={14} />
                    </button>
                  </div>
                </div>

                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${pct}%`,
                      background: isDone ? 'var(--accent)' : item.state === 'ERROR' ? 'var(--danger)' : 'var(--download)',
                    }}
                  />
                </div>

                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)' }}>
                  <span>
                    {formatCompactAmount(item.doneBytes, item.totalBytes)} ({pct.toFixed(1)}%)
                    {item.kind === 'torrent' ? ` · ${item.peersLive} peers` : ''}
                  </span>
                  <span>
                    ↓ {formatSpeed(item.downBps)}
                    {item.kind === 'torrent' ? ` · ↑ ${formatSpeed(item.upBps)} · ETA ${formatEta(item.etaSecs)}` : ''}
                  </span>
                </div>

                {item.error && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{item.error}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
