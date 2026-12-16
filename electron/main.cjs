// 纯本地桌面壳：沙箱隔离、默认零联网（拦截一切外部请求）；唯一 IPC 为打开配置目录。
const { app, BrowserWindow, session, ipcMain, shell } = require('electron');
const path = require('path');
// Dev server is only ever reachable in an unpackaged dev run; a packaged
// build must not allowlist localhost (local-service probing surface).
const DEV = !app.isPackaged && process.env.VITE_DEV === '1';
const DEV_URL = 'http://127.0.0.1:5173';
const INDEX = path.join(__dirname, '..', 'dist', 'index.html');
function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, title: '菲律宾语文案智能断行工具',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    const ok = DEV ? url.startsWith(DEV_URL) : url === 'file://' + INDEX.replace(/\\/g, '/');
    if (!ok) e.preventDefault();
  });
  if (DEV) win.loadURL(DEV_URL);
  else win.loadFile(INDEX);
}
// 唯一 IPC：打开本机配置目录。无参数、校验发送方为自身页面，渲染层不能指定任意路径。
ipcMain.handle('fsb:open-config-dir', async (event) => {
  const url = event.senderFrame ? event.senderFrame.url : '';
  const ok = DEV ? url.startsWith(DEV_URL) : url === 'file://' + INDEX.replace(/\\/g, '/');
  if (!ok) return false;
  const err = await shell.openPath(app.getPath('userData'));
  return err === '';
});
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    const u = details.url;
    cb({ cancel: !(u.startsWith('file://') || u.startsWith('data:') || u.startsWith('blob:') || (DEV && u.startsWith(DEV_URL))) });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
