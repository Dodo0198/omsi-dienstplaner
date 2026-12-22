// Dienstplaner für OMSI 2: öffnet das Fenster und gibt der Oberfläche in web/ Lesezugriff auf OMSI 2.
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto'), { execFile } = require('node:child_process');

// Updates: nur die Oberfläche (web/) wird nachgeladen, und zwar ausschließlich aus diesem GitHub-Repository.
const REPO = 'Dodo0198/omsi-dienstplaner', RAW = process.env.DIENSTPLANER_UPDATE_URL || `https://raw.githubusercontent.com/${REPO}/main/update/`;
const SHELL = 2; // Stand von main.js und preload.js; steigt nur, wenn ein neues Setup nötig ist
const UPD = () => path.join(app.getPath('userData'), 'web');
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let current = { version: '', dir: '' };
async function pickWeb() {
  current = { version: app.getVersion(), dir: path.join(__dirname, 'web') };
  try { const v = JSON.parse(await fs.readFile(path.join(UPD(), 'version.json'), 'utf8')); if (newer(v.version, current.version) && (v.minShell ?? 1) <= SHELL) current = { version: v.version, dir: UPD() }; } catch {}
}
const net = () => session.fromPartition('updates'); // eigene Sitzung, die Oberfläche selbst bleibt offline
const get = async (url, type) => { const r = await net().fetch(url + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return type === 'json' ? r.json() : Buffer.from(await r.arrayBuffer()); };
const SAFE = /^(?!.*\.\.)[\w-]+(\/[\w.-]+)*\.(html|js|css|json|woff2|txt)$/;
ipcMain.handle('version', () => current.version);
ipcMain.handle('updateCheck', async () => {
  const m = await get(RAW + 'manifest.json', 'json');
  return { current: current.version, latest: m.version, notes: m.notes ?? '', available: newer(m.version, current.version), setup: (m.minShell ?? 1) > SHELL };
});
ipcMain.handle('updateInstall', async () => {
  const m = await get(RAW + 'manifest.json', 'json'); if ((m.minShell ?? 1) > SHELL) throw new Error('Für diese Version ist ein neues Setup nötig.');
  const tmp = UPD() + '.neu'; await fs.rm(tmp, { recursive: true, force: true });
  for (const f of m.files) {
    if (!SAFE.test(f.path)) throw new Error('Ungültiger Dateiname in der Update-Liste: ' + f.path);
    const b = await get(RAW + 'web/' + f.path); if (crypto.createHash('sha256').update(b).digest('hex') !== f.sha256) throw new Error('Prüfsumme stimmt nicht: ' + f.path);
    await fs.mkdir(path.dirname(path.join(tmp, f.path)), { recursive: true }); await fs.writeFile(path.join(tmp, f.path), b);
  }
  await fs.writeFile(path.join(tmp, 'version.json'), JSON.stringify({ version: m.version, minShell: m.minShell ?? 1 }));
  await fs.rm(UPD(), { recursive: true, force: true }); await fs.rename(tmp, UPD());
  app.relaunch(); app.exit(0);
});

// Gelesen werden nur Fahrplan- und Einstellungsdateien, geschrieben nur über den Speichern-Dialog.
const READABLE = /\.(ttl|ttp|cfg|txt|vdf|hof)$/i;
ipcMain.handle('exists', (e, p) => fs.access(p).then(() => true, () => false));
ipcMain.handle('readdir', async (e, p) => (await fs.readdir(p, { withFileTypes: true })).map(x => ({ name: x.name, isFile: x.isFile(), isDirectory: x.isDirectory() })));
ipcMain.handle('readFile', async (e, p, enc) => { if (!READABLE.test(p)) throw new Error('EPERM: Dateityp nicht erlaubt'); return fs.readFile(p, enc === 'utf8' ? 'utf8' : undefined); });
ipcMain.handle('steamPath', () => new Promise(ok => process.platform !== 'win32' ? ok('') :
  execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { timeout: 5000 }, (err, out) => ok(/SteamPath\s+REG_SZ\s+(.+)/.exec(out || '')?.[1].trim() ?? ''))));
ipcMain.handle('pickFolder', async (e, start) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Ordner „OMSI 2“ auswählen', defaultPath: start ? path.normalize(start) : undefined, properties: ['openDirectory'] });
  return r.canceled ? '' : r.filePaths[0];
});
ipcMain.handle('pickHof', async (e, start) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: '.hof-Datei für die IBIS-Codes wählen', defaultPath: start ? path.join(path.normalize(start), 'Vehicles') : undefined, filters: [{ name: 'Hof-Dateien', extensions: ['hof'] }], properties: ['openFile'] });
  return r.canceled ? '' : r.filePaths[0];
});
ipcMain.handle('save', async (e, name, data) => {
  const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: path.join(app.getPath('documents'), path.basename(name)) });
  if (r.canceled) throw new Error('ECANCELED'); await fs.writeFile(r.filePath, Buffer.from(data));
});

function open() {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => cb({ cancel: true })); // das Programm arbeitet ohne Internet
  const w = new BrowserWindow({ width: 1360, height: 860, minWidth: 420, minHeight: 500, autoHideMenuBar: true, backgroundColor: '#f7c600', title: 'Dienstplaner für OMSI 2',
    // Fensterknöpfe in der eigenen gelben Titelleiste
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#f7c600', symbolColor: '#17171a', height: 46 }, webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.loadFile(path.join(current.dir, 'index.html'));
}
if (!app.requestSingleInstanceLock()) app.quit();
else { app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { w.restore(); w.focus(); } }); app.whenReady().then(pickWeb).then(open); app.on('window-all-closed', () => app.quit()); }
