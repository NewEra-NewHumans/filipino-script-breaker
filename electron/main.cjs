// 纯本地桌面壳：沙箱隔离、默认零联网（拦截一切外部请求）、无 IPC 业务面。
const { app, BrowserWindow, session, shell } = require('electron');
const path = require('path');
function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, title: '菲律宾语文案智能断行工具',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) e.preventDefault(); });
  if (process.env.VITE_DEV) win.loadURL('http://127.0.0.1:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    const u = details.url;
    cb({ cancel: !(u.startsWith('file://') || u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('http://127.0.0.1:5173')) });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
