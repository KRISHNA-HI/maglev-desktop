import React, { useEffect, useState } from 'react';
import { formatBytes, formatEta, formatSpeed } from '../../../constants/format';
import { buildQuery } from '../../../utils/subtitles/search';
import { SUBTITLE_PROVIDERS as SUB_PROVIDERS } from '../../../utils/subtitles/providers/index';
import { desktop } from '../../shims/desktopBridge';
import { maglevEngine, settingsStore } from '../../shims/maglev-engine';
import { PixelIcon } from './PixelIcon';

export function DetailModal({
  item,
  onClose,
  onRefresh,
}: {
  item: { kind: 'torrent' | 'download'; raw: any };
  onClose: () => void;
  onRefresh: () => void;
}) {
  const [detail, setDetail] = useState<any>(null);
  const [bitfield, setBitfield] = useState<number[]>([]);
  const [newTracker, setNewTracker] = useState('');
  const [subResults, setSubResults] = useState<any[]>([]);
  const [searchingSubs, setSearchingSubs] = useState(false);
  const [subMsg, setSubMsg] = useState<string | null>(null);

  useEffect(() => {
    if (item.kind !== 'torrent') return;
    let active = true;
    const load = async () => {
      const [d, bf] = await Promise.all([
        maglevEngine.getDetail(item.raw.id),
        maglevEngine.getPieceBitfield(item.raw.id),
      ]);
      if (!active) return;
      if (d.ok) setDetail(d);
      setBitfield(bf);
    };
    void load();
    const timer = setInterval(() => void load(), 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [item.kind, item.raw.id]);

  const handleFindSubtitles = async (fileName: string, sizeBytes: number) => {
    setSearchingSubs(true);
    setSubResults([]);
    setSubMsg(null);
    const langs = settingsStore.getSettings().subtitles.languages;
    const query = buildQuery({ fileName, videoBytes: sizeBytes }, langs.length ? langs : ['en']);
    const controller = new AbortController();
    const found: any[] = [];
    await Promise.allSettled(
      SUB_PROVIDERS.filter((p) => p.enabledByDefault).slice(0, 6).map(async (p) => {
        try {
          const mirror = p.mirrors[0];
          if (!mirror) return;
          const list = await p.search(query, { signal: controller.signal, baseUrl: mirror });
          for (const c of list.slice(0, 4)) found.push({ candidate: c, provider: p, mirror });
        } catch {
          // skip failing provider
        }
      }),
    );
    setSubResults(found);
    if (found.length === 0) setSubMsg('No matching subtitles found across enabled providers.');
    setSearchingSubs(false);
  };

  const raw = item.kind === 'torrent' ? (detail?.snapshot ?? item.raw) : item.raw;
  const folder = item.kind === 'torrent' ? raw.outputFolder : raw.folder;
  const isVideoDownload = item.kind === 'download' && /\.(mp4|mkv|webm|avi|mov|m4v)$/i.test(raw.name || '');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 'min(780px, 100%)' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="heading" style={{ fontSize: 16, fontWeight: 700, wordBreak: 'break-word' }}>{raw.name}</div>
            <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              {item.kind === 'torrent' ? raw.state : String(raw.state || '').toUpperCase()} · ↓ {formatSpeed(raw.downBps || 0)}
              {item.kind === 'torrent'
                ? ` · ↑ ${formatSpeed(raw.upBps || 0)} · ETA ${formatEta(raw.etaSecs ?? -1)}`
                : ` · ${formatBytes(raw.downloaded ?? raw.downloadedBytes ?? 0)} / ${formatBytes(raw.size ?? raw.totalBytes ?? 0)}${(raw.eta ?? raw.etaSecs ?? -1) > 0 ? ` · ETA ${formatEta(raw.eta ?? raw.etaSecs)}` : ''}`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {isVideoDownload && (
              <button
                className="btn btn-sm"
                onClick={() => void handleFindSubtitles(raw.name || '', raw.size ?? raw.totalBytes ?? 0)}
              >
                <PixelIcon name="subtitles" size={14} /> Subs
              </button>
            )}
            {folder && (
              <button className="btn btn-sm" onClick={() => void desktop().showInFolder(folder)}>
                <PixelIcon name="folder" size={14} /> Open Folder
              </button>
            )}
            <button className="btn btn-sm" onClick={onClose}>Close</button>
          </div>
        </div>

        {item.kind === 'torrent' && bitfield.length > 0 && (
          <div className="card">
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)' }}>
              Piece Map ({detail?.pieceCount ?? 0} pieces)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(32, 1fr)', gap: 2 }}>
              {bitfield.slice(0, 256).map((cell, i) => (
                <div
                  key={i}
                  style={{
                    height: 8,
                    borderRadius: 1,
                    background:
                      cell === 1 ? 'var(--accent)' : cell === 2 ? 'var(--download)' : 'var(--border)',
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {item.kind === 'torrent' && detail?.files && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
              Files ({detail.files.length})
            </div>
            <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {detail.files.map((f: any) => {
                const isVideo = /\.(mp4|mkv|webm|avi|mov|m4v)$/i.test(f.path);
                const doneBytes = f.progressBytes ?? f.downloadedBytes ?? 0;
                const totalBytes = f.length || 0;
                const pct = totalBytes > 0 ? Math.min(100, Math.round((doneBytes / totalBytes) * 100)) : 0;
                return (
                  <div key={f.index} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.path}</div>
                      <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                        {formatBytes(doneBytes)} / {formatBytes(totalBytes)} ({pct}%)
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      {isVideo && (
                        <button
                          className="btn btn-sm"
                          onClick={() => void handleFindSubtitles(f.path.split(/[\\/]/).pop() || f.path, f.length || 0)}
                        >
                          <PixelIcon name="subtitles" size={14} /> Subs
                        </button>
                      )}
                      <select
                        className="select"
                        style={{ height: 28, fontSize: 11 }}
                        value={f.included === false ? 'skip' : f.priority || 'normal'}
                        onChange={async (e) => {
                          await maglevEngine.setFilePriorities(raw.id, [{ index: f.index, priority: e.target.value }]);
                          onRefresh();
                        }}
                      >
                        <option value="first">First</option>
                        <option value="normal">Normal</option>
                        <option value="skip">Skip</option>
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {(searchingSubs || subResults.length > 0 || subMsg) && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>Subtitles</div>
            {searchingSubs && <div style={{ fontSize: 12 }}>Searching subtitle providers…</div>}
            {subMsg && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{subMsg}</div>}
            {subResults.map((s, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, gap: 8 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  [{s.candidate.language}] {s.candidate.releaseName} ({s.provider.name})
                </span>
                <button
                  className="btn btn-sm"
                  onClick={async () => {
                    try {
                      const ac = new AbortController();
                      const payload = await s.provider.download(s.candidate, { signal: ac.signal, baseUrl: s.mirror });
                      const ext = payload.kind === 'zip' ? 'zip' : payload.format;
                      const blob = new Blob([payload.bytes], { type: 'application/octet-stream' });
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(blob);
                      a.download = `${s.candidate.releaseName || 'subtitle'}.${ext}`;
                      a.click();
                    } catch (e) {
                      setSubMsg(e instanceof Error ? e.message : 'Subtitle download failed');
                    }
                  }}
                >
                  Save
                </button>
              </div>
            ))}
          </div>
        )}

        {item.kind === 'torrent' && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                Trackers ({detail?.trackers?.length ?? 0}) · Peers ({raw.peersLive ?? 0})
              </span>
              <button className="btn btn-sm" onClick={() => void maglevEngine.reannounce(raw.id)}>
                <PixelIcon name="reannounce" size={14} /> Reannounce
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                style={{ flex: 1, height: 30 }}
                placeholder="Add tracker URL (udp:// or https://)"
                value={newTracker}
                onChange={(e) => setNewTracker(e.target.value)}
              />
              <button
                className="btn btn-sm"
                onClick={async () => {
                  if (!newTracker.trim()) return;
                  await maglevEngine.addTrackers(raw.id, [newTracker.trim()]);
                  setNewTracker('');
                }}
              >
                Add
              </button>
            </div>
            {detail?.trackers && (
              <div style={{ maxHeight: 110, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {detail.trackers.map((t: any, i: number) => (
                  <div key={i} className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.url}</span>
                    <span>{t.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
