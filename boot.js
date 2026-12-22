// Starter des Dienstplaners. Wird nur mit einem Setup ausgetauscht (praktisch nie).
// Er startet die neueste Programmversion: die mitinstallierte oder eine per Update geladene aus dem Benutzerordner.
const { app } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const BOOT = 1; // steigt nur, wenn ein Update wirklich ein neues Setup braucht (z. B. neue Electron-Version)
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const UPD = path.join(app.getPath('userData'), 'app');
const OWN = (() => { try { return require('./package.json').release || app.getVersion(); } catch { return app.getVersion(); } })();
global.dienstplaner = { boot: BOOT, updDir: UPD, newer, dir: __dirname, version: OWN };
try {
  const v = JSON.parse(fs.readFileSync(path.join(UPD, 'version.json'), 'utf8'));
  if (newer(v.version, OWN) && (v.boot ?? 1) <= BOOT && fs.existsSync(path.join(UPD, 'main.js'))) global.dienstplaner = { ...global.dienstplaner, dir: UPD, version: v.version };
} catch {}
try { require(path.join(global.dienstplaner.dir, 'main.js')); }
catch (e) { // geladenes Update kaputt: mitinstallierte Version nehmen
  if (global.dienstplaner.dir === __dirname) throw e;
  console.error('Update ließ sich nicht starten, nehme die installierte Version:', e);
  global.dienstplaner = { ...global.dienstplaner, dir: __dirname, version: OWN };
  require(path.join(__dirname, 'main.js'));
}
