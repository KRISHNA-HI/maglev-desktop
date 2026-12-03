import crypto from 'node:crypto';
import path from 'node:path';
import { BaseWindow, WebContentsView, ipcMain, session } from 'electron';
import type { DomainBlocklist } from './blocklist';
import {
  classifyByExtension,
  classifyNetworkMedia,
  extensionOfUrl,
  foundIdOf,
  isLocalOrPrivateHost,
  nameOfUrl,
  normalizeFoundUrl,
  type FoundItem,
} from './foundClassifier';
import { COSMETIC_CSS, buildPageScanScript } from './pageScan';

export interface BrowserTabState {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  secure: boolean;
  privateMode: boolean;
  blockedPage: number;
  blockedTotal: number;
  foundCount: number;
  userAgent: string;
}

export interface BrowserOptions {
  adBlock?: boolean;
  httpsFirst?: boolean;
  blockThirdPartyCookies?: boolean;
  blockPopups?: boolean;
  desktopMode?: boolean;
  allowHosts?: string[];
}

interface RequestMeta {
  url: string;
  referer?: string;
  userAgent?: string;
  accept?: string;
  hasRange?: boolean;
}

interface ManagedTab {
  id: string;
  view: WebContentsView;
  privateMode: boolean;
  partition: string;
  url: string;
  title: string;
  loading: boolean;
  blockedPage: number;
  blockedTotal: number;
  hlsSeen: boolean;
  nonce: string;
  found: Map<string, FoundItem>;
  userAgentsSeen: string[];
  reqMeta: Map<number, RequestMeta>;
}

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36';

export class DesktopBrowserManager {
  private tabs: Map<string, ManagedTab> = new Map();
  private webContentsToTab: Map<number, ManagedTab> = new Map();
  private activeTabId: string | null = null;
  private visible = false;
  private bounds: { x: number; y: number; width: number; height: number } = { x: 0, y: 0, width: 0, height: 0 };
  private options: Required<BrowserOptions> = {
    adBlock: true,
    httpsFirst: true,
    blockThirdPartyCookies: true,
    blockPopups: true,
    desktopMode: true,
    allowHosts: [],
  };
  private hookedPartitions: Set<string> = new Set();

  constructor(
    private readonly win: BaseWindow,
    private readonly blocklist: DomainBlocklist,
    private readonly emitToRenderer: (channel: string, payload: unknown) => void,
  ) {
    ipcMain.on('browser:scanReport', (event, report: any) => {
      const tab = this.webContentsToTab.get(event.sender.id);
      if (!tab || !report || typeof report !== 'object') return;
      if (report.n !== tab.nonce) return;
      if (typeof report.ua === 'string' && report.ua) {
        this.rememberUa(tab, report.ua);
      }
      if (report.eme) {
        this.emitToRenderer('browser:note', { tabId: tab.id, note: 'drm' });
      }
      if (report.blob) {
        this.emitToRenderer('browser:note', { tabId: tab.id, note: 'blob' });
      }
      if (Array.isArray(report.items)) {
        const added: FoundItem[] = [];
        for (const raw of report.items.slice(0, 200)) {
          const item = this.ingestPageScanEntry(tab, raw);
          if (item) added.push(item);
        }
        if (added.length > 0) {
          this.emitFound(tab);
        }
      }
    });
  }

  private rememberUa(tab: ManagedTab, ua: string): void {
    const clean = ua.trim();
    if (!clean) return;
    if (!tab.userAgentsSeen.includes(clean)) {
      tab.userAgentsSeen.unshift(clean);
      if (tab.userAgentsSeen.length > 3) tab.userAgentsSeen.length = 3;
    }
  }

  private hookPartition(partition: string): void {
    if (this.hookedPartitions.has(partition)) return;
    this.hookedPartitions.add(partition);
    const sess = session.fromPartition(partition);

    sess.webRequest.onBeforeRequest((details, callback) => {
      const tab = details.webContentsId ? this.webContentsToTab.get(details.webContentsId) : undefined;
      const url = details.url;

      if (url.startsWith('magnet:')) {
        this.emitToRenderer('browser:magnet', { uri: url, tabId: tab?.id });
        callback({ cancel: true });
        return;
      }

      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        callback({});
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        callback({});
        return;
      }

      const pageHost = tab ? this.safeHost(tab.url) : null;
      if (pageHost && !isLocalOrPrivateHost(pageHost) && isLocalOrPrivateHost(parsed.hostname)) {
        if (tab) {
          this.emitToRenderer('browser:refused', { tabId: tab.id, url, reason: 'local' });
        }
        callback({ cancel: true });
        return;
      }

      if (this.options.adBlock && details.resourceType !== 'mainFrame') {
        if (this.blocklist.isBlocked(parsed.hostname, pageHost)) {
          if (tab) {
            tab.blockedPage += 1;
            tab.blockedTotal += 1;
            this.emitTabsState();
          }
          callback({ cancel: true });
          return;
        }
      }

      if (this.options.httpsFirst && details.resourceType === 'mainFrame' && parsed.protocol === 'http:' && !isLocalOrPrivateHost(parsed.hostname)) {
        const upgraded = `https://${url.slice('http://'.length)}`;
        callback({ redirectURL: upgraded });
        return;
      }

      if (tab) {
        tab.reqMeta.set(details.id, { url });
        if (tab.reqMeta.size > 2000) {
          const firstKey = tab.reqMeta.keys().next().value;
          if (firstKey !== undefined) tab.reqMeta.delete(firstKey);
        }
      }

      callback({});
    });

    sess.webRequest.onBeforeSendHeaders((details, callback) => {
      const tab = details.webContentsId ? this.webContentsToTab.get(details.webContentsId) : undefined;
      const headers = { ...details.requestHeaders };

      const ua = this.options.desktopMode ? DESKTOP_UA : MOBILE_UA;
      headers['User-Agent'] = ua;

      if (this.options.blockThirdPartyCookies && tab && tab.url.startsWith('http')) {
        const pageHost = this.safeHost(tab.url);
        const reqHost = this.safeHost(details.url);
        if (pageHost && reqHost && !this.sameSite(pageHost, reqHost)) {
          delete headers['Cookie'];
          delete headers['cookie'];
        }
      }

      if (tab) {
        const meta = tab.reqMeta.get(details.id) ?? { url: details.url };
        meta.referer = (headers['Referer'] || headers['referer'] || tab.url) as string;
        meta.userAgent = (headers['User-Agent'] || ua) as string;
        meta.accept = (headers['Accept'] || headers['accept']) as string | undefined;
        meta.hasRange = Boolean(headers['Range'] || headers['range']);
        tab.reqMeta.set(details.id, meta);
        this.rememberUa(tab, meta.userAgent);
      }

      callback({ requestHeaders: headers });
    });

    sess.webRequest.onHeadersReceived((details, callback) => {
      const tab = details.webContentsId ? this.webContentsToTab.get(details.webContentsId) : undefined;
      if (tab && details.statusCode >= 200 && details.statusCode < 400) {
        const meta = tab.reqMeta.get(details.id);
        tab.reqMeta.delete(details.id);

        // Skip YouTube MSE fragmented videoplayback chunks; YouTube pages are resolved cleanly via yt-dlp.
        if (!/\.googlevideo\.com\/videoplayback/i.test(details.url)) {
          const respHeaders = details.responseHeaders ?? {};
          const ct = this.firstHeader(respHeaders, 'content-type');
          const cl = this.firstHeader(respHeaders, 'content-length');
          const cr = this.firstHeader(respHeaders, 'content-range');
          const cd = this.firstHeader(respHeaders, 'content-disposition');
          let size = cl ? Number(cl) : null;
          if (cr) {
            const m = /\/(\d+)$/.exec(cr.trim());
            if (m) size = Number(m[1]);
          }

          const classified = classifyNetworkMedia(
            details.url,
            ct,
            tab.hlsSeen,
            meta?.accept,
            meta?.hasRange,
            cd,
            details.resourceType,
          );
          if (classified) {
            if (classified.stream === 'hls') tab.hlsSeen = true;
            const norm = normalizeFoundUrl(details.url);
            if (norm) {
              const id = foundIdOf(norm);
              const item: FoundItem = {
                id,
                url: details.url,
                kind: classified.kind,
                mime: ct ? ct.split(';')[0].trim() : null,
                ext: classified.ext ?? extensionOfUrl(details.url),
                name: nameOfUrl(details.url),
                size: Number.isFinite(size) && (size ?? 0) > 0 ? size : null,
                width: null,
                height: null,
                source: 'network',
                stream: classified.stream,
                pageUrl: tab.url,
                pageTitle: tab.title,
                referer: meta?.referer ?? tab.url,
                userAgent: meta?.userAgent ?? tab.userAgentsSeen[0] ?? DESKTOP_UA,
                userAgents: tab.userAgentsSeen.length ? [...tab.userAgentsSeen] : [DESKTOP_UA],
              };
              const existed = tab.found.has(id);
              tab.found.set(id, item);
              if (!existed) this.emitFound(tab);
            }
          }
        }
      }
      callback({});
    });

    sess.on('will-download', (_event, item, webContents) => {
      const tab = this.webContentsToTab.get(webContents.id);
      const url = item.getURL();
      const mime = item.getMimeType() || null;
      const total = item.getTotalBytes() || null;
      const name = item.getFilename() || nameOfUrl(url);
      item.cancel();

      this.emitToRenderer('browser:downloadRequest', {
        tabId: tab?.id,
        tapped: true,
        url,
        mime,
        size: total && total > 0 ? total : null,
        name,
        userAgent: tab?.userAgentsSeen[0] ?? DESKTOP_UA,
        referer: tab?.url ?? null,
      });
    });
  }

  private firstHeader(headers: Record<string, string[]>, key: string): string | null {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === key && Array.isArray(v) && v.length > 0) return v[0];
    }
    return null;
  }

  private safeHost(url: string): string | null {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  private sameSite(a: string, b: string): boolean {
    if (a === b) return true;
    const ap = a.split('.').slice(-2).join('.');
    const bp = b.split('.').slice(-2).join('.');
    return ap === bp;
  }

  private ingestPageScanEntry(tab: ManagedTab, raw: any): FoundItem | null {
    if (!raw || typeof raw.u !== 'string') return null;
    const norm = normalizeFoundUrl(raw.u);
    if (!norm) return null;
    const id = foundIdOf(norm);
    if (tab.found.has(id)) return null;

    const ext = extensionOfUrl(raw.u);
    const byExt = classifyByExtension(ext);
    let kind: FoundItem['kind'] = byExt?.kind ?? 'other';
    if (raw.t === 'video' || raw.t === 'meta-video') kind = 'video';
    else if (raw.t === 'audio') kind = 'audio';
    else if (raw.t === 'image' || raw.t === 'meta-image') kind = 'image';

    const item: FoundItem = {
      id,
      url: raw.u,
      kind,
      mime: null,
      ext: byExt?.ext ?? ext,
      name: nameOfUrl(raw.u),
      size: null,
      width: typeof raw.w === 'number' && raw.w > 0 ? raw.w : null,
      height: typeof raw.h === 'number' && raw.h > 0 ? raw.h : null,
      source: 'page',
      stream: byExt?.stream ?? null,
      pageUrl: tab.url,
      pageTitle: tab.title,
      referer: tab.url,
      userAgent: tab.userAgentsSeen[0] ?? DESKTOP_UA,
      userAgents: tab.userAgentsSeen.length ? [...tab.userAgentsSeen] : [DESKTOP_UA],
    };
    tab.found.set(id, item);
    return item;
  }

  createTab(initialUrl = 'https://duckduckgo.com', privateMode = false): BrowserTabState {
    void this.blocklist.ensureLoaded();
    const id = crypto.randomUUID().slice(0, 8);
    const partition = privateMode ? `maglev-private-${id}` : 'persist:maglev-browser';
    this.hookPartition(partition);

    const view = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(__dirname, 'browserPreload.js'),
      },
    });

    const tab: ManagedTab = {
      id,
      view,
      privateMode,
      partition,
      url: initialUrl,
      title: 'New Tab',
      loading: false,
      blockedPage: 0,
      blockedTotal: 0,
      hlsSeen: false,
      nonce: crypto.randomBytes(8).toString('hex'),
      found: new Map(),
      userAgentsSeen: [this.options.desktopMode ? DESKTOP_UA : MOBILE_UA],
      reqMeta: new Map(),
    };

    this.tabs.set(id, tab);
    this.webContentsToTab.set(view.webContents.id, tab);
    this.attachWebContentsListeners(tab);

    if (initialUrl) {
      void view.webContents.loadURL(this.normalizeInputUrl(initialUrl));
    }

    this.switchTab(id);
    return this.toTabState(tab);
  }

  private attachWebContentsListeners(tab: ManagedTab): void {
    const wc = tab.view.webContents;

    wc.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('magnet:')) {
        this.emitToRenderer('browser:magnet', { uri: url, tabId: tab.id });
        return { action: 'deny' };
      }
      if (this.options.blockPopups) {
        this.emitToRenderer('browser:refused', { tabId: tab.id, url, reason: 'popup' });
        return { action: 'deny' };
      }
      this.createTab(url, tab.privateMode);
      return { action: 'deny' };
    });

    wc.on('did-start-loading', () => {
      tab.loading = true;
      tab.blockedPage = 0;
      tab.hlsSeen = false;
      tab.found.clear();
      tab.nonce = crypto.randomBytes(8).toString('hex');
      this.emitFound(tab);
      this.emitTabsState();
    });

    wc.on('did-stop-loading', () => {
      tab.loading = false;
      tab.url = wc.getURL() || tab.url;
      tab.title = wc.getTitle() || tab.url;
      void this.injectScripts(tab);
      this.emitTabsState();
    });

    wc.on('did-navigate', (_e, url) => {
      tab.url = url;
      this.emitTabsState();
    });

    wc.on('did-navigate-in-page', (_e, url) => {
      const prevBase = tab.url.split('#')[0];
      const nextBase = url.split('#')[0];
      tab.url = url;
      if (prevBase !== nextBase) {
        tab.hlsSeen = false;
        tab.found.clear();
        tab.nonce = crypto.randomBytes(8).toString('hex');
        this.emitFound(tab);
      }
      void this.injectScripts(tab);
      this.emitTabsState();
    });

    wc.on('page-title-updated', (_e, title) => {
      tab.title = title;
      this.emitTabsState();
    });
  }

  private async injectScripts(tab: ManagedTab): Promise<void> {
    if (tab.view.webContents.isDestroyed()) return;
    try {
      const pageHost = this.safeHost(tab.url);
      if (this.options.adBlock && (!pageHost || !this.options.allowHosts.includes(pageHost))) {
        await tab.view.webContents.insertCSS(COSMETIC_CSS);
      }
      await tab.view.webContents.executeJavaScript(buildPageScanScript(tab.nonce), true);
    } catch {
      // ignore navigation races
    }
  }

  private normalizeInputUrl(raw: string): string {
    const trimmed = raw.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed)) return `https://${trimmed}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
  }

  switchTab(id: string): void {
    const target = this.tabs.get(id);
    if (!target) return;
    if (this.activeTabId && this.activeTabId !== id) {
      const prev = this.tabs.get(this.activeTabId);
      if (prev) {
        try {
          this.win.contentView.removeChildView(prev.view);
        } catch {
          // ignore
        }
      }
    }
    this.activeTabId = id;
    if (this.visible) {
      this.win.contentView.addChildView(target.view);
      target.view.setBounds(this.bounds);
    }
    this.emitTabsState();
    this.emitFound(target);
  }

  closeTab(id: string): void {
    const tab = this.tabs.get(id);
    if (!tab) return;
    try {
      this.win.contentView.removeChildView(tab.view);
    } catch {
      // ignore
    }
    this.webContentsToTab.delete(tab.view.webContents.id);
    tab.view.webContents.close();
    this.tabs.delete(id);

    if (this.activeTabId === id) {
      const next = this.tabs.keys().next().value as string | undefined;
      this.activeTabId = null;
      if (next) this.switchTab(next);
    }
    this.emitTabsState();
  }

  setVisibilityAndBounds(visible: boolean, bounds?: { x: number; y: number; width: number; height: number }): void {
    this.visible = visible;
    if (bounds) {
      this.bounds = {
        x: Math.round(bounds.x),
        y: Math.round(bounds.y),
        width: Math.max(0, Math.round(bounds.width)),
        height: Math.max(0, Math.round(bounds.height)),
      };
    }
    const active = this.activeTabId ? this.tabs.get(this.activeTabId) : null;
    if (!active) return;
    if (visible && this.bounds.width > 0 && this.bounds.height > 0) {
      this.win.contentView.addChildView(active.view);
      active.view.setBounds(this.bounds);
    } else {
      try {
        this.win.contentView.removeChildView(active.view);
      } catch {
        // ignore
      }
    }
  }

  navigate(tabId: string, url: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    if (url.trim().startsWith('magnet:')) {
      this.emitToRenderer('browser:magnet', { uri: url.trim(), tabId });
      return;
    }
    void tab.view.webContents.loadURL(this.normalizeInputUrl(url));
  }

  goBack(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (tab?.view.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
  }

  goForward(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (tab?.view.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
  }

  reload(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    if (tab.loading) tab.view.webContents.stop();
    else tab.view.webContents.reload();
  }

  rescan(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    void tab.view.webContents.executeJavaScript('if (window.__maglevScanNow) window.__maglevScanNow(true);', true);
  }

  setOptions(opts: BrowserOptions): void {
    this.options = { ...this.options, ...opts };
    this.blocklist.setEnabled(this.options.adBlock);
    this.blocklist.setAllowHosts(this.options.allowHosts);
  }

  async getCookiesHeader(url: string, tabId?: string): Promise<string> {
    const tab = tabId ? this.tabs.get(tabId) : this.activeTabId ? this.tabs.get(this.activeTabId) : undefined;
    const partition = tab?.partition ?? 'persist:maglev-browser';
    try {
      const cookies = await session.fromPartition(partition).cookies.get({ url });
      return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    } catch {
      return '';
    }
  }

  async clearData(opts: { cookies: boolean; cache: boolean }): Promise<void> {
    const sess = session.fromPartition('persist:maglev-browser');
    if (opts.cache) await sess.clearCache();
    if (opts.cookies) await sess.clearStorageData({ storages: ['cookies'] });
  }

  getState(): { tabs: BrowserTabState[]; activeTabId: string | null; blocklistSize: number } {
    return {
      tabs: Array.from(this.tabs.values()).map((t) => this.toTabState(t)),
      activeTabId: this.activeTabId,
      blocklistSize: this.blocklist.size(),
    };
  }

  getFoundItems(tabId?: string): FoundItem[] {
    const tab = tabId ? this.tabs.get(tabId) : this.activeTabId ? this.tabs.get(this.activeTabId) : undefined;
    if (!tab) return [];
    return Array.from(tab.found.values());
  }

  private toTabState(tab: ManagedTab): BrowserTabState {
    const wc = tab.view.webContents;
    return {
      id: tab.id,
      url: tab.url,
      title: tab.title,
      loading: tab.loading,
      canGoBack: !wc.isDestroyed() && wc.navigationHistory.canGoBack(),
      canGoForward: !wc.isDestroyed() && wc.navigationHistory.canGoForward(),
      secure: tab.url.startsWith('https://'),
      privateMode: tab.privateMode,
      blockedPage: tab.blockedPage,
      blockedTotal: tab.blockedTotal,
      foundCount: tab.found.size,
      userAgent: tab.userAgentsSeen[0] ?? DESKTOP_UA,
    };
  }

  private emitTabsState(): void {
    this.emitToRenderer('browser:tabs', this.getState());
  }

  private emitFound(tab: ManagedTab): void {
    this.emitToRenderer('browser:found', {
      tabId: tab.id,
      items: Array.from(tab.found.values()),
    });
  }

  destroyAll(): void {
    for (const tab of this.tabs.values()) {
      try {
        this.win.contentView.removeChildView(tab.view);
      } catch {
        // ignore
      }
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    }
    this.tabs.clear();
    this.webContentsToTab.clear();
  }
}
