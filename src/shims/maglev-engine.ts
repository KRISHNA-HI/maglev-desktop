export * from '../shared/MaglevEngine.types';
export * from '../shared/MaglevSettings.types';
export * from '../shared/snapshotMapping';
export * from '../shared/toNativeConfig';
export * from '../shared/magnet';
export * from '../shared/downloadLink';
export * from '../shared/trackerUrl';

import Storage from './kv-store';
import { desktop } from './desktopBridge';
import {
  DEFAULT_SETTINGS,
  type MaglevSettings,
} from '../shared/MaglevSettings.types';
import { toGovernance, toNativeConfig } from '../shared/toNativeConfig';
import { snakeizeKeys } from '../shared/snapshotMapping';

const SETTINGS_KEY = 'maglev_settings';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function mergeWithDefaults<T>(defaults: T, stored: unknown): T {
  if (!isPlainObject(defaults)) {
    if (Array.isArray(defaults)) return (Array.isArray(stored) ? stored : defaults) as T;
    return (typeof stored === typeof defaults ? stored : defaults) as T;
  }
  const out: Record<string, unknown> = {};
  const src = isPlainObject(stored) ? stored : {};
  for (const key of Object.keys(defaults)) {
    out[key] = mergeWithDefaults((defaults as Record<string, unknown>)[key], src[key]);
  }
  return out as T;
}

class DesktopSettingsStore {
  private settings: MaglevSettings;
  private listeners = new Set<(s: MaglevSettings) => void>();

  constructor() {
    this.settings = this.load();
  }

  private load(): MaglevSettings {
    const raw = Storage.getItemSync(SETTINGS_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    try {
      const parsed = JSON.parse(raw);
      const body = isPlainObject(parsed) && isPlainObject(parsed.settings) ? parsed.settings : parsed;
      return mergeWithDefaults(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), body);
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
  }

  getSettings(): MaglevSettings {
    return this.settings;
  }

  reloadFromStorage(): MaglevSettings {
    this.settings = this.load();
    for (const fn of this.listeners) fn(this.settings);
    return this.settings;
  }

  updateSettings(
    updater: Partial<MaglevSettings> | ((prev: MaglevSettings) => Partial<MaglevSettings>),
  ): MaglevSettings {
    const patch = typeof updater === 'function' ? updater(this.settings) : updater;
    const next: MaglevSettings = {
      ...this.settings,
      ...patch,
      appearance: { ...this.settings.appearance, ...(patch.appearance ?? {}) },
      storage: { ...this.settings.storage, ...(patch.storage ?? {}) },
      bandwidth: { ...this.settings.bandwidth, ...(patch.bandwidth ?? {}) },
      network: {
        ...this.settings.network,
        ...(patch.network ?? {}),
        proxy: { ...this.settings.network.proxy, ...(patch.network?.proxy ?? {}) },
      },
      power: { ...this.settings.power, ...(patch.power ?? {}) },
      subtitles: { ...this.settings.subtitles, ...(patch.subtitles ?? {}) },
    };
    this.settings = next;
    Storage.setItemSync(SETTINGS_KEY, JSON.stringify({ schemaVersion: 3, settings: next }));
    for (const fn of this.listeners) fn(next);
    return next;
  }

  subscribe(fn: (s: MaglevSettings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const settingsStore = new DesktopSettingsStore();

export const maglevEngine = {
  async init() {
    const s = settingsStore.reloadFromStorage();
    const res = await desktop().engineInit(toNativeConfig(s) as unknown as Record<string, unknown>);
    await desktop().engineSetGovernance(toGovernance(s) as unknown as Record<string, unknown>);
    return res;
  },
  async shutdown() {
    return desktop().engineShutdown();
  },
  async restartEngine() {
    const s = settingsStore.getSettings();
    return desktop().engineRestart(toNativeConfig(s) as unknown as Record<string, unknown>);
  },
  async applySettings(s: MaglevSettings) {
    const res = await desktop().engineCall('nativeApplyConfig', JSON.stringify(toNativeConfig(s)));
    await desktop().engineSetGovernance(toGovernance(s) as unknown as Record<string, unknown>);
    return res;
  },
  async getEffectiveConfig() {
    return desktop().engineCall('nativeGetEffectiveConfig');
  },
  async resolveMetadata(source: string, timeoutMs = 45_000) {
    return desktop().engineCall('nativeResolveMetadata', source, timeoutMs);
  },
  async getResolveActivity(infoHash: string) {
    return desktop().engineCall('nativeResolveActivity', infoHash);
  },
  async cancelResolve(infoHash: string) {
    return desktop().engineCall('nativeCancelResolve', infoHash);
  },
  async addTorrent(source: string, options: Record<string, unknown> = {}) {
    const s = settingsStore.getSettings();
    const outputFolder = (options.outputFolder as string | undefined) || s.downloadFolder?.uri || undefined;
    return desktop().engineAddTorrent(source, snakeizeKeys({ ...options, outputFolder }));
  },
  async listTorrents() {
    return desktop().engineCall('nativeListTorrents');
  },
  async getDetail(id: string) {
    return desktop().engineCall('nativeGetDetail', id);
  },
  async pause(id: string) {
    return desktop().engineCall('nativePause', id);
  },
  async resume(id: string) {
    return desktop().engineCall('nativeResume', id);
  },
  async resumeAnyway(id: string) {
    return desktop().engineCall('nativeResumeAnyway', id);
  },
  async recheck(id: string) {
    return desktop().engineCall('nativeRecheck', id);
  },
  async delete(id: string, deleteFiles = false) {
    return desktop().engineCall('nativeDelete', id, deleteFiles);
  },
  async setIncludedFiles(id: string, indices: number[]) {
    return desktop().engineCall('nativeSetIncludedFiles', id, JSON.stringify(indices));
  },
  async setFilePriorities(id: string, entries: Array<{ index: number; priority: string }>) {
    return desktop().engineCall('nativeSetFilePriorities', id, JSON.stringify(entries));
  },
  async removeFiles(id: string, indices: number[]) {
    return desktop().engineCall('nativeRemoveFiles', id, JSON.stringify(indices));
  },
  async setTorrentLimits(id: string, limits: { downBps: number; upBps: number }) {
    return desktop().engineCall('nativeSetTorrentLimits', id, JSON.stringify(snakeizeKeys(limits)));
  },
  async moveStorage(id: string, destDir: string) {
    return desktop().engineCall('nativeMoveStorage', id, destDir);
  },
  async reannounce(id: string) {
    return desktop().engineCall('nativeReannounce', id);
  },
  async addTrackers(id: string, urls: string[]) {
    return desktop().engineCall('nativeAddTrackers', id, JSON.stringify(urls));
  },
  async removeTracker(id: string, url: string) {
    return desktop().engineCall('nativeRemoveTracker', id, url);
  },
  async exportTorrent(id: string, destPath: string) {
    return desktop().engineCall('nativeExportTorrent', id, destPath);
  },
  async getPieceBitfield(id: string) {
    return desktop().engineGetPieceBitfield(id);
  },
  async streamUrl(id: string, fileIndex: number) {
    return desktop().engineCall('nativeStreamUrl', id, fileIndex);
  },
  async setGlobalLimits(downBps: number, upBps: number) {
    return desktop().engineCall('nativeSetGlobalLimits', downBps, upBps);
  },
  async probeUrl(url: string, options: Record<string, unknown> = {}, timeoutMs = 15_000) {
    return desktop().engineCall('nativeProbeUrl', url, JSON.stringify(snakeizeKeys(options)), timeoutMs);
  },
  async probeStream(url: string, options: Record<string, unknown> = {}, timeoutMs = 20_000) {
    return desktop().engineCall('nativeProbeStream', url, JSON.stringify(snakeizeKeys(options)), timeoutMs);
  },
  async addDownload(url: string, options: Record<string, unknown> = {}) {
    const s = settingsStore.getSettings();
    const folder = (options.folder as string | undefined) || s.downloadFolder?.uri || undefined;
    return desktop().engineAddDownload(url, snakeizeKeys({ ...options, folder }));
  },
  async pauseDownload(id: string) {
    return desktop().engineCall('nativePauseDownload', id);
  },
  async resumeDownload(id: string) {
    return desktop().engineCall('nativeResumeDownload', id);
  },
  async resumeDownloadAnyway(id: string) {
    return desktop().engineCall('nativeResumeDownloadAnyway', id);
  },
  async retryDownload(id: string) {
    return desktop().engineCall('nativeRetryDownload', id);
  },
  async removeDownload(id: string, deleteFiles = false) {
    return desktop().engineCall('nativeRemoveDownload', id, deleteFiles);
  },
  async refreshDownloadUrl(id: string, url: string, options: Record<string, unknown> = {}) {
    return desktop().engineCall('nativeRefreshDownloadUrl', id, url, JSON.stringify(snakeizeKeys(options)));
  },
  async allowLanHost(id: string) {
    return desktop().engineCall('nativeAllowLanHost', id);
  },
  async setDownloadLimits(id: string, limits: { downLimitBps: number }) {
    return desktop().engineCall('nativeSetDownloadLimits', id, JSON.stringify(snakeizeKeys(limits)));
  },
  async getFreeSpace(folder?: string) {
    const info = await desktop().getFreeSpace(folder);
    return {
      availableBytes: info.availableBytes,
      totalBytes: info.totalBytes,
      path: info.path,
    };
  },
  async pickDownloadFolder() {
    return desktop().pickFolder();
  },
  async videoSitesResolve(url: string) {
    return desktop().videoSitesResolve(url);
  },
  async videoSitesStatus() {
    return desktop().videoSitesStatus();
  },
  async videoSitesUpdate() {
    return desktop().videoSitesInstallYtDlp();
  },
  async getActiveBlocks() {
    return desktop().engineGetActiveBlocks();
  },
  async version() {
    return desktop().engineCall('nativeVersion');
  },
};

export async function clearBrowserData(opts: { cookies: boolean; cache: boolean }) {
  return desktop().browserClearData(opts);
}

export async function clearCookies() {
  return desktop().browserClearData({ cookies: true, cache: false });
}

export function setHistoryWipeOnClose(_v: boolean) {}
export function updateBlocklist(_urls: string[]) {}
