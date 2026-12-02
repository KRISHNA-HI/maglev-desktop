import { desktop } from './desktopBridge';

const cache = new Map<string, string>();
let hydrated = false;

export async function hydrateKvStore(): Promise<void> {
  if (hydrated) return;
  try {
    const all = await desktop().kvLoadAll();
    for (const [k, v] of Object.entries(all)) {
      cache.set(k, v);
    }
  } catch {
    // ignore
  }
  hydrated = true;
}

const Storage = {
  getItemSync(key: string): string | null {
    return cache.get(key) ?? null;
  },
  setItemSync(key: string, value: string): void {
    cache.set(key, value);
    void desktop().kvSet(key, value);
  },
  removeItemSync(key: string): void {
    cache.delete(key);
    void desktop().kvDelete(key);
  },
  async getItem(key: string): Promise<string | null> {
    return cache.get(key) ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    cache.set(key, value);
    await desktop().kvSet(key, value);
  },
  async removeItem(key: string): Promise<void> {
    cache.delete(key);
    await desktop().kvDelete(key);
  },
};

export { Storage };
export default Storage;
