const { contextBridge, ipcRenderer } = require('electron')

// Only the main process sees the path chosen in the system dialog.
contextBridge.exposeInMainWorld('framecut', {
  chooseSave: (name) => ipcRenderer.invoke('framecut:choose-save', name),
})
