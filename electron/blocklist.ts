import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

/**
 * Host/domain blocklist loaded from `resources/blocklists/blocklist.txt` and `miners.txt`.
 * Performs O(1) exact and parent-subdomain lookups matching Android `Blocklist.kt`.
 */
export class DomainBlocklist {
  private domains: Set<string> = new Set();
  private allowHosts: Set<string> = new Set();
  private customDomains: Set<string> = new Set();
  private enabled = true;
  private loaded = false;
  private loadPromise: Promise<void> | null = null;

  private resolveResource(filename: string): string | null {
    const appRoot = app.getAppPath();
    const candidates = [
      path.join(appRoot, 'resources', 'blocklists', filename),
      path.join(process.resourcesPath ?? appRoot, 'blocklists', filename),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }

  private parseInto(target: Set<string>, content: string): void {
    const len = content.length;
    let pos = 0;
    while (pos < len) {
      let end = content.indexOf('\n', pos);
      if (end === -1) end = len;
      let line = content.slice(pos, end);
      pos = end + 1;

      const commentIdx = line.indexOf('#');
      if (commentIdx >= 0) line = line.slice(0, commentIdx);
      line = line.trim();
      if (!line || line.charCodeAt(0) === 33 /* '!' */) continue;

      // Hosts format: `0.0.0.0 domain.com` or `127.0.0.1 domain.com`
      let sep = -1;
      for (let i = 0; i < line.length; i++) {
        const ch = line.charCodeAt(i);
        if (ch === 32 || ch === 9) {
          sep = i;
          break;
        }
      }
      const rawHost = sep >= 0 ? line.slice(sep + 1).trimStart() : line;
      let hostEnd = rawHost.length;
      for (let i = 0; i < rawHost.length; i++) {
        const ch = rawHost.charCodeAt(i);
        if (ch === 32 || ch === 9) {
          hostEnd = i;
          break;
        }
      }
      const host = (hostEnd < rawHost.length ? rawHost.slice(0, hostEnd) : rawHost).toLowerCase();
      if (!host || host === 'localhost' || host === '0.0.0.0' || host === '127.0.0.1') continue;
      target.add(host);
    }
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async () => {
      this.domains.clear();
      for (const name of ['blocklist.txt', 'miners.txt']) {
        const p = this.resolveResource(name);
        if (!p) continue;
        try {
          const text = await fs.promises.readFile(p, 'utf8');
          this.parseInto(this.domains, text);
        } catch {
          // ignore unreadable list
        }
      }
      this.loaded = true;
    })();
    return this.loadPromise;
  }

  loadBuiltIn(): void {
    this.domains.clear();
    for (const name of ['blocklist.txt', 'miners.txt']) {
      const p = this.resolveResource(name);
      if (!p) continue;
      try {
        this.parseInto(this.domains, fs.readFileSync(p, 'utf8'));
      } catch {
        // ignore unreadable list
      }
    }
    this.loaded = true;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setAllowHosts(hosts: string[]): void {
    this.allowHosts = new Set(hosts.map((h) => h.trim().toLowerCase()).filter(Boolean));
  }

  setCustomListText(text: string): void {
    this.customDomains.clear();
    if (text) this.parseInto(this.customDomains, text);
  }

  size(): number {
    return this.domains.size + this.customDomains.size;
  }

  isBlocked(hostname: string, pageHost?: string | null): boolean {
    if (!this.enabled) return false;
    const host = hostname.trim().toLowerCase().replace(/\.$/, '');
    if (!host) return false;
    if (pageHost && this.allowHosts.has(pageHost.trim().toLowerCase())) return false;
    if (this.allowHosts.has(host)) return false;

    let cur = host;
    while (cur) {
      if (this.domains.has(cur) || this.customDomains.has(cur)) return true;
      const dot = cur.indexOf('.');
      if (dot < 0) break;
      cur = cur.slice(dot + 1);
    }
    return false;
  }
}
