// Erzeugt update/ für das GitHub-Repository: update/manifest.json und eine Kopie des Programms (main.js, preload.js, web/).
// Aufruf: node tools/update.js "Kurzer Text, was neu ist"
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.join(__dirname, '..'), out = path.join(root, 'update');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const boot = +/const BOOT = (\d+)/.exec(fs.readFileSync(path.join(root, 'boot.js'), 'utf8'))[1];
const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.posix.join(d, e.name)) : [path.posix.join(d, e.name)]);
const files = ['main.js', 'preload.js', ...walk('web').filter(f => f !== 'web/auszug.json')];
fs.rmSync(out, { recursive: true, force: true });
const list = files.map(f => { const b = fs.readFileSync(path.join(root, f)); fs.mkdirSync(path.dirname(path.join(out, 'app', f)), { recursive: true }); fs.writeFileSync(path.join(out, 'app', f), b); return { path: f, sha256: crypto.createHash('sha256').update(b).digest('hex') }; });
// minShell 99: Setups vor 0.6.0 kennen nur das alte Verfahren und zeigen "neues Setup nötig"
// changelog.json sammelt die Änderungen aller Versionen; das Programm zeigt alle, die neuer sind als die installierte
const ver = pkg.release || pkg.version, notes = process.argv.slice(2), logf = path.join(root, 'changelog.json');
const log = (() => { try { return JSON.parse(fs.readFileSync(logf, 'utf8')); } catch { return []; } })().filter(x => x.version !== ver);
log.unshift({ version: ver, notes }); fs.writeFileSync(logf, JSON.stringify(log, null, 1));
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ version: ver, boot, minShell: 99, notes: notes.join('\n'), history: log.slice(0, 40), app: list }, null, 1));
console.log(`update/ für Version ${pkg.release || pkg.version} (Starter ${boot}) mit ${list.length} Dateien geschrieben.`);
