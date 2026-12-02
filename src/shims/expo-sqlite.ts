export function openDatabaseSync(_name: string) {
  return {
    execSync() {},
    runSync() { return { changes: 0, lastInsertRowId: 0 }; },
    getFirstSync() { return null; },
    getAllSync() { return []; },
  };
}
export default { openDatabaseSync };
