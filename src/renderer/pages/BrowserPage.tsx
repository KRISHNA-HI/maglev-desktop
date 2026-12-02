import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes } from '../../../constants/format';
import { isVideoPageUrl } from '../../../utils/videoSites';
import { desktop } from '../../shims/desktopBridge';
import { PixelIcon } from '../components/PixelIcon';

export interface SniffedMedia {
  id: string;
  url: string;
  kind: 'video' | 'audio' | 'image' | 'document' | 'other';
  mime: string | null;
  ext: string | null;
  name: string;
  size: number | null;
  stream: null | 'hls' | 'dash';
  pageUrl: string;
  referer?: string | null;
  userAgent?: string | null;
}

export function BrowserPage({
  active,
  modalOpen,
  onDownloadMedia,
}: {
  active: boolean;
  modalOpen: boolean;
  onDownloadMedia: (item: SniffedMedia, cookies: string) => void;
}) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [tabs, setTabs] = useState<any[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [blocklistSize, setBlocklistSize] = useState(0);
  const [found, setFound] = useState<SniffedMedia[]>([]);
  const [kindFilter, setKindFilter] = useState<'all' | 'video' | 'audio' | 'image' | 'document' | 'other'>('all');
  const [urlInput, setUrlInput] = useState('');
  const [adBlock, setAdBlock] = useState(true);
  const [desktopMode, setDesktopMode] = useState(true);
  const [showTray, setShowTray] = useState(true);
  const [note, setNote] = useState<string | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  useEffect(() => {
    void (async () => {
      const state = await desktop().browserGetState();
      setBlocklistSize(state.blocklistSize);
      if (state.tabs.length === 0) {
        const created = await desktop().browserCreateTab('https://duckduckgo.com', false);
        setTabs([created]);
        setActiveTabId(created.id);
        setUrlInput(created.url);
      } else {
        setTabs(state.tabs);
        setActiveTabId(state.activeTabId);
        const cur = state.tabs.find((t: any) => t.id === state.activeTabId);
        if (cur) setUrlInput(cur.url);
        setFound(await desktop().browserGetFound(state.activeTabId ?? undefined));
      }
    })();

    const unsubTabs = desktop().onBrowserTabs((state) => {
      setTabs(state.tabs);
      setActiveTabId(state.activeTabId);
      setBlocklistSize(state.blocklistSize);
      const cur = state.tabs.find((t: any) => t.id === state.activeTabId);
      if (cur) setUrlInput(cur.url);
    });
    const unsubFound = desktop().onBrowserFound((payload) => {
      setFound(payload.items ?? []);
    });
    const unsubNote = desktop().onBrowserNote((payload) => {
      if (payload.note === 'drm') setNote('DRM-protected video detected on this page.');
      else if (payload.note === 'blob') setNote('Blob-only stream detected; check network sniffed HLS/DASH items.');
    });

    return () => {
      unsubTabs();
      unsubFound();
      unsubNote();
    };
  }, []);

  useEffect(() => {
    const syncBounds = () => {
      const el = viewportRef.current;
      if (!active || modalOpen || !el) {
        void desktop().browserSetBounds(false);
        return;
      }
      const r = el.getBoundingClientRect();
      void desktop().browserSetBounds(true, {
        x: r.left,
        y: r.top,
        width: r.width,
        height: r.height,
      });
    };

    syncBounds();
    const ro = viewportRef.current ? new ResizeObserver(syncBounds) : null;
    if (viewportRef.current && ro) ro.observe(viewportRef.current);
    window.addEventListener('resize', syncBounds);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncBounds);
      void desktop().browserSetBounds(false);
    };
  }, [active, modalOpen, showTray]);

  const effectiveFound = useMemo(() => {
    const pageUrl = activeTab?.url || '';
    if (!pageUrl || !isVideoPageUrl(pageUrl) || found.some((f) => f.kind === 'video')) {
      return found;
    }
    const pageVideo: SniffedMedia = {
      id: `page-video:${pageUrl}`,
      url: pageUrl,
      kind: 'video',
      mime: null,
      ext: null,
      name: activeTab?.title || 'Video on this page',
      size: null,
      stream: null,
      pageUrl,
      referer: pageUrl,
      userAgent: activeTab?.userAgent ?? null,
    };
    return [pageVideo, ...found];
  }, [activeTab?.url, activeTab?.title, activeTab?.userAgent, found]);

  const filteredFound = effectiveFound.filter((item) => kindFilter === 'all' || item.kind === kindFilter);

  const handleDownloadItem = async (item: SniffedMedia) => {
    const cookies = await desktop().browserGetCookies(item.url, activeTabId ?? undefined);
    onDownloadMedia(item, cookies);
  };

  return (
    <div className="browser-shell">
      {/* Tab strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 10px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)',
          overflowX: 'auto',
        }}
      >
        {tabs.map((t) => (
          <div
            key={t.id}
            onClick={() => void desktop().browserSwitchTab(t.id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 10px',
              borderRadius: 6,
              cursor: 'pointer',
              maxWidth: 200,
              fontSize: 12,
              background: t.id === activeTabId ? 'var(--surface-raised)' : 'transparent',
              border: `1px solid ${t.id === activeTabId ? 'var(--accent)' : 'var(--border)'}`,
              color: t.privateMode ? 'var(--warning)' : 'var(--text)',
            }}
          >
            {t.privateMode && <PixelIcon name="lock" size={12} />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t.title || t.url}
            </span>
            <button
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                void desktop().browserCloseTab(t.id);
              }}
            >
              ×
            </button>
          </div>
        ))}
        <button className="btn btn-sm" onClick={() => void desktop().browserCreateTab('https://duckduckgo.com', false)}>
          + Tab
        </button>
        <button className="btn btn-sm" onClick={() => void desktop().browserCreateTab('https://duckduckgo.com', true)} title="New Private Tab">
          <PixelIcon name="lock" size={13} /> Private
        </button>
      </div>

      {/* Navigation + Sniffer Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 10px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)',
        }}
      >
        <button className="btn btn-sm" disabled={!activeTab?.canGoBack} onClick={() => activeTabId && void desktop().browserBack(activeTabId)}>
          <PixelIcon name="back" size={14} />
        </button>
        <button className="btn btn-sm" disabled={!activeTab?.canGoForward} onClick={() => activeTabId && void desktop().browserForward(activeTabId)}>
          <PixelIcon name="forward" size={14} />
        </button>
        <button className="btn btn-sm" onClick={() => activeTabId && void desktop().browserReload(activeTabId)}>
          <PixelIcon name={activeTab?.loading ? 'stop' : 'retry'} size={14} />
        </button>

        <input
          className="input"
          style={{ flex: 1, height: 30 }}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && activeTabId) {
              setNote(null);
              void desktop().browserNavigate(activeTabId, urlInput);
            }
          }}
          placeholder="Search or enter URL (ad-blocked, media sniffer active)…"
        />

        <button
          className={`btn btn-sm ${adBlock ? 'btn-primary' : ''}`}
          title={`Ad-blocker (${blocklistSize.toLocaleString()} domains)`}
          onClick={() => {
            const next = !adBlock;
            setAdBlock(next);
            void desktop().browserSetOptions({ adBlock: next });
          }}
        >
          <PixelIcon name="shield" size={14} /> {activeTab?.blockedPage ?? 0} blocked
        </button>

        <button
          className="btn btn-sm"
          onClick={() => {
            const next = !desktopMode;
            setDesktopMode(next);
            void desktop().browserSetOptions({ desktopMode: next });
          }}
        >
          {desktopMode ? 'Desktop UA' : 'Mobile UA'}
        </button>

        <button className="btn btn-sm" onClick={() => activeTabId && void desktop().browserRescan(activeTabId)}>
          Scan Page
        </button>

        <button
          className={`btn btn-sm ${showTray ? 'btn-primary' : ''}`}
          onClick={() => setShowTray((v) => !v)}
        >
          <PixelIcon name="download" size={14} /> Media ({effectiveFound.length})
        </button>
      </div>

      {/* Main WebContentsView + Found Media Tray */}
      <div className="browser-workspace">
        <div ref={viewportRef} className="browser-viewport">
          {!activeTabId && (
            <div style={{ padding: 24, color: 'var(--text-muted)' }}>Loading Chromium browser…</div>
          )}
        </div>

        {showTray && (
          <div className="found-tray">
            <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13 }}>Detected Media & Files ({effectiveFound.length})</strong>
                <button className="btn btn-sm" onClick={() => activeTabId && void desktop().browserRescan(activeTabId)}>
                  Rescan
                </button>
              </div>
              {note && <div style={{ fontSize: 11, color: 'var(--warning)' }}>{note}</div>}
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {(['all', 'video', 'audio', 'document', 'image', 'other'] as const).map((k) => (
                  <button
                    key={k}
                    className={`btn btn-sm ${kindFilter === k ? 'btn-primary' : ''}`}
                    style={{ height: 24, padding: '0 7px', fontSize: 11 }}
                    onClick={() => setKindFilter(k)}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filteredFound.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', padding: 24 }}>
                  Play a video or browse a page — detected MP4, HLS (.m3u8), DASH (.mpd), audio, and downloadable files appear here automatically.
                </div>
              ) : (
                filteredFound.map((item) => (
                  <div key={item.id} className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                      <span style={{ fontSize: 12, fontWeight: 600, wordBreak: 'break-word' }}>{item.name}</span>
                      <span className="pill" style={{ flexShrink: 0 }}>
                        {item.stream ? item.stream.toUpperCase() : item.ext?.toUpperCase() || item.kind}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {item.size ? formatBytes(item.size) : 'Size unknown'} · {item.kind}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button className="btn btn-sm btn-primary" onClick={() => void handleDownloadItem(item)}>
                        <PixelIcon name="download" size={13} /> Download
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
