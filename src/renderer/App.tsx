import React, { useCallback, useEffect, useState } from 'react';
import { formatSpeed } from '../../constants/format';
import { buildColors, type ThemeMode } from '../../constants/theme';
import type { MaglevSettings } from '../shared/MaglevSettings.types';
import { desktop } from '../shims/desktopBridge';
import { maglevEngine, settingsStore } from '../shims/maglev-engine';
import { AddLinkModal, AddTorrentModal } from './components/AddModals';
import { DetailModal } from './components/DetailModal';
import { PixelIcon, type PixelIconName } from './components/PixelIcon';
import { AssistantPage } from './pages/AssistantPage';
import { BrowserPage, type SniffedMedia } from './pages/BrowserPage';
import { FeedsPage } from './pages/FeedsPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { TransfersPage } from './pages/TransfersPage';

type TabId = 'transfers' | 'search' | 'feeds' | 'browse' | 'assistant' | 'settings';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: PixelIconName }> = [
  { id: 'transfers', label: 'Transfers', icon: 'transfers' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds' },
  { id: 'browse', label: 'Browse', icon: 'external' },
  { id: 'assistant', label: 'Assistant', icon: 'assistant' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export function App() {
  const [tab, setTab] = useState<TabId>('transfers');
  const [settings, setSettings] = useState<MaglevSettings>(() => settingsStore.getSettings());
  const [torrents, setTorrents] = useState<any[]>([]);
  const [downloads, setDownloads] = useState<any[]>([]);
  const [engineAvailable, setEngineAvailable] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [addTorrentSource, setAddTorrentSource] = useState<string | null>(null);
  const [addLinkPayload, setAddLinkPayload] = useState<{
    url: string;
    headers?: { referer?: string | null; userAgent?: string | null; cookies?: string | null; name?: string | null };
  } | null>(null);
  const [detailItem, setDetailItem] = useState<{ kind: 'torrent' | 'download'; raw: any } | null>(null);
  const [smartAppModal, setSmartAppModal] = useState<{ stateLabel: string } | null>(null);
  const [smartAppDismissed, setSmartAppDismissed] = useState(false);

  // Apply Maglev theme & font tokens dynamically to CSS custom properties
  useEffect(() => {
    const mode: ThemeMode = settings.appearance.mode === 'light' ? 'light' : settings.appearance.mode === 'dim' ? 'dim' : 'oled';
    const colors = buildColors(mode, settings.appearance.accent);
    const root = document.documentElement.style;
    root.setProperty('--bg', colors.bg);
    root.setProperty('--surface', colors.surface);
    root.setProperty('--surface-raised', colors.surfaceRaised);
    root.setProperty('--border', colors.border);
    root.setProperty('--border-strong', colors.borderStrong);
    root.setProperty('--text', colors.text);
    root.setProperty('--text-muted', colors.textMuted);
    root.setProperty('--text-faint', colors.textFaint);
    root.setProperty('--accent', colors.accent);
    root.setProperty('--on-accent', colors.onAccent);
    root.setProperty('--accent-text', colors.accentText);
    root.setProperty('--download', colors.download);
    root.setProperty('--upload', colors.upload);
    root.setProperty('--danger', colors.danger);
    root.setProperty('--warning', colors.warning);
    root.setProperty('--success', colors.success);

    const fs = settings.appearance.fontStyle;
    root.setProperty(
      '--font-heading',
      fs === 'retro' ? "'Silkscreen', monospace" : fs === 'mono' ? "'Space Mono', monospace" : "'Inter', sans-serif",
    );
    root.setProperty(
      '--font-mono',
      fs === 'clean' ? "'Inter', sans-serif" : "'Space Mono', monospace",
    );
  }, [settings]);

  const refreshTelemetry = useCallback(async () => {
    const t = await desktop().engineGetTelemetry();
    setTorrents(t.torrents ?? []);
    setDownloads(t.downloads ?? []);
    const avail = Boolean(t.engineAvailable);
    setEngineAvailable(avail);
    setEngineError(t.engineError ?? null);
    if (avail) setSmartAppModal(null);
  }, []);

  useEffect(() => {
    if (desktop().platform !== 'win32' || engineAvailable || !engineError || smartAppDismissed) return;
    let cancelled = false;
    void (async () => {
      const status = await desktop().getSmartAppControlStatus().catch(() => null);
      if (cancelled) return;
      const isPolicyActive = status?.state === 1 || status?.state === 2;
      const isBlockedLoadError =
        /application control|smart app|blocked|ERR_DLOPEN_FAILED|initialization routine failed|specified module/i.test(
          engineError,
        );
      if (isPolicyActive || isBlockedLoadError) {
        setSmartAppModal({ stateLabel: status?.label ?? 'unknown' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [engineAvailable, engineError, smartAppDismissed]);

  useEffect(() => {
    void (async () => {
      await maglevEngine.init();
      await refreshTelemetry();
    })();

    const unsubTelemetry = desktop().onTelemetry((payload) => {
      setTorrents(payload.torrents ?? []);
      setDownloads(payload.downloads ?? []);
      setEngineAvailable(Boolean(payload.engineAvailable));
      setEngineError(payload.engineError ?? null);
    });

    const unsubExt = desktop().onExternalUri((uri) => {
      setAddTorrentSource(uri);
    });

    const unsubBrowserMagnet = desktop().onBrowserMagnet((payload) => {
      if (payload?.uri) setAddTorrentSource(payload.uri);
    });

    const unsubBrowserDownload = desktop().onBrowserDownloadRequest(async (payload) => {
      if (!payload?.url) return;
      const cookies = await desktop().browserGetCookies(payload.url, payload.tabId);
      setAddLinkPayload({
        url: payload.url,
        headers: {
          referer: payload.referer,
          userAgent: payload.userAgent,
          cookies,
          name: payload.name,
        },
      });
    });

    return () => {
      unsubTelemetry();
      unsubExt();
      unsubBrowserMagnet();
      unsubBrowserDownload();
    };
  }, [refreshTelemetry]);

  const totalDown =
    torrents.reduce((s, t) => s + (t.downBps || 0), 0) +
    downloads.reduce((s, d) => s + (d.downBps || 0), 0);
  const totalUp = torrents.reduce((s, t) => s + (t.upBps || 0), 0);
  const modalOpen = addTorrentSource !== null || addLinkPayload !== null || detailItem !== null;

  const handleBrowserMedia = (item: SniffedMedia, cookies: string) => {
    setAddLinkPayload({
      url: item.url,
      headers: {
        referer: item.referer ?? item.pageUrl,
        userAgent: item.userAgent ?? null,
        cookies,
        name: item.name,
      },
    });
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <span className="brand" style={{ fontSize: 17, color: 'var(--accent-text)' }}>MAGLEV</span>
          <span
            className="pill"
            style={{
              borderColor: engineAvailable ? 'var(--accent)' : 'var(--warning)',
              color: engineAvailable ? 'var(--accent-text)' : 'var(--warning)',
            }}
          >
            {engineAvailable ? 'CORE' : 'NO NATIVE'}
          </span>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                className={`nav-btn ${active ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                <PixelIcon name={item.icon} size={17} color={active ? 'var(--accent-text)' : 'var(--text-muted)'} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="mono" style={{ fontSize: 12, color: 'var(--download)' }}>↓ {formatSpeed(totalDown)}</div>
          <div className="mono" style={{ fontSize: 12, color: 'var(--upload)' }}>↑ {formatSpeed(totalUp)}</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="heading" style={{ fontSize: 16, fontWeight: 700 }}>
            {NAV_ITEMS.find((n) => n.id === tab)?.label}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-sm" onClick={() => setAddLinkPayload({ url: '' })}>
              <PixelIcon name="link" size={14} /> Add Link / Video
            </button>
            <button className="btn btn-sm btn-primary" onClick={() => setAddTorrentSource('')}>
              <PixelIcon name="magnet" size={14} /> Add Torrent
            </button>
          </div>
        </header>

        {tab === 'browse' ? (
          <BrowserPage active={tab === 'browse'} modalOpen={modalOpen} onDownloadMedia={handleBrowserMedia} />
        ) : (
          <div className="content-scroll">
            {tab === 'transfers' && (
              <TransfersPage
                torrents={torrents}
                downloads={downloads}
                engineAvailable={engineAvailable}
                engineError={engineError}
                onOpenAddTorrent={() => setAddTorrentSource('')}
                onOpenAddLink={() => setAddLinkPayload({ url: '' })}
                onSelectDetail={(item) => setDetailItem(item)}
                onRefresh={() => void refreshTelemetry()}
              />
            )}
            {tab === 'search' && (
              <SearchPage
                onAddMagnet={(m) => setAddTorrentSource(m)}
                onAddDirectUrl={(u) => setAddLinkPayload({ url: u })}
              />
            )}
            {tab === 'feeds' && <FeedsPage onAddMagnet={(m) => setAddTorrentSource(m)} />}
            {tab === 'assistant' && <AssistantPage torrents={torrents} downloads={downloads} />}
            {tab === 'settings' && <SettingsPage settings={settings} onSettingsChanged={setSettings} />}
          </div>
        )}
      </main>

      {addTorrentSource !== null && (
        <AddTorrentModal
          initialSource={addTorrentSource}
          onClose={() => setAddTorrentSource(null)}
          onAdded={() => void refreshTelemetry()}
        />
      )}

      {addLinkPayload !== null && (
        <AddLinkModal
          initialUrl={addLinkPayload.url}
          initialHeaders={addLinkPayload.headers}
          onClose={() => setAddLinkPayload(null)}
          onAdded={() => void refreshTelemetry()}
        />
      )}

      {detailItem && (
        <DetailModal
          item={{
            kind: detailItem.kind,
            raw:
              (detailItem.kind === 'torrent'
                ? torrents.find((t) => t.id === detailItem.raw.id)
                : downloads.find((d) => d.id === detailItem.raw.id)) ?? detailItem.raw,
          }}
          onClose={() => setDetailItem(null)}
          onRefresh={() => void refreshTelemetry()}
        />
      )}

      {smartAppModal && !engineAvailable && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setSmartAppDismissed(true);
            setSmartAppModal(null);
          }}
        >
          <div className="modal-card" style={{ width: 'min(520px, 100%)' }} onClick={(e) => e.stopPropagation()}>
            <div className="heading" style={{ fontSize: 16, fontWeight: 700, color: 'var(--warning)' }}>
              {smartAppModal.stateLabel === 'on' || smartAppModal.stateLabel === 'eval'
                ? 'Windows Smart App Control is Active'
                : 'Native Engine Blocked by Windows'}
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text)' }}>
              Maglev&apos;s native Rust download &amp; torrent engine (<code>maglev_node.node</code>) is unsigned, so
              Windows Smart App Control / App Control blocked it from loading (which can also trigger the Windows
              &ldquo;Get an app from Microsoft Store&rdquo; prompt).
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Turn <strong>Smart App Control</strong> to <strong>Off</strong> in Windows Security, then click{' '}
              <strong>Retry Engine</strong> (or restart Maglev).
            </div>
            {engineError && (
              <div
                className="mono"
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  background: 'var(--surface-raised)',
                  padding: '8px 10px',
                  borderRadius: 6,
                  wordBreak: 'break-word',
                  maxHeight: 90,
                  overflowY: 'auto',
                }}
              >
                {engineError}
              </div>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setSmartAppDismissed(true);
                  setSmartAppModal(null);
                }}
              >
                Dismiss
              </button>
              <button
                className="btn btn-sm"
                onClick={async () => {
                  await maglevEngine.init();
                  await refreshTelemetry();
                }}
              >
                Retry Engine
              </button>
              <button
                className="btn btn-sm btn-primary"
                onClick={() => void desktop().openSmartAppControl()}
              >
                Open Smart App Control Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
