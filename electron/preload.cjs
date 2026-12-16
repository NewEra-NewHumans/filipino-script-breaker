// 唯一 IPC 面：打开配置目录。不接受任何参数，渲染层无法指定路径。
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fsb', {
  openConfigDir: () => ipcRenderer.invoke('fsb:open-config-dir'),
});
