// Dienstplaner für OMSI 2: öffnet das Fenster und gibt der Oberfläche in web/ Lesezugriff auf OMSI 2.
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto'), { execFile } = require('node:child_process');

// Updates: das ganze Programm (main.js, preload.js, web/) wird nachgeladen, und zwar ausschließlich aus diesem GitHub-Repository.
// Gestartet wird es von boot.js; ältere Setups ohne boot.js starten main.js direkt.
const REPO = 'Dodo0198/omsi-dienstplaner', FIXED = process.env.DIENSTPLANER_UPDATE_URL;
// raw.githubusercontent.com hält Dateien bis zu 5 Minuten im Zwischenspeicher. Deshalb erst den neuesten Stand (Commit) bei GitHub
// erfragen und die Dateien genau dieses Stands laden; klappt das nicht, gilt der Zweig main.
let RAW = FIXED || `https://raw.githubusercontent.com/${REPO}/main/update/`;
const fresh = async () => { if (FIXED) return; try { const r = await net().fetch(`https://api.github.com/repos/${REPO}/commits/main`, { cache: 'no-store', headers: { Accept: 'application/vnd.github.sha' } }); const sha = (await r.text()).trim(); if (r.ok && /^[0-9a-f]{40}$/.test(sha)) RAW = `https://raw.githubusercontent.com/${REPO}/${sha}/update/`; } catch {} };
const B = global.dienstplaner ?? { boot: 0, updDir: path.join(app.getPath('userData'), 'app'), dir: __dirname, version: app.getVersion(),
  newer: () => false };
// Versionen haben bis zu vier Stellen (0.7.0.1). Der Vergleich steht hier, damit Updates ihn mitbringen.
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const bundled = (() => { try { return require(path.join(B.dir, 'package.json')).release; } catch { return ''; } })();
const current = { version: bundled || B.version, dir: path.join(B.dir, 'web') };
const net = () => session.fromPartition('updates'); // eigene Sitzung, die Oberfläche selbst bleibt offline
const get = async (url, type) => { const r = await net().fetch(url + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return type === 'json' ? r.json() : Buffer.from(await r.arrayBuffer()); };
const SAFE = /^(?!.*\.\.)[\w-]+(\/[\w.-]+)*\.(html|js|css|json|woff2|txt)$/;
const needSetup = m => (m.boot ?? 99) > B.boot;
ipcMain.handle('version', () => current.version);
ipcMain.handle('updateCheck', async () => {
  await fresh(); const m = await get(RAW + 'manifest.json', 'json');
  return { current: current.version, latest: m.version, notes: m.notes ?? '', changes: (m.history ?? []).filter(h => newer(h.version, current.version)), available: newer(m.version, current.version), setup: needSetup(m) };
});
ipcMain.handle('updateInstall', async () => {
  await fresh(); const m = await get(RAW + 'manifest.json', 'json'); if (needSetup(m)) throw new Error('Für diese Version ist ein neues Setup nötig.');
  const dst = B.updDir, tmp = dst + '.neu'; await fs.rm(tmp, { recursive: true, force: true });
  for (const f of m.app) {
    if (!SAFE.test(f.path)) throw new Error('Ungültiger Dateiname in der Update-Liste: ' + f.path);
    const b = await get(RAW + 'app/' + f.path); if (crypto.createHash('sha256').update(b).digest('hex') !== f.sha256) throw new Error('Prüfsumme stimmt nicht: ' + f.path);
    await fs.mkdir(path.dirname(path.join(tmp, f.path)), { recursive: true }); await fs.writeFile(path.join(tmp, f.path), b);
  }
  await fs.writeFile(path.join(tmp, 'version.json'), JSON.stringify({ version: m.version, boot: m.boot }));
  await fs.rm(dst, { recursive: true, force: true }); await fs.rename(tmp, dst);
  await fs.rm(path.join(app.getPath('userData'), 'web'), { recursive: true, force: true }).catch(() => {}); // Rest des alten Update-Verfahrens
  app.relaunch(); app.exit(0);
});

// Gelesen werden nur Fahrplan- und Einstellungsdateien, geschrieben nur über den Speichern-Dialog.
const READABLE = /\.(ttl|ttp|cfg|txt|vdf|hof|bus|cti)$/i;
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
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#f7c600', symbolColor: '#17171a', height: 46 }, webPreferences: { preload: path.join(B.dir, 'preload.js') } });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.loadFile(path.join(current.dir, 'index.html'));
}
if (!app.requestSingleInstanceLock()) app.quit();
else { app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { w.restore(); w.focus(); } }); app.whenReady().then(open); app.on('window-all-closed', () => app.quit()); }
