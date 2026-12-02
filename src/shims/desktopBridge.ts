export interface MaglevDesktopApi {
  platform: string;
  kvLoadAll(): Promise<Record<string, string>>;
  kvSet(key: string, value: string): Promise<void>;
  kvDelete(key: string): Promise<void>;
  secretGet(key: string): Promise<string | null>;
  secretSet(key: string, value: string): Promise<void>;
  secretDelete(key: string): Promise<void>;
  getDefaultDownloadDir(): Promise<string>;
  getFreeSpace(folder?: string): Promise<{ availableBytes: number; totalBytes: number; path: string }>;
  pickFolder(defaultPath?: string): Promise<{ uri: string; displayName: string; mode: 'direct' } | null>;
  pickTorrentFile(): Promise<string | null>;
  openFile(filePath: string): Promise<{ ok: boolean; error?: string }>;
  showInFolder(targetPath: string): Promise<void>;
  getSmartAppControlStatus(): Promise<{
    supported: boolean;
    state: 0 | 1 | 2 | null;
    label: 'off' | 'on' | 'eval' | 'unknown' | 'unsupported';
  }>;
  openSmartAppControl(): Promise<boolean>;
  engineInit(config: Record<string, unknown>): Promise<any>;
  engineShutdown(): Promise<any>;
  engineRestart(config: Record<string, unknown>): Promise<any>;
  engineCall(method: string, ...args: any[]): Promise<any>;
  engineAddTorrent(source: string, options: Record<string, unknown>): Promise<any>;
  engineAddDownload(url: string, options: Record<string, unknown>): Promise<any>;
  engineGetPieceBitfield(id: string): Promise<number[]>;
  engineSetGovernance(gov: Record<string, unknown>): Promise<any>;
  engineGetActiveBlocks(): Promise<Array<{ tag: string; label: string }>>;
  engineGetTelemetry(): Promise<{
    torrents: any[];
    downloads: any[];
    engineAvailable: boolean;
    engineError: string | null;
  }>;
  onTelemetry(cb: (payload: any) => void): () => void;
  onCompleted(cb: (payload: any) => void): () => void;
  onExternalUri(cb: (uri: string) => void): () => void;
  videoSitesStatus(): Promise<{
    ytDlpPath: string | null;
    ytDlpVersion: string | null;
    ffmpegPath: string | null;
    builtIn: boolean;
  }>;
  videoSitesInstallYtDlp(): Promise<{ ok: boolean; version?: string; error?: string }>;
  videoSitesInstallFfmpeg(): Promise<{ ok: boolean; error?: string }>;
  videoSitesResolve(url: string): Promise<{ ok: boolean; json?: string; code?: string; message?: string }>;
  browserCreateTab(url?: string, privateMode?: boolean): Promise<any>;
  browserSwitchTab(id: string): Promise<void>;
  browserCloseTab(id: string): Promise<void>;
  browserSetBounds(visible: boolean, bounds?: { x: number; y: number; width: number; height: number }): Promise<void>;
  browserNavigate(tabId: string, url: string): Promise<void>;
  browserBack(tabId: string): Promise<void>;
  browserForward(tabId: string): Promise<void>;
  browserReload(tabId: string): Promise<void>;
  browserRescan(tabId: string): Promise<void>;
  browserSetOptions(opts: Record<string, unknown>): Promise<void>;
  browserGetCookies(url: string, tabId?: string): Promise<string>;
  browserClearData(opts: { cookies: boolean; cache: boolean }): Promise<void>;
  browserGetState(): Promise<{ tabs: any[]; activeTabId: string | null; blocklistSize: number }>;
  browserGetFound(tabId?: string): Promise<any[]>;
  onBrowserTabs(cb: (payload: any) => void): () => void;
  onBrowserFound(cb: (payload: any) => void): () => void;
  onBrowserMagnet(cb: (payload: any) => void): () => void;
  onBrowserDownloadRequest(cb: (payload: any) => void): () => void;
  onBrowserRefused(cb: (payload: any) => void): () => void;
  onBrowserNote(cb: (payload: any) => void): () => void;
  netFetchText(
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number },
  ): Promise<{ ok: boolean; status: number; text: string; error?: string }>;
}

declare global {
  interface Window {
    maglevDesktop: MaglevDesktopApi;
  }
}

export function desktop(): MaglevDesktopApi {
  return window.maglevDesktop;
}
