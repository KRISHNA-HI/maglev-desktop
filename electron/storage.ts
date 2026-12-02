import fs from 'node:fs';
import path from 'node:path';
import { app, dialog, safeStorage, shell } from 'electron';

export class DesktopStorage {
  readonly userDataDir: string;
  readonly sessionDir: string;
  readonly defaultDownloadDir: string;
  readonly kvFilePath: string;
  readonly secretsFilePath: string;
  private kvCache: Map<string, string> = new Map();
  private secretsCache: Map<string, string> = new Map();

  constructor() {
    this.userDataDir = app.getPath('userData');
    this.sessionDir = path.join(this.userDataDir, 'maglev-session');
    this.defaultDownloadDir = path.join(app.getPath('downloads'), 'Maglev');
    this.kvFilePath = path.join(this.userDataDir, 'maglev-kv.json');
    this.secretsFilePath = path.join(this.userDataDir, 'maglev-secrets.json');

    fs.mkdirSync(this.sessionDir, { recursive: true });
    fs.mkdirSync(this.defaultDownloadDir, { recursive: true });
    this.loadKv();
    this.loadSecrets();
  }

  private loadKv(): void {
    try {
      if (fs.existsSync(this.kvFilePath)) {
        const raw = JSON.parse(fs.readFileSync(this.kvFilePath, 'utf8')) as Record<string, string>;
        for (const [k, v] of Object.entries(raw)) {
          if (typeof v === 'string') this.kvCache.set(k, v);
        }
      }
    } catch {
      // keep empty cache if file is corrupted
    }
  }

  private flushKv(): void {
    const tmp = `${this.kvFilePath}.tmp`;
    const obj: Record<string, string> = {};
    for (const [k, v] of this.kvCache.entries()) obj[k] = v;
    fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
    fs.renameSync(tmp, this.kvFilePath);
  }

  private loadSecrets(): void {
    try {
      if (fs.existsSync(this.secretsFilePath)) {
        const raw = JSON.parse(fs.readFileSync(this.secretsFilePath, 'utf8')) as Record<string, string>;
        for (const [k, v] of Object.entries(raw)) {
          if (typeof v === 'string') this.secretsCache.set(k, v);
        }
      }
    } catch {
      // ignore
    }
  }

  private flushSecrets(): void {
    const tmp = `${this.secretsFilePath}.tmp`;
    const obj: Record<string, string> = {};
    for (const [k, v] of this.secretsCache.entries()) obj[k] = v;
    fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
    fs.renameSync(tmp, this.secretsFilePath);
  }

  getKv(key: string): string | null {
    return this.kvCache.get(key) ?? null;
  }

  setKv(key: string, value: string): void {
    this.kvCache.set(key, value);
    this.flushKv();
  }

  deleteKv(key: string): void {
    this.kvCache.delete(key);
    this.flushKv();
  }

  getAllKv(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.kvCache.entries()) out[k] = v;
    return out;
  }

  getSecret(key: string): string | null {
    const encoded = this.secretsCache.get(key);
    if (!encoded) return null;
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(encoded, 'base64'));
      }
      return Buffer.from(encoded, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }

  setSecret(key: string, value: string): void {
    const buf = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(value)
      : Buffer.from(value, 'utf8');
    this.secretsCache.set(key, buf.toString('base64'));
    this.flushSecrets();
  }

  deleteSecret(key: string): void {
    this.secretsCache.delete(key);
    this.flushSecrets();
  }

  getFreeSpace(targetFolder?: string): { availableBytes: number; totalBytes: number; path: string } {
    let probe = targetFolder || this.defaultDownloadDir;
    while (probe && !fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    try {
      const stats = fs.statfsSync(probe);
      const bsize = Number(stats.bsize);
      return {
        availableBytes: Number(stats.bavail) * bsize,
        totalBytes: Number(stats.blocks) * bsize,
        path: probe,
      };
    } catch {
      return { availableBytes: 0, totalBytes: 0, path: probe };
    }
  }

  async pickFolder(defaultPath?: string): Promise<{ uri: string; displayName: string; mode: 'direct' } | null> {
    const res = await dialog.showOpenDialog({
      defaultPath: defaultPath || this.defaultDownloadDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const picked = res.filePaths[0];
    return {
      uri: picked,
      displayName: path.basename(picked) || picked,
      mode: 'direct',
    };
  }

  async pickTorrentFile(): Promise<string | null> {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Torrent files', extensions: ['torrent'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  }

  async openFile(filePath: string): Promise<{ ok: boolean; error?: string }> {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: 'File not found on disk' };
    }
    const err = await shell.openPath(filePath);
    return err ? { ok: false, error: err } : { ok: true };
  }

  showInFolder(targetPath: string): void {
    if (fs.existsSync(targetPath)) {
      const stat = fs.statSync(targetPath);
      if (stat.isDirectory()) {
        void shell.openPath(targetPath);
      } else {
        shell.showItemInFolder(targetPath);
      }
    } else {
      void shell.openPath(this.defaultDownloadDir);
    }
  }
}
