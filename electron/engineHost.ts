import { Notification, net, powerMonitor } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  loadNativeBinding,
  parseEnvelope,
  unavailableResult,
  type MaglevNodeBinding,
  type NativeResult,
} from './nativeAddon';
import type { DesktopStorage } from './storage';
import type { VideoSitesManager } from './videoSites';

export type TelemetryListener = (payload: {
  torrents: any[];
  downloads: any[];
  engineAvailable: boolean;
  engineError: string | null;
}) => void;

export type CompletionListener = (item: { id: string; name: string; kind: 'torrent' | 'download'; outputFolder?: string }) => void;

const BUSY_POLL_MS = 1000;
const IDLE_POLL_MS = 5000;

export class DesktopEngineHost {
  private binding: MaglevNodeBinding | null = null;
  private bindingError: string | null = null;
  private initialized = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private lastTorrents: any[] = [];
  private lastDownloads: any[] = [];
  private knownFinished: Set<string> = new Set();
  private muxInFlight: Set<string> = new Set();
  private telemetryListeners: Set<TelemetryListener> = new Set();
  private completionListeners: Set<CompletionListener> = new Set();
  private governance: Record<string, any> = {};
  private networkOff = false;

  constructor(
    private readonly storage: DesktopStorage,
    private readonly videoSites: VideoSitesManager,
  ) {
    const loaded = loadNativeBinding();
    this.binding = loaded.binding;
    this.bindingError = loaded.error;
  }

  getEngineAvailability(): { available: boolean; error: string | null } {
    return { available: this.binding !== null && this.initialized, error: this.bindingError };
  }

  onTelemetry(fn: TelemetryListener): () => void {
    this.telemetryListeners.add(fn);
    return () => this.telemetryListeners.delete(fn);
  }

  onCompleted(fn: CompletionListener): () => void {
    this.completionListeners.add(fn);
    return () => this.completionListeners.delete(fn);
  }

  private emitTelemetry(): void {
    const payload = {
      torrents: this.lastTorrents,
      downloads: this.lastDownloads,
      engineAvailable: this.binding !== null && this.initialized,
      engineError: this.bindingError,
    };
    for (const fn of this.telemetryListeners) fn(payload);
  }

  async init(config: Record<string, unknown>): Promise<NativeResult> {
    const loaded = loadNativeBinding();
    this.binding = loaded.binding;
    this.bindingError = loaded.error;
    if (!this.binding) {
      this.emitTelemetry();
      return unavailableResult(this.bindingError ?? undefined);
    }

    const raw = await this.binding.nativeInit(
      JSON.stringify(config),
      this.storage.sessionDir,
      this.storage.defaultDownloadDir,
    );
    const res = parseEnvelope(raw);
    if (res.ok) {
      this.initialized = true;
      await this.applyGovernance();
      await this.binding.nativeSetTransfersAllowed(true, 'startup');
      this.startPolling();
      await this.pollNow();
    } else {
      this.bindingError = res.message ?? 'Engine initialization failed';
    }
    this.emitTelemetry();
    return res;
  }

  async shutdown(): Promise<NativeResult> {
    this.stopPolling();
    if (!this.binding || !this.initialized) return { ok: true };
    const raw = await this.binding.nativeShutdown();
    this.initialized = false;
    return parseEnvelope(raw);
  }

  async restart(config: Record<string, unknown>): Promise<NativeResult> {
    await this.shutdown();
    return this.init(config);
  }

  private startPolling(): void {
    this.stopPolling();
    const tick = async () => {
      await this.pollNow();
      const busy =
        this.lastTorrents.some((t) =>
          ['INITIALIZING', 'QUEUED', 'DOWNLOADING', 'CHECKING', 'MOVING'].includes(t.state),
        ) ||
        this.lastDownloads.some((d) =>
          ['resolving', 'queued', 'downloading', 'verifying'].includes(d.state),
        );
      this.pollTimer = setTimeout(tick, busy ? BUSY_POLL_MS : IDLE_POLL_MS);
    };
    this.pollTimer = setTimeout(tick, BUSY_POLL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async pollNow(): Promise<void> {
    if (!this.binding || !this.initialized) return;
    try {
      const raw = await this.binding.nativeListTorrents();
      const res = parseEnvelope<{ torrents?: any[]; downloads?: any[] }>(raw);
      if (!res.ok) return;
      const torrents = Array.isArray(res.torrents) ? res.torrents : [];
      const downloads = Array.isArray(res.downloads) ? res.downloads : [];

      for (const t of torrents) {
        if (t.finished && !this.knownFinished.has(`t:${t.id}`)) {
          this.knownFinished.add(`t:${t.id}`);
          this.notifyCompletion({ id: t.id, name: t.name, kind: 'torrent', outputFolder: t.outputFolder });
        }
      }
      for (const d of downloads) {
        if (d.state === 'verifying' && d.muxNeeded === true && d.folder && d.name && !this.muxInFlight.has(d.id)) {
          const videoPath = path.join(d.folder, `${d.name}.video.part`);
          const audioPath = path.join(d.folder, `${d.name}.audio.part`);
          const outputPath = path.join(d.folder, d.name);
          void this.handleMuxJob(d.id, videoPath, audioPath, outputPath);
        }
        if (d.state === 'finished' && !this.knownFinished.has(`d:${d.id}`)) {
          this.knownFinished.add(`d:${d.id}`);
          this.notifyCompletion({ id: d.id, name: d.name, kind: 'download', outputFolder: d.folder });
        }
      }

      this.lastTorrents = torrents;
      this.lastDownloads = downloads;
      this.emitTelemetry();
    } catch {
      // keep polling on transient error
    }
  }

  private async handleMuxJob(id: string, videoPath: string, audioPath: string, outputPath: string): Promise<void> {
    if (!this.binding || !this.initialized) return;
    this.muxInFlight.add(id);
    try {
      const res = await this.videoSites.muxMedia(videoPath, audioPath, outputPath);
      await this.binding.nativeFinishMux(id, res.ok, res.error ?? '');
      await this.pollNow();
    } finally {
      this.muxInFlight.delete(id);
    }
  }

  private notifyCompletion(item: { id: string; name: string; kind: 'torrent' | 'download'; outputFolder?: string }): void {
    for (const fn of this.completionListeners) fn(item);
    if (Notification.isSupported()) {
      new Notification({
        title: 'Download finished',
        body: item.name,
      }).show();
    }
  }

  getActiveBlocks(): Array<{ tag: string; label: string }> {
    const blocks: Array<{ tag: string; label: string }> = [];
    if (!net.isOnline()) blocks.push({ tag: 'offline', label: 'No internet connection' });
    if (this.governance.chargingOnly && powerMonitor.isOnBatteryPower()) {
      blocks.push({ tag: 'charging_only', label: 'Waiting for AC power' });
    }
    return blocks;
  }

  async setGovernance(gov: Record<string, any>): Promise<NativeResult> {
    this.governance = gov ?? {};
    await this.applyGovernance();
    return { ok: true };
  }

  async applyGovernance(): Promise<void> {
    if (!this.binding || !this.initialized) return;
    const online = net.isOnline();
    if (!online && !this.networkOff) {
      this.networkOff = true;
      await this.binding.nativeSetTransfersAllowed(false, 'offline');
    } else if (online && this.networkOff) {
      this.networkOff = false;
      await this.binding.nativeSetTransfersAllowed(true, 'offline');
    }

    const onBattery = powerMonitor.isOnBatteryPower();
    if (this.governance.chargingOnly && onBattery) {
      await this.binding.nativeSetTransfersAllowed(false, 'charging_only');
    } else {
      await this.binding.nativeSetTransfersAllowed(true, 'charging_only');
    }
  }

  private requireReady(): MaglevNodeBinding | null {
    if (!this.binding || !this.initialized) return null;
    return this.binding;
  }

  async call(method: keyof MaglevNodeBinding, ...args: any[]): Promise<NativeResult> {
    if (method === 'nativeVersion') {
      const loaded = loadNativeBinding();
      if (!loaded.binding) return { ok: true, engine: 'maglev-node', version: 'not-built' };
      return parseEnvelope(loaded.binding.nativeVersion());
    }
    const b = this.requireReady();
    if (!b) return unavailableResult(this.bindingError ?? undefined);
    const fn = b[method] as (...a: any[]) => Promise<string>;
    const raw = await fn(...args);
    const parsed = parseEnvelope(raw);
    void this.pollNow();
    return parsed;
  }

  async getPieceBitfield(id: string): Promise<number[]> {
    const b = this.requireReady();
    if (!b) return [];
    const buf = await b.nativeGetPieceBitfield(id);
    return Array.from(buf);
  }

  async addDownload(url: string, options: Record<string, unknown>): Promise<NativeResult> {
    const opts = { ...options };
    if (!opts.folder) opts.folder = this.storage.defaultDownloadDir;
    fs.mkdirSync(String(opts.folder), { recursive: true });
    return this.call('nativeAddDownload', url, JSON.stringify(opts));
  }

  async addTorrent(source: string, options: Record<string, unknown>): Promise<NativeResult> {
    const opts = { ...options };
    if (!opts.outputFolder && !opts.output_folder) {
      opts.output_folder = this.storage.defaultDownloadDir;
    }
    const targetDir = String(opts.output_folder ?? opts.outputFolder ?? this.storage.defaultDownloadDir);
    fs.mkdirSync(targetDir, { recursive: true });
    return this.call('nativeAddTorrent', source, JSON.stringify(opts));
  }

  getLatestTelemetry(): { torrents: any[]; downloads: any[]; engineAvailable: boolean; engineError: string | null } {
    return {
      torrents: this.lastTorrents,
      downloads: this.lastDownloads,
      engineAvailable: this.binding !== null && this.initialized,
      engineError: this.bindingError,
    };
  }
}
