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

  constructor() {
    this.loadBuiltIn();
  }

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
    for (const rawLine of content.split(/\r?\n/)) {
      let line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith('!')) continue;
      const hash = line.indexOf('#');
      if (hash >= 0) line = line.slice(0, hash).trim();
      if (!line) continue;
      // Hosts format: `0.0.0.0 domain.com` or `127.0.0.1 domain.com`
      const parts = line.split(/\s+/);
      const host = (parts.length >= 2 ? parts[1] : parts[0]).toLowerCase();
      if (!host || host === 'localhost' || host === '0.0.0.0' || host === '127.0.0.1') continue;
      target.add(host);
    }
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
