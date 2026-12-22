// Brücke zwischen Oberfläche und Windows.
const { contextBridge, ipcRenderer: ipc } = require('electron');
contextBridge.exposeInMainWorld('omsiHost', {
  frame: true, // eigene Titelleiste, Windows zeichnet nur die Knöpfe
  fs: { exists: p => ipc.invoke('exists', p), readdir: p => ipc.invoke('readdir', p), readFile: (p, enc) => ipc.invoke('readFile', p, enc) },
  pickHof: start => ipc.invoke('pickHof', start),
  pickFolder: start => ipc.invoke('pickFolder', start),
  steamPath: () => ipc.invoke('steamPath'),
  version: () => ipc.invoke('version'),
  updateCheck: () => ipc.invoke('updateCheck'),
  updateInstall: () => ipc.invoke('updateInstall'),
  save: async ({ filename, data }) => ipc.invoke('save', filename, new Uint8Array(await data.arrayBuffer())),
});
