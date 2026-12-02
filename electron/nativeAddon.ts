import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

export interface NativeResult<T = Record<string, unknown>> {
  ok: boolean;
  code?: string;
  message?: string;
  [key: string]: unknown;
}

export function camelizeKeys<T = any>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => camelizeKeys(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = camelizeKeys(v);
    }
    return out as T;
  }
  return value as T;
}

export function snakeizeKeys<T = any>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => snakeizeKeys(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)] = snakeizeKeys(v);
    }
    return out as T;
  }
  return value as T;
}

export interface MaglevNodeBinding {
  nativeInit(configJson: string, sessionDir: string, defaultDownloadDir: string): Promise<string>;
  nativeShutdown(): Promise<string>;
  nativeResolveMetadata(source: string, timeoutMs: number): Promise<string>;
  nativeResolveActivity(infoHash: string): Promise<string>;
  nativeCancelResolve(infoHash: string): Promise<string>;
  nativeAddTorrent(source: string, optionsJson: string): Promise<string>;
  nativeListTorrents(): Promise<string>;
  nativeGetDetail(id: string): Promise<string>;
  nativePause(id: string): Promise<string>;
  nativeResume(id: string): Promise<string>;
  nativeResumeAnyway(id: string): Promise<string>;
  nativeRecheck(id: string): Promise<string>;
  nativeDelete(id: string, deleteFiles: boolean): Promise<string>;
  nativeSetIncludedFiles(id: string, indicesJson: string): Promise<string>;
  nativeSetFilePriorities(id: string, prioritiesJson: string): Promise<string>;
  nativeRemoveFiles(id: string, indicesJson: string): Promise<string>;
  nativeSetTorrentLimits(id: string, limitsJson: string): Promise<string>;
  nativeMoveStorage(id: string, destDir: string): Promise<string>;
  nativeReannounce(id: string): Promise<string>;
  nativeAddTrackers(id: string, urlsJson: string): Promise<string>;
  nativeRemoveTracker(id: string, url: string): Promise<string>;
  nativeExportTorrent(id: string, destPath: string): Promise<string>;
  nativeSetHealth(id: string, tag: string): Promise<string>;
  nativeReleaseToHealth(id: string): Promise<string>;
  nativeScanFileHealth(): Promise<string>;
  nativeFileHealth(id: string): Promise<string>;
  nativeResolveFiles(id: string, action: string, indicesJson: string, dir: string): Promise<string>;
  nativeSetGlobalLimits(downBps: number, upBps: number): Promise<string>;
  nativeApplyConfig(configJson: string): Promise<string>;
  nativeGetEffectiveConfig(): Promise<string>;
  nativeSetTransfersAllowed(allowed: boolean, reason: string): Promise<string>;
  nativeSetNetworkMetered(metered: boolean): Promise<string>;
  nativeSetNetworkOff(off: boolean): Promise<string>;
  nativeNetworkChanged(): Promise<string>;
  nativeGetPieceBitfield(id: string): Promise<Buffer>;
  nativeStreamUrl(id: string, fileIndex: number): Promise<string>;
  nativeVersion(): string;
  nativeProbeUrl(url: string, optionsJson: string, timeoutMs: number): Promise<string>;
  nativeProbeStream(url: string, optionsJson: string, timeoutMs: number): Promise<string>;
  nativeFinishMux(id: string, ok: boolean, errorMessage: string): Promise<string>;
  nativeAddDownload(url: string, optionsJson: string): Promise<string>;
  nativePauseDownload(id: string): Promise<string>;
  nativeResumeDownload(id: string): Promise<string>;
  nativeResumeDownloadAnyway(id: string): Promise<string>;
  nativeRetryDownload(id: string): Promise<string>;
  nativeRemoveDownload(id: string, deleteFiles: boolean): Promise<string>;
  nativeRefreshDownloadUrl(id: string, url: string, optionsJson: string): Promise<string>;
  nativeAllowLanHost(id: string): Promise<string>;
  nativeSetDownloadLimits(id: string, json: string): Promise<string>;
}

let cachedBinding: MaglevNodeBinding | null = null;
let loadError: string | null = null;

function findAddonCandidates(): string[] {
  const appRoot = app.getAppPath();
  const candidates = [
    path.join(appRoot, 'native', 'maglev-node', 'maglev_node.node'),
    path.join(appRoot, 'native', 'maglev-node', `maglev-node.${process.platform}-${process.arch}.node`),
    path.join(appRoot, 'native', 'target', 'release', 'maglev_node.node'),
    path.join(appRoot, 'native', 'target', 'release', 'libmaglev_node.node'),
    path.join(appRoot, 'native', 'target', 'debug', 'maglev_node.node'),
    path.join(process.resourcesPath ?? appRoot, 'native', 'maglev_node.node'),
  ];
  return candidates;
}

export function loadNativeBinding(): { binding: MaglevNodeBinding | null; error: string | null } {
  if (cachedBinding) return { binding: cachedBinding, error: null };
  for (const candidate of findAddonCandidates()) {
    if (fs.existsSync(candidate)) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        cachedBinding = require(candidate) as MaglevNodeBinding;
        loadError = null;
        return { binding: cachedBinding, error: null };
      } catch (err) {
        loadError = err instanceof Error ? err.message : String(err);
        return { binding: null, error: loadError };
      }
    }
  }
  loadError =
    'Native Rust engine addon (maglev_node.node) is not built yet. Install Rust + Visual Studio C++ Build Tools and run `npm run build:native`.';
  return { binding: null, error: loadError };
}

export function parseEnvelope<T = Record<string, unknown>>(rawJson: string, camelize = true): NativeResult<T> {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    return (camelize ? camelizeKeys(parsed) : parsed) as NativeResult<T>;
  } catch (err) {
    return {
      ok: false,
      code: 'INTERNAL',
      message: err instanceof Error ? err.message : 'Invalid engine JSON response',
    };
  }
}

export function unavailableResult(message?: string): NativeResult {
  return {
    ok: false,
    code: 'ENGINE_UNAVAILABLE',
    message:
      message ||
      loadError ||
      'The native download engine is not available. Build maglev-node to enable downloads and torrents.',
  };
}
