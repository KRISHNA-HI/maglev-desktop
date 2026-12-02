import React, { useEffect, useState } from 'react';
import type { AccentName, AppearanceMode, FontStyle, MaglevSettings } from '../../shared/MaglevSettings.types';
import { desktop } from '../../shims/desktopBridge';
import { getItemAsync, setItemAsync } from '../../shims/expo-secure-store';
import Storage from '../../shims/kv-store';
import { maglevEngine, settingsStore } from '../../shims/maglev-engine';

const ACCENTS: AccentName[] = ['lime', 'cyan', 'pink', 'orange', 'violet', 'blue', 'amber', 'mint'];

export function SettingsPage({
  settings,
  onSettingsChanged,
}: {
  settings: MaglevSettings;
  onSettingsChanged: (s: MaglevSettings) => void;
}) {
  const [videoStatus, setVideoStatus] = useState<{ ytDlpPath: string | null; ytDlpVersion: string | null; ffmpegPath: string | null } | null>(null);
  const [installingYt, setInstallingYt] = useState(false);
  const [installingFfmpeg, setInstallingFfmpeg] = useState(false);
  const [ytMsg, setYtMsg] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(() => Storage.getItemSync('maglev.assistant.baseUrl') || 'https://openrouter.ai/api/v1');
  const [model, setModel] = useState(() => Storage.getItemSync('maglev.assistant.model') || 'openai/gpt-4o-mini');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    void desktop().videoSitesStatus().then(setVideoStatus);
    void getItemAsync('maglev.assistant.apiKey').then((k) => {
      if (k) setApiKey(k);
    });
  }, []);

  const update = async (patch: Partial<MaglevSettings>) => {
    const next = settingsStore.updateSettings(patch);
    onSettingsChanged(next);
    await maglevEngine.applySettings(next);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 820 }}>
      {/* Appearance */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <strong className="heading">Appearance</strong>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ width: 130, color: 'var(--text-muted)', fontSize: 13 }}>Theme</span>
          {(['oled', 'dim', 'light'] as AppearanceMode[]).map((m) => (
            <button
              key={m}
              className={`btn btn-sm ${settings.appearance.mode === m ? 'btn-primary' : ''}`}
              onClick={() => void update({ appearance: { ...settings.appearance, mode: m } })}
            >
              {m.toUpperCase()}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ width: 130, color: 'var(--text-muted)', fontSize: 13 }}>Font style</span>
          {(['clean', 'retro', 'mono'] as FontStyle[]).map((f) => (
            <button
              key={f}
              className={`btn btn-sm ${settings.appearance.fontStyle === f ? 'btn-primary' : ''}`}
              onClick={() => void update({ appearance: { ...settings.appearance, fontStyle: f } })}
            >
              {f[0].toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ width: 130, color: 'var(--text-muted)', fontSize: 13 }}>Accent</span>
          {ACCENTS.map((a) => (
            <button
              key={a}
              className={`btn btn-sm ${settings.appearance.accent === a ? 'btn-primary' : ''}`}
              onClick={() => void update({ appearance: { ...settings.appearance, accent: a } })}
            >
              {a}
            </button>
          ))}
        </div>
      </div>

      {/* Storage */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong className="heading">Storage</strong>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input"
            style={{ flex: 1 }}
            readOnly
            value={settings.downloadFolder?.uri || 'Default (Downloads/Maglev)'}
          />
          <button
            className="btn"
            onClick={async () => {
              const picked = await desktop().pickFolder();
              if (picked) {
                await update({ downloadFolder: picked });
              }
            }}
          >
            Choose Folder
          </button>
        </div>
      </div>

      {/* Bandwidth & Network */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong className="heading">Engine & Network</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            Max active downloads
            <input
              type="number"
              className="input"
              value={settings.bandwidth.maxActiveDownloads}
              onChange={(e) =>
                void update({ bandwidth: { ...settings.bandwidth, maxActiveDownloads: Math.max(1, Number(e.target.value) || 1) } })
              }
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            Listening port
            <input
              type="number"
              className="input"
              value={settings.network.listeningPort}
              onChange={(e) =>
                void update({ network: { ...settings.network, listeningPort: Math.max(1024, Number(e.target.value) || 6881) } })
              }
            />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={settings.network.dhtEnabled}
              onChange={(e) => void update({ network: { ...settings.network, dhtEnabled: e.target.checked } })}
            />
            DHT
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={settings.network.pexEnabled}
              onChange={(e) => void update({ network: { ...settings.network, pexEnabled: e.target.checked } })}
            />
            PEX
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={settings.network.upnpEnabled}
              onChange={(e) => void update({ network: { ...settings.network, upnpEnabled: e.target.checked } })}
            />
            UPnP Port Mapping
          </label>
        </div>
      </div>

      {/* Video Sites (yt-dlp & ffmpeg) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong className="heading">Video Sites (yt-dlp & ffmpeg)</strong>
        <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          yt-dlp: {videoStatus?.ytDlpVersion ? `v${videoStatus.ytDlpVersion} (${videoStatus.ytDlpPath})` : 'Not installed'}
        </div>
        <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          ffmpeg: {videoStatus?.ffmpegPath ? videoStatus.ffmpegPath : 'Not found on PATH (needed for muxing separate DASH video+audio)'}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary"
            disabled={installingYt || installingFfmpeg}
            onClick={async () => {
              setInstallingYt(true);
              setYtMsg(null);
              const res = await desktop().videoSitesInstallYtDlp();
              setYtMsg(res.ok ? `Installed yt-dlp ${res.version}` : `Error: ${res.error}`);
              setVideoStatus(await desktop().videoSitesStatus());
              setInstallingYt(false);
            }}
          >
            {installingYt ? 'Downloading yt-dlp…' : videoStatus?.ytDlpVersion ? 'Update yt-dlp' : 'Install yt-dlp'}
          </button>
          <button
            className="btn"
            disabled={installingFfmpeg || installingYt}
            onClick={async () => {
              setInstallingFfmpeg(true);
              setYtMsg(null);
              const res = await desktop().videoSitesInstallFfmpeg();
              setYtMsg(res.ok ? 'Installed ffmpeg!' : `Error: ${res.error}`);
              setVideoStatus(await desktop().videoSitesStatus());
              setInstallingFfmpeg(false);
            }}
          >
            {installingFfmpeg ? 'Downloading ffmpeg…' : videoStatus?.ffmpegPath ? 'Reinstall ffmpeg' : 'Install ffmpeg'}
          </button>
          {ytMsg && <span style={{ fontSize: 12 }}>{ytMsg}</span>}
        </div>
      </div>

      {/* Assistant */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong className="heading">Assistant API</strong>
        <input
          className="input"
          type="password"
          placeholder="API Key (stored encrypted in OS keychain)"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" style={{ flex: 1 }} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="Base URL" />
          <input className="input" style={{ flex: 1 }} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model ID" />
          <button
            className="btn btn-primary"
            onClick={async () => {
              await setItemAsync('maglev.assistant.apiKey', apiKey.trim());
              Storage.setItemSync('maglev.assistant.baseUrl', baseUrl.trim());
              Storage.setItemSync('maglev.assistant.model', model.trim());
              setSavedNotice('Saved');
              setTimeout(() => setSavedNotice(null), 2000);
            }}
          >
            Save
          </button>
        </div>
        {savedNotice && <span style={{ fontSize: 12, color: 'var(--accent-text)' }}>{savedNotice}</span>}
      </div>
    </div>
  );
}
