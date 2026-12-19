const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    platform: process.platform,
    exportPDF: () => ipcRenderer.send('export-pdf'),
    // Called once per finished download with { state: 'completed' | 'cancelled' | 'interrupted', filename }.
    // Returns a function that stops listening.
    onDownloadDone: (callback) => {
        const handler = (_event, result) => callback(result);
        ipcRenderer.on('download-done', handler);
        return () => ipcRenderer.removeListener('download-done', handler);
    }
});
