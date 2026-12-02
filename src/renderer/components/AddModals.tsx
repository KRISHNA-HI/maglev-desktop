import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatBytes } from '../../../constants/format';
import { buildVideoSiteInfo, isVideoPageUrl, type VideoSiteInfo } from '../../../utils/videoSites';
import { desktop } from '../../shims/desktopBridge';
import { maglevEngine, settingsStore } from '../../shims/maglev-engine';
import { PixelIcon } from './PixelIcon';

interface FileMeta {
  index: number;
  path: string;
  sizeBytes: number;
}

export function AddTorrentModal({
  initialSource = '',
  onClose,
  onAdded,
}: {
  initialSource?: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [source, setSource] = useState(initialSource);
  const [folder, setFolder] = useState(settingsStore.getSettings().downloadFolder?.uri || '');
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [resolving, setResolving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ name: string; totalBytes: number; files: FileMeta[] } | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [sequential, setSequential] = useState(false);

  useEffect(() => {
    void (async () => {
      const def = folder || (await desktop().getDefaultDownloadDir());
      if (!folder) setFolder(def);
      const fs = await desktop().getFreeSpace(def);
      setFreeBytes(fs.availableBytes);
    })();
  }, [folder]);

  const handlePickTorrent = async () => {
    const file = await desktop().pickTorrentFile();
    if (file) {
      setSource(file);
      void handleResolve(file);
    }
  };

  const handlePickFolder = async () => {
    const picked = await desktop().pickFolder(folder);
    if (picked) {
      setFolder(picked.uri);
    }
  };

  const handleResolve = async (override?: string) => {
    const src = (override ?? source).trim();
    if (!src) return;
    setError(null);
    setResolving(true);
    try {
      const res = await maglevEngine.resolveMetadata(src, 45_000);
      if (!res.ok) {
        setError(res.message || 'Could not resolve torrent metadata');
        return;
      }
      const files: FileMeta[] = Array.isArray(res.files) ? res.files : [];
      setMeta({
        name: res.name || 'Torrent',
        totalBytes: res.totalBytes || files.reduce((a, f) => a + (f.sizeBytes || 0), 0),
        files,
      });
      setSelected(new Set(files.map((f) => f.index)));
    } finally {
      setResolving(false);
    }
  };

  const handleAdd = async () => {
    const src = source.trim();
    if (!src) return;
    setError(null);
    setAdding(true);
    try {
      const opts: Record<string, unknown> = { outputFolder: folder || undefined, sequential };
      if (meta && selected.size > 0 && selected.size < meta.files.length) {
        opts.includedFiles = Array.from(selected);
      }
      const res = await maglevEngine.addTorrent(src, opts);
      if (!res.ok) {
        setError(res.message || 'Failed to add torrent');
        return;
      }
      onAdded();
      onClose();
    } finally {
      setAdding(false);
    }
  };

  const selectedBytes = meta
    ? meta.files.filter((f) => selected.has(f.index)).reduce((a, f) => a + (f.sizeBytes || 0), 0)
    : 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="heading" style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <PixelIcon name="magnet" size={18} color="var(--accent-text)" />
            Add Torrent / Magnet
          </div>
          <button className="btn btn-sm" onClick={onClose}>Close</button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Paste magnet:?xt=..., torrent URL, or pick a .torrent file"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <button className="btn" onClick={handlePickTorrent} title="Pick .torrent file">
            <PixelIcon name="file" size={16} /> .torrent
          </button>
          <button className="btn" onClick={() => void handleResolve()} disabled={resolving || !source.trim()}>
            {resolving ? 'Resolving…' : 'Inspect'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input className="input" style={{ flex: 1 }} value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Save folder" />
          <button className="btn" onClick={handlePickFolder}>
            <PixelIcon name="folder" size={16} /> Browse
          </button>
        </div>

        {freeBytes !== null && (
          <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Free space: {formatBytes(freeBytes)}
            {meta ? ` · Selected: ${formatBytes(selectedBytes)}` : ''}
          </div>
        )}

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
          <input type="checkbox" checked={sequential} onChange={(e) => setSequential(e.target.checked)} />
          Download pieces sequentially (for streaming while downloading)
        </label>

        {meta && (
          <div className="card" style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <strong style={{ fontSize: 13 }}>{meta.name}</strong>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-sm" onClick={() => setSelected(new Set(meta.files.map((f) => f.index)))}>All</button>
                <button className="btn btn-sm" onClick={() => setSelected(new Set())}>None</button>
              </div>
            </div>
            {meta.files.map((f) => (
              <label key={f.index} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, cursor: 'pointer' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <input
                    type="checkbox"
                    checked={selected.has(f.index)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(f.index);
                      else next.delete(f.index);
                      setSelected(next);
                    }}
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.path}</span>
                </span>
                <span className="mono" style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{formatBytes(f.sizeBytes)}</span>
              </label>
            ))}
          </div>
        )}

        {error && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void handleAdd()} disabled={adding || !source.trim()}>
            {adding ? 'Adding…' : 'Start Torrent'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AddLinkModal({
  initialUrl = '',
  initialHeaders,
  onClose,
  onAdded,
}: {
  initialUrl?: string;
  initialHeaders?: { referer?: string | null; userAgent?: string | null; cookies?: string | null; name?: string | null };
  onClose: () => void;
  onAdded: () => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [folder, setFolder] = useState(settingsStore.getSettings().downloadFolder?.uri || '');
  const [name, setName] = useState(initialHeaders?.name || '');
  const [probing, setProbing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [installingYtDlp, setInstallingYtDlp] = useState(false);
  const [needsYtDlp, setNeedsYtDlp] = useState(false);
  const [hasFfmpeg, setHasFfmpeg] = useState(true);
  const [installingFfmpeg, setInstallingFfmpeg] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [probeInfo, setProbeInfo] = useState<{ size?: number | null; resumable?: boolean; streamKind?: string } | null>(null);
  const [streamProbe, setStreamProbe] = useState<{ kind: 'hls' | 'dash'; variants: any[]; audioTracks: any[] } | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [videoSite, setVideoSite] = useState<VideoSiteInfo | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string>('');
  const autoProbedRef = useRef(false);

  useEffect(() => {
    void (async () => {
      if (!folder) setFolder(await desktop().getDefaultDownloadDir());
      const vs = await desktop().videoSitesStatus();
      setHasFfmpeg(Boolean(vs.ffmpegPath));
    })();
  }, [folder]);

  const buildHeadersObj = useCallback(() => {
    const headers: Record<string, string> = {};
    if (initialHeaders?.referer) headers.Referer = initialHeaders.referer;
    if (initialHeaders?.userAgent) headers['User-Agent'] = initialHeaders.userAgent;
    if (initialHeaders?.cookies) headers.Cookie = initialHeaders.cookies;
    return headers;
  }, [initialHeaders]);

  const handleProbe = useCallback(async (overrideUrl?: string) => {
    const target = (overrideUrl ?? url).trim();
    if (!target) return;
    setError(null);
    setNeedsYtDlp(false);
    setProbeInfo(null);
    setStreamProbe(null);
    setVideoSite(null);
    setProbing(true);
    try {
      const headers = buildHeadersObj();
      const lower = target.toLowerCase();

      if (isVideoPageUrl(target)) {
        const yt = await maglevEngine.videoSitesResolve(target);
        if (yt.ok && yt.json) {
          const info = buildVideoSiteInfo(JSON.parse(yt.json));
          if (info.options.length > 0) {
            setVideoSite(info);
            const first = info.options[0];
            setSelectedOptionId(first.id);
            const safeTitle = info.title.replace(/[<>:"/\\|?*]+/g, '_').trim();
            setName(`${safeTitle || info.id}.${first.ext || 'mp4'}`);
            return;
          }
          setError('No downloadable video formats found on this page.');
          return;
        }
        if (yt.message?.toLowerCase().includes('yt-dlp is not installed')) {
          setNeedsYtDlp(true);
        }
        setError(yt.message || 'Could not inspect video page');
        return;
      }

      if (lower.includes('.m3u8') || lower.includes('.mpd')) {
        const res = await maglevEngine.probeStream(target, { headers });
        if (res.ok) {
          if (!name && res.title) setName(`${String(res.title).replace(/[<>:"/\\|?*]+/g, '_')}.mp4`);
          const variants = Array.isArray(res.variants) ? res.variants : [];
          const audioTracks = Array.isArray(res.audioTracks) ? res.audioTracks : [];
          setStreamProbe({ kind: res.kind === 'dash' ? 'dash' : 'hls', variants, audioTracks });
          if (variants[0]?.id) setSelectedVariantId(variants[0].id);
          setProbeInfo({ size: variants[0]?.estBytes ?? null, streamKind: res.kind || 'stream' });
          return;
        }
        setError(res.message || 'Stream probe failed');
        return;
      }

      const direct = await maglevEngine.probeUrl(target, { headers });
      if (direct.ok) {
        if (!name && direct.name) setName(direct.name);
        setProbeInfo({ size: direct.size, resumable: direct.resumable });
        return;
      }

      // Fall back to yt-dlp for other supported video sites
      const yt = await maglevEngine.videoSitesResolve(target);
      if (yt.ok && yt.json) {
        const info = buildVideoSiteInfo(JSON.parse(yt.json));
        if (info.options.length > 0) {
          setVideoSite(info);
          const first = info.options[0];
          setSelectedOptionId(first.id);
          const safeTitle = info.title.replace(/[<>:"/\\|?*]+/g, '_').trim();
          setName(`${safeTitle || info.id}.${first.ext || 'mp4'}`);
          return;
        }
      } else if (yt.message?.toLowerCase().includes('yt-dlp is not installed')) {
        setNeedsYtDlp(true);
      }

      setError(direct.message || yt.message || 'Could not inspect URL');
    } finally {
      setProbing(false);
    }
  }, [url, name, buildHeadersObj]);

  useEffect(() => {
    if (initialUrl && !autoProbedRef.current) {
      autoProbedRef.current = true;
      void handleProbe(initialUrl);
    }
  }, [initialUrl, handleProbe]);

  const handleInstallYtDlp = async () => {
    setInstallingYtDlp(true);
    setError(null);
    const res = await desktop().videoSitesInstallYtDlp();
    setInstallingYtDlp(false);
    if (res.ok) {
      setNeedsYtDlp(false);
      void handleProbe();
    } else {
      setError(res.error || 'Failed to install yt-dlp');
    }
  };

  const handleStart = async () => {
    const target = url.trim();
    if (!target) return;
    setError(null);
    setAdding(true);
    try {
      let downloadUrl = target;
      const headers = buildHeadersObj();
      const opts: Record<string, unknown> = {
        folder: folder || undefined,
        name: name.trim() || undefined,
        pageUrl: initialHeaders?.referer || (isVideoPageUrl(target) ? target : undefined),
      };

      if (videoSite && selectedOptionId) {
        const chosen = videoSite.options.find((o) => o.id === selectedOptionId);
        if (chosen) {
          downloadUrl = chosen.video.url;
          Object.assign(headers, chosen.video.headers);
          if (chosen.isHls) {
            const probed = await maglevEngine.probeStream(downloadUrl, { headers });
            if (!probed.ok) {
              setError(probed.message || 'Could not probe HLS video stream');
              return;
            }
            const firstVariant = Array.isArray(probed.variants) ? probed.variants[0]?.id : 'v0';
            const firstAudio = Array.isArray(probed.audioTracks) ? probed.audioTracks[0]?.id : undefined;
            opts.stream = {
              kind: probed.kind === 'dash' ? 'dash' : 'hls',
              variantId: firstVariant || 'v0',
              audioId: firstAudio,
            };
          } else if (chosen.audio) {
            opts.parts = {
              video: { url: chosen.video.url, size: chosen.video.size ?? undefined },
              audio: { url: chosen.audio.url, size: chosen.audio.size ?? undefined },
            };
          }
        }
      } else if (streamProbe && selectedVariantId) {
        opts.stream = {
          kind: streamProbe.kind,
          variantId: selectedVariantId,
          audioId: streamProbe.audioTracks[0]?.id,
        };
      }

      if (Object.keys(headers).length > 0) {
        opts.headers = headers;
      }

      const res = await maglevEngine.addDownload(downloadUrl, opts);
      if (!res.ok) {
        setError(res.message || 'Could not start download');
        return;
      }
      onAdded();
      onClose();
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="heading" style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <PixelIcon name="link" size={18} color="var(--download)" />
            Add Link / Video / Stream
          </div>
          <button className="btn btn-sm" onClick={onClose}>Close</button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="https://... (file, .m3u8, .mpd, YouTube, Instagram, X)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button className="btn" onClick={() => void handleProbe()} disabled={probing || !url.trim()}>
            {probing ? 'Checking…' : 'Probe'}
          </button>
        </div>

        <input
          className="input"
          placeholder="Optional custom filename"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" style={{ flex: 1 }} value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Save folder" />
          <button
            className="btn"
            onClick={async () => {
              const p = await desktop().pickFolder(folder);
              if (p) setFolder(p.uri);
            }}
          >
            <PixelIcon name="folder" size={16} /> Browse
          </button>
        </div>

        {probeInfo && !streamProbe && (
          <div className="card mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Direct File
            {probeInfo.size ? ` · Size: ${formatBytes(probeInfo.size)}` : ''}
            {probeInfo.resumable !== undefined ? ` · Resumable: ${probeInfo.resumable ? 'Yes' : 'No'}` : ''}
          </div>
        )}

        {streamProbe && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Stream ({streamProbe.kind.toUpperCase()}) Quality</strong>
            <select
              className="select"
              value={selectedVariantId}
              onChange={(e) => setSelectedVariantId(e.target.value)}
            >
              {streamProbe.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.height ? `${v.height}p` : 'Stream'}
                  {v.estBytes ? ` · ~${formatBytes(v.estBytes)}` : ''}
                  {v.codecs ? ` · ${v.codecs}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {videoSite && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>{videoSite.title}</strong>
            <select
              className="select"
              value={selectedOptionId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedOptionId(id);
                const opt = videoSite.options.find((o) => o.id === id);
                if (opt) {
                  const safeTitle = videoSite.title.replace(/[<>:"/\\|?*]+/g, '_').trim();
                  setName(`${safeTitle || videoSite.id}.${opt.ext || 'mp4'}`);
                }
              }}
            >
              {videoSite.options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}{opt.audio ? ' (auto-mux video+audio)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {needsYtDlp && (
          <div className="card" style={{ borderColor: 'var(--warning)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12 }}>
              YouTube/social video pages need <strong>yt-dlp</strong> to extract downloadable qualities.
            </span>
            <button className="btn btn-sm btn-primary" onClick={() => void handleInstallYtDlp()} disabled={installingYtDlp}>
              {installingYtDlp ? 'Installing…' : 'Install yt-dlp'}
            </button>
          </div>
        )}

        {!hasFfmpeg && videoSite?.options.find((o) => o.id === selectedOptionId)?.audio && (
          <div className="card" style={{ borderColor: 'var(--warning)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12 }}>
              This quality downloads video + audio separately and needs <strong>ffmpeg</strong> to merge them.
            </span>
            <button
              className="btn btn-sm btn-primary"
              disabled={installingFfmpeg}
              onClick={async () => {
                setInstallingFfmpeg(true);
                setError(null);
                const res = await desktop().videoSitesInstallFfmpeg();
                setInstallingFfmpeg(false);
                if (res.ok) setHasFfmpeg(true);
                else setError(res.error || 'Failed to install ffmpeg');
              }}
            >
              {installingFfmpeg ? 'Installing…' : 'Install ffmpeg'}
            </button>
          </div>
        )}

        {error && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void handleStart()} disabled={adding || probing || !url.trim()}>
            {adding ? 'Starting…' : 'Start Download'}
          </button>
        </div>
      </div>
    </div>
  );
}
