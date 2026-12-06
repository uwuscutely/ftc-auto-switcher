const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("ftc", {
  action: (kind, arg) => ipcRenderer.invoke("action", kind, arg),
  on: (type, fn) => {
    if (["log", "status", "program", "field"].includes(type))
      ipcRenderer.on(type, (_e, value) => fn(value));
  },
});
