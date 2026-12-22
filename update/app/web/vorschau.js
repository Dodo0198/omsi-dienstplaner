// Nur für die Vorschau im Browser: ersetzt die Windows-Dateifunktionen durch einen selbst ausgewählten Ordner.
// Im Programm stellt preload.js window.omsiHost bereit, dann tut diese Datei nichts.
if (!window.omsiHost) {
  let files = new Map(), dirs = new Map();
  const add = (p, f) => { const a = p.split('/'); files.set(p, f); for (let i = a.length - 1; i > 0; i--) { const d = a.slice(0, i).join('/'); if (!dirs.has(d)) dirs.set(d, new Map()); const s = dirs.get(d); if (s.has(a[i])) break; s.set(a[i], i === a.length - 1); } };
  const ci = p => { if (files.has(p) || dirs.has(p)) return p; const l = p.toLowerCase(); for (const k of files.keys()) if (k.toLowerCase() === l) return k; for (const k of dirs.keys()) if (k.toLowerCase() === l) return k; return p; };
  const pick = () => new Promise(ok => {
    const i = document.createElement('input'); i.type = 'file'; i.webkitdirectory = true; i.id = 'dir'; i.hidden = true; document.getElementById('dir')?.remove(); document.body.append(i);
    i.oncancel = () => ok(''); i.click();
    i.onchange = () => {
      files = new Map(); dirs = new Map();
      for (const f of i.files) { const p = f.webkitRelativePath; if (!/\.(ttl|ttp|cfg|txt|hof|bus|cti)$/i.test(p)) continue;
        const v = /(?:^|\/)vehicles\/([^/]+\/(?:[^/]+\.(?:hof|bus)|model\/[^/]+\.cfg|.+\.cti))$/i.exec(p); if (v) { add('Vorschau/Vehicles/' + v[1], f); continue; }
        const m = /(?:^|\/)maps\/(.+)$/i.exec(p); if (m) add('Vorschau/maps/' + m[1], f); else if (/(^|\/)ttdata\/|\.(cfg|txt)$/i.test(p)) add('Vorschau/maps/' + p, f); }
      ok('Vorschau');
    };
  });
  window.omsiHost = {
    preview: true,
    pickHof: () => new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.hof'; i.oncancel = () => ok(''); i.onchange = () => { const f = i.files[0]; if (!f) return ok(''); add('Vorschau/hof/' + f.name, f); ok('Vorschau/hof/' + f.name); }; i.click(); }), sample: async () => (await fetch('auszug.json')).json(), pickFolder: pick, steamPath: async () => '',
    fs: { exists: async p => files.has(ci(p)) || dirs.has(ci(p)), readdir: async p => [...dirs.get(ci(p)) ?? []].map(([name, isFile]) => ({ name, isFile, isDirectory: !isFile })), readFile: async p => { const f = files.get(ci(p)); if (!f) throw new Error('ENOENT'); return new Uint8Array(await f.arrayBuffer()); } },
    save: async x => { const d = await window.claude?.use?.('downloads'); if (!d) throw new Error('Speichern ist hier nicht möglich'); return d.save(x); },
  };
}
