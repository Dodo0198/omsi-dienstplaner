// Erzeugt update/ für das GitHub-Repository: update/manifest.json und eine Kopie von web/.
// Aufruf: node tools/update.js "Kurzer Text, was neu ist"
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.join(__dirname, '..'), web = path.join(root, 'web'), out = path.join(root, 'update');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const shell = +/const SHELL = (\d+)/.exec(fs.readFileSync(path.join(root, 'main.js'), 'utf8'))[1];
const walk = d => fs.readdirSync(path.join(web, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.posix.join(d, e.name)) : [path.posix.join(d, e.name)]);
const files = walk('').filter(f => f !== 'auszug.json');
fs.rmSync(out, { recursive: true, force: true });
const list = files.map(f => { const b = fs.readFileSync(path.join(web, f)); fs.mkdirSync(path.dirname(path.join(out, 'web', f)), { recursive: true }); fs.writeFileSync(path.join(out, 'web', f), b); return { path: f, sha256: crypto.createHash('sha256').update(b).digest('hex') }; });
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ version: pkg.version, minShell: shell, notes: process.argv[2] ?? '', files: list }, null, 1));
console.log(`update/ für Version ${pkg.version} (Gerüst ${shell}) mit ${list.length} Dateien geschrieben.`);
