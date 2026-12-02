import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { BrowserWindow, Menu, Tray, app, ipcMain, nativeImage, powerMonitor, shell } from 'electron';

const execFileAsync = promisify(execFile);

export interface SmartAppControlStatus {
  supported: boolean;
  state: 0 | 1 | 2 | null;
  label: 'off' | 'on' | 'eval' | 'unknown' | 'unsupported';
}

async function getSmartAppControlStatus(): Promise<SmartAppControlStatus> {
  if (process.platform !== 'win32') {
    return { supported: false, state: null, label: 'unsupported' };
  }
  try {
    const { stdout } = await execFileAsync(
      'reg',
      ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy', '/v', 'VerifiedAndReputablePolicyState'],
      { windowsHide: true, timeout: 3000 },
    );
    const match = stdout.match(/VerifiedAndReputablePolicyState\s+REG_DWORD\s+0x([0-9a-fA-F]+)/i);
    if (!match) return { supported: true, state: null, label: 'unknown' };
    const val = parseInt(match[1], 16);
    if (val === 0) return { supported: true, state: 0, label: 'off' };
    if (val === 1) return { supported: true, state: 1, label: 'on' };
    if (val === 2) return { supported: true, state: 2, label: 'eval' };
    return { supported: true, state: null, label: 'unknown' };
  } catch {
    return { supported: true, state: null, label: 'unknown' };
  }
}
import { DomainBlocklist } from './blocklist';
import { DesktopBrowserManager } from './browserManager';
import { DesktopEngineHost } from './engineHost';
import { DesktopStorage } from './storage';
import { VideoSitesManager } from './videoSites';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let pendingExternalUris: string[] = [];

function resolveIconPath(): string | undefined {
  const appRoot = app.getAppPath();
  const candidates = [
    path.join(appRoot, 'assets', 'icon.png'),
    path.join(process.resourcesPath ?? appRoot, 'assets', 'icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function extractUriFromArgv(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (arg.startsWith('magnet:') || arg.endsWith('.torrent')) {
      return arg;
    }
  }
  return null;
}

function dispatchExternalUri(uri: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('app:externalUri', uri);
  } else {
    pendingExternalUris.push(uri);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const uri = extractUriFromArgv(argv);
    if (uri) dispatchExternalUri(uri);
    else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  dispatchExternalUri(url);
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  dispatchExternalUri(filePath);
});

app.setAsDefaultProtocolClient('magnet');

function bootstrap(): void {
  const storage = new DesktopStorage();
  const blocklist = new DomainBlocklist();
  const videoSites = new VideoSitesManager(storage.userDataDir);
  const engineHost = new DesktopEngineHost(storage, videoSites);

  const iconPath = resolveIconPath();
  const appIcon = iconPath ? nativeImage.createFromPath(iconPath) : undefined;

  const isSmokeTest = process.argv.includes('--smoke-test');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: !isSmokeTest,
    backgroundColor: '#05070A',
    title: 'Maglev',
    icon: appIcon,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // Lock mainWindow from ever navigating to external untrusted URLs.
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const devOrigin = process.env.VITE_DEV_SERVER_URL;
    if (devOrigin && url.startsWith(devOrigin)) return;
    if (url.startsWith('file://')) return;
    e.preventDefault();
  });

  // Allow the trusted Maglev UI window (defaultSession) to fetch torrent search/subtitle/RSS APIs without CORS blocks.
  // Untrusted websites only run inside BrowserManager's isolated WebContentsView partitions.
  const mainWebContentsId = mainWindow.webContents.id;
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    if (details.webContentsId === mainWebContentsId && /^https?:\/\//i.test(details.url)) {
      const headers = { ...(details.responseHeaders ?? {}) };
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === 'access-control-allow-origin' || k.toLowerCase() === 'access-control-allow-headers') {
          delete headers[k];
        }
      }
      headers['access-control-allow-origin'] = ['*'];
      headers['access-control-allow-headers'] = ['*'];
      callback({ responseHeaders: headers });
      return;
    }
    callback({});
  });

  const emitToRenderer = (channel: string, payload: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  };

  const browserManager = new DesktopBrowserManager(mainWindow, blocklist, emitToRenderer);

  engineHost.onTelemetry((payload) => {
    emitToRenderer('engine:telemetry', payload);
    if (tray) {
      const active = payload.torrents.filter((t) => t.state === 'DOWNLOADING').length +
        payload.downloads.filter((d) => d.state === 'downloading').length;
      tray.setToolTip(active > 0 ? `Maglev — ${active} active download(s)` : 'Maglev');
    }
  });

  engineHost.onCompleted((item) => emitToRenderer('engine:completed', item));

  powerMonitor.on('on-ac', () => void engineHost.applyGovernance());
  powerMonitor.on('on-battery', () => void engineHost.applyGovernance());

  // Storage IPC
  ipcMain.handle('storage:kvLoadAll', () => storage.getAllKv());
  ipcMain.handle('storage:kvSet', (_e, k: string, v: string) => storage.setKv(k, v));
  ipcMain.handle('storage:kvDelete', (_e, k: string) => storage.deleteKv(k));
  ipcMain.handle('storage:secretGet', (_e, k: string) => storage.getSecret(k));
  ipcMain.handle('storage:secretSet', (_e, k: string, v: string) => storage.setSecret(k, v));
  ipcMain.handle('storage:secretDelete', (_e, k: string) => storage.deleteSecret(k));
  ipcMain.handle('storage:defaultDownloadDir', () => storage.defaultDownloadDir);
  ipcMain.handle('storage:freeSpace', (_e, folder?: string) => storage.getFreeSpace(folder));
  ipcMain.handle('storage:pickFolder', (_e, defaultPath?: string) => storage.pickFolder(defaultPath));
  ipcMain.handle('storage:pickTorrentFile', () => storage.pickTorrentFile());
  ipcMain.handle('storage:openFile', (_e, filePath: string) => storage.openFile(filePath));
  ipcMain.handle('storage:showInFolder', (_e, targetPath: string) => storage.showInFolder(targetPath));
  ipcMain.handle('system:getSmartAppControlStatus', () => getSmartAppControlStatus());
  ipcMain.handle('system:openSmartAppControl', async () => {
    if (process.platform !== 'win32') return false;
    for (const uri of ['windowsdefender://smartapp/', 'windowsdefender://appbrowser/', 'ms-settings:windowsdefender']) {
      try {
        await shell.openExternal(uri);
        return true;
      } catch {
        // try next URI
      }
    }
    return false;
  });

  // Engine IPC
  ipcMain.handle('engine:init', (_e, config: Record<string, unknown>) => engineHost.init(config));
  ipcMain.handle('engine:shutdown', () => engineHost.shutdown());
  ipcMain.handle('engine:restart', (_e, config: Record<string, unknown>) => engineHost.restart(config));
  ipcMain.handle('engine:call', (_e, method: any, ...args: any[]) => engineHost.call(method, ...args));
  ipcMain.handle('engine:addTorrent', (_e, src: string, opts: Record<string, unknown>) =>
    engineHost.addTorrent(src, opts),
  );
  ipcMain.handle('engine:addDownload', (_e, url: string, opts: Record<string, unknown>) =>
    engineHost.addDownload(url, opts),
  );
  ipcMain.handle('engine:bitfield', (_e, id: string) => engineHost.getPieceBitfield(id));
  ipcMain.handle('engine:governance', (_e, gov: Record<string, unknown>) => engineHost.setGovernance(gov));
  ipcMain.handle('engine:activeBlocks', () => engineHost.getActiveBlocks());
  ipcMain.handle('engine:telemetry', () => engineHost.getLatestTelemetry());

  // Video sites IPC
  ipcMain.handle('video:status', () => videoSites.getStatus());
  ipcMain.handle('video:installYtDlp', () => videoSites.installOrUpdateYtDlp());
  ipcMain.handle('video:installFfmpeg', () => videoSites.installFfmpeg());
  ipcMain.handle('video:resolve', (_e, url: string) => videoSites.resolveVideoUrl(url));

  // Browser IPC
  ipcMain.handle('browser:createTab', (_e, url?: string, privateMode?: boolean) =>
    browserManager.createTab(url, privateMode),
  );
  ipcMain.handle('browser:switchTab', (_e, id: string) => browserManager.switchTab(id));
  ipcMain.handle('browser:closeTab', (_e, id: string) => browserManager.closeTab(id));
  ipcMain.handle('browser:setBounds', (_e, visible: boolean, bounds?: any) =>
    browserManager.setVisibilityAndBounds(visible, bounds),
  );
  ipcMain.handle('browser:navigate', (_e, tabId: string, url: string) => browserManager.navigate(tabId, url));
  ipcMain.handle('browser:back', (_e, tabId: string) => browserManager.goBack(tabId));
  ipcMain.handle('browser:forward', (_e, tabId: string) => browserManager.goForward(tabId));
  ipcMain.handle('browser:reload', (_e, tabId: string) => browserManager.reload(tabId));
  ipcMain.handle('browser:rescan', (_e, tabId: string) => browserManager.rescan(tabId));
  ipcMain.handle('browser:setOptions', (_e, opts: any) => browserManager.setOptions(opts));
  ipcMain.handle('browser:cookies', (_e, url: string, tabId?: string) =>
    browserManager.getCookiesHeader(url, tabId),
  );
  ipcMain.handle('browser:clearData', (_e, opts: any) => browserManager.clearData(opts));
  ipcMain.handle('browser:state', () => browserManager.getState());
  ipcMain.handle('browser:foundItems', (_e, tabId?: string) => browserManager.getFoundItems(tabId));

  // CORS-free HTTP fetch helper for search/subtitle providers
  ipcMain.handle(
    'net:fetchText',
    async (
      _e,
      url: string,
      init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number },
    ) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), init?.timeoutMs ?? 15000);
      try {
        const res = await fetch(url, {
          method: init?.method ?? 'GET',
          headers: {
            'User-Agent': 'Maglev/1.2 (Desktop)',
            ...(init?.headers ?? {}),
          },
          body: init?.body,
          signal: controller.signal,
        });
        const text = await res.text();
        return { ok: res.ok, status: res.status, text };
      } catch (err) {
        return { ok: false, status: 0, text: '', error: err instanceof Error ? err.message : String(err) };
      } finally {
        clearTimeout(timeout);
      }
    },
  );

  // Tray setup
  if (appIcon) {
    tray = new Tray(appIcon.resize({ width: 16, height: 16 }));
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show Maglev',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
        },
      },
      {
        label: 'Open Downloads Folder',
        click: () => void shell.openPath(storage.defaultDownloadDir),
      },
      { type: 'separator' },
      {
        label: 'Quit Maglev',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setToolTip('Maglev');
    tray.setContextMenu(contextMenu);
    tray.on('double-click', () => {
      mainWindow?.show();
      mainWindow?.focus();
    });
  }

  mainWindow.on('close', (e) => {
    const telemetry = engineHost.getLatestTelemetry();
    const hasActive =
      telemetry.torrents.some((t) => ['DOWNLOADING', 'SEEDING', 'CHECKING', 'MOVING'].includes(t.state)) ||
      telemetry.downloads.some((d) => ['downloading', 'verifying'].includes(d.state));
    if (!isQuitting && hasActive && tray) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    browserManager.destroyAll();
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  mainWindow.webContents.once('did-finish-load', () => {
    const startupUri = extractUriFromArgv(process.argv);
    if (startupUri) pendingExternalUris.push(startupUri);
    for (const uri of pendingExternalUris) {
      emitToRenderer('app:externalUri', uri);
    }
    pendingExternalUris = [];
    if (isSmokeTest) {
      const deadline = Date.now() + 8000;
      const pollReady = () => {
        const avail = engineHost.getEngineAvailability();
        if (avail.available || avail.error || Date.now() >= deadline) {
          console.log(
            JSON.stringify({
              smokeTest: 'ok',
              blocklistDomains: blocklist.size(),
              defaultDownloadDir: storage.defaultDownloadDir,
              engine: avail,
              telemetry: engineHost.getLatestTelemetry(),
            }),
          );
          isQuitting = true;
          app.quit();
          return;
        }
        setTimeout(pollReady, 200);
      };
      setTimeout(pollReady, 200);
    }
  });

  app.on('before-quit', async () => {
    isQuitting = true;
    await engineHost.shutdown();
  });
}

void app.whenReady().then(bootstrap);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
