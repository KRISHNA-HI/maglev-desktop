import { contextBridge, ipcRenderer } from 'electron';

const subscribe = (channel: string, cb: (payload: any) => void): (() => void) => {
  const listener = (_event: Electron.IpcRendererEvent, payload: any) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('maglevDesktop', {
  platform: process.platform,

  // KV + Secure Storage (sync preload snapshot + async writes)
  kvLoadAll: () => ipcRenderer.invoke('storage:kvLoadAll'),
  kvSet: (key: string, value: string) => ipcRenderer.invoke('storage:kvSet', key, value),
  kvDelete: (key: string) => ipcRenderer.invoke('storage:kvDelete', key),
  secretGet: (key: string) => ipcRenderer.invoke('storage:secretGet', key),
  secretSet: (key: string, value: string) => ipcRenderer.invoke('storage:secretSet', key, value),
  secretDelete: (key: string) => ipcRenderer.invoke('storage:secretDelete', key),

  // Filesystem & OS dialogs
  getDefaultDownloadDir: () => ipcRenderer.invoke('storage:defaultDownloadDir'),
  getFreeSpace: (folder?: string) => ipcRenderer.invoke('storage:freeSpace', folder),
  pickFolder: (defaultPath?: string) => ipcRenderer.invoke('storage:pickFolder', defaultPath),
  pickTorrentFile: () => ipcRenderer.invoke('storage:pickTorrentFile'),
  openFile: (filePath: string) => ipcRenderer.invoke('storage:openFile', filePath),
  showInFolder: (targetPath: string) => ipcRenderer.invoke('storage:showInFolder', targetPath),
  getSmartAppControlStatus: () => ipcRenderer.invoke('system:getSmartAppControlStatus'),
  openSmartAppControl: () => ipcRenderer.invoke('system:openSmartAppControl'),

  // Engine lifecycle & calls
  engineInit: (config: Record<string, unknown>) => ipcRenderer.invoke('engine:init', config),
  engineShutdown: () => ipcRenderer.invoke('engine:shutdown'),
  engineRestart: (config: Record<string, unknown>) => ipcRenderer.invoke('engine:restart', config),
  engineCall: (method: string, ...args: any[]) => ipcRenderer.invoke('engine:call', method, ...args),
  engineAddTorrent: (source: string, options: Record<string, unknown>) =>
    ipcRenderer.invoke('engine:addTorrent', source, options),
  engineAddDownload: (url: string, options: Record<string, unknown>) =>
    ipcRenderer.invoke('engine:addDownload', url, options),
  engineGetPieceBitfield: (id: string) => ipcRenderer.invoke('engine:bitfield', id),
  engineSetGovernance: (gov: Record<string, unknown>) => ipcRenderer.invoke('engine:governance', gov),
  engineGetActiveBlocks: () => ipcRenderer.invoke('engine:activeBlocks'),
  engineGetTelemetry: () => ipcRenderer.invoke('engine:telemetry'),
  onTelemetry: (cb: (payload: any) => void) => subscribe('engine:telemetry', cb),
  onCompleted: (cb: (payload: any) => void) => subscribe('engine:completed', cb),
  onExternalUri: (cb: (uri: string) => void) => subscribe('app:externalUri', cb),

  // Video sites (yt-dlp + ffmpeg)
  videoSitesStatus: () => ipcRenderer.invoke('video:status'),
  videoSitesInstallYtDlp: () => ipcRenderer.invoke('video:installYtDlp'),
  videoSitesInstallFfmpeg: () => ipcRenderer.invoke('video:installFfmpeg'),
  videoSitesResolve: (url: string) => ipcRenderer.invoke('video:resolve', url),

  // Chromium Sniffer Browser
  browserCreateTab: (url?: string, privateMode?: boolean) => ipcRenderer.invoke('browser:createTab', url, privateMode),
  browserSwitchTab: (id: string) => ipcRenderer.invoke('browser:switchTab', id),
  browserCloseTab: (id: string) => ipcRenderer.invoke('browser:closeTab', id),
  browserSetBounds: (visible: boolean, bounds?: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.invoke('browser:setBounds', visible, bounds),
  browserNavigate: (tabId: string, url: string) => ipcRenderer.invoke('browser:navigate', tabId, url),
  browserBack: (tabId: string) => ipcRenderer.invoke('browser:back', tabId),
  browserForward: (tabId: string) => ipcRenderer.invoke('browser:forward', tabId),
  browserReload: (tabId: string) => ipcRenderer.invoke('browser:reload', tabId),
  browserRescan: (tabId: string) => ipcRenderer.invoke('browser:rescan', tabId),
  browserSetOptions: (opts: Record<string, unknown>) => ipcRenderer.invoke('browser:setOptions', opts),
  browserGetCookies: (url: string, tabId?: string) => ipcRenderer.invoke('browser:cookies', url, tabId),
  browserClearData: (opts: { cookies: boolean; cache: boolean }) => ipcRenderer.invoke('browser:clearData', opts),
  browserGetState: () => ipcRenderer.invoke('browser:state'),
  browserGetFound: (tabId?: string) => ipcRenderer.invoke('browser:foundItems', tabId),
  onBrowserTabs: (cb: (payload: any) => void) => subscribe('browser:tabs', cb),
  onBrowserFound: (cb: (payload: any) => void) => subscribe('browser:found', cb),
  onBrowserMagnet: (cb: (payload: any) => void) => subscribe('browser:magnet', cb),
  onBrowserDownloadRequest: (cb: (payload: any) => void) => subscribe('browser:downloadRequest', cb),
  onBrowserRefused: (cb: (payload: any) => void) => subscribe('browser:refused', cb),
  onBrowserNote: (cb: (payload: any) => void) => subscribe('browser:note', cb),

  // Network fetch helper for CORS-free search/subtitle providers
  netFetchText: (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }) =>
    ipcRenderer.invoke('net:fetchText', url, init),
});
