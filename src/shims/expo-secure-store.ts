import { desktop } from './desktopBridge';

export async function getItemAsync(key: string): Promise<string | null> {
  return desktop().secretGet(key);
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  await desktop().secretSet(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  await desktop().secretDelete(key);
}

export default { getItemAsync, setItemAsync, deleteItemAsync };
