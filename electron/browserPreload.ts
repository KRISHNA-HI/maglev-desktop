import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('__maglevPostScan', (report: unknown) => {
  ipcRenderer.send('browser:scanReport', report);
});
