// Lesen und Berechnen der OMSI-2-Fahrplandaten. Keine DOM-Zugriffe.
const Core = {};
{
const num = s => { const v = parseFloat(String(s ?? '').trim().replace(',', '.')); return Number.isFinite(v) ? v : 0; };
const low = s => s.trim().toLowerCase();

Core.decode = buf => {
  const b = new Uint8Array(buf);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }
};

// Ruft on(schlüsselwort, next) auf; next() liefert die jeweils nächste Zeile.
function blocks(text, on) {
  const L = text.split(/\r\n|\n|\r/); let i = 0;
  const next = () => (L[i++] ?? '').trimEnd(); next.peek = () => L[i];
  while (i < L.length) {
    const m = /^\[([^\[\]]+)\]$/.exec(L[i++].trimEnd());
    if (m) on(m[1].toLowerCase(), next);
  }
}

Core.parseLine = (name, text) => {
  const l = { name, user: false, tours: [] };
  blocks(text, (k, n) => {
    if (k === 'userallowed') l.user = true;
    else if (k === 'newtour') l.tours.push({ nr: n().trim(), ai: n().trim(), mask: num(n()), trips: [] });
    else if (k === 'addtrip') { const t = { trip: n().trim(), prof: num(n()), dep: num(n()) }; l.tours.at(-1)?.trips.push(t); }
  });
  return l;
};
Core.parseTrip = (name, text) => {
  const t = { name, term: '', line: '', st: [], profs: [] };
  blocks(text, (k, n) => {
    const p = t.profs.at(-1);
    if (k === 'trip') { n(); t.term = n().trim(); t.line = n().trim(); }
    else if (k === 'station_typ2') t.st.push({ id: num(n()) });
    else if (k === 'station') { const id = num(n()); n(); t.st.push({ id, name: n().trim() }); for (let i = 0; i < 5; i++) n(); }
    else if (k === 'profile') t.profs.push({ name: n().trim(), min: num(n()), arr: [], dep: [], other: [] });
    else if (k === 'profile_man_arr_time') { const v = [num(n()), num(n())]; p?.arr.push(v); }
    else if (k === 'profile_man_dep_time') { const v = [num(n()), num(n())]; p?.dep.push(v); }
    else if (k === 'profile_otherstopping') { const v = [num(n()), num(n())]; p?.other.push(v); }
  });
  return t;
};
Core.parseStops = text => { const o = {}; blocks(text, (k, n) => { if (k === 'busstop') { const name = n().trim(); n(); const id = num(n()); o[id] ??= name; } }); return o; };
Core.parseLinks = text => { const o = {}; blocks(text, (k, n) => { if (k === 'stnlink') { const len = num(n()); o[num(n()) + '>' + num(n())] = len; } }); return o; };
Core.parseCal = text => { const c = { ranges: [], days: [] }; blocks(text, (k, n) => {
  if (k === 'holidays') c.ranges.push([num(n()), num(n()), n().trim()]);
  else if (k === 'holiday') c.days.push([num(n()), n().trim()]); }); return c; };
Core.parseChrono = text => {
  const c = { start: 0, end: 0, off: [] }; let on = false;
  for (const raw of text.split(/\r\n|\n|\r/)) { const s = raw.trim(); if (/^\[.+\]$/.test(s)) on = low(s) === '[deactivate_lines]'; else if (on && s) c.off.push(low(s)); }
  blocks(text, (k, n) => { if (k === 'startdate') c.start = num(n()); else if (k === 'enddate') c.end = num(n()); });
  return c;
};

// ailists.cfg: Gruppe -> { hof, files: Fahrzeugdateien, paints, plates: Lackierungen und Kennzeichen }
Core.parseAi = text => {
  const o = {}; let cur = null; const neu = () => ({ hof: '', files: [], paints: [], plates: [], cars: [] });
  blocks(text, (k, n) => {
    const rest = f => { while (n.peek() !== undefined && !n.peek().startsWith('[')) f(n()); };
    if (k === 'aigroup_depot') { cur = o[low(n())] = neu(); cur.hof = n().trim(); }
    else if (k === 'aigroup_2') { const g = o[low(n())] = neu(); cur = null; let first = true;
      rest(s => { const v = s.split('\t')[0].trim(); if (/\.(bus|ovh|sco|zug)$/i.test(v)) g.files.push(v); else if (first) g.hof = v; first = false; }); }
    else if (k === 'aigroup_depot_typgroup_2') { const file = n().trim(); cur?.files.push(file); rest(s => { const [nr, plate, paint] = s.split('\t'); if (cur && plate) { cur.plates.push(plate.trim()); cur.paints.push((paint ?? '').trim()); } if (cur && nr?.trim()) cur.cars.push({ nr: nr.trim(), plate: (plate ?? '').trim(), paint: (paint ?? '').trim(), file }); }); }
  });
  return o;
};
// Fahrzeuge einer KI-Gruppe für das Feld "Bus": Wagennummer und Lackierung aus der ailists.cfg
Core.cars = g => {
  if (!g) return [];
  const model = f => (f || '').split(/[\\/]/).slice(-2, -1)[0]?.replace(/_/g, ' ') ?? '';
  const L = g.cars?.length ? g.cars : g.plates.map((p, i) => ({ nr: '', plate: p, paint: g.paints[i] ?? '', file: g.files[0] }));
  return L.map(c => { const nr = c.nr || /\d{2,}/.exec(c.plate)?.[0] || c.plate, paint = c.paint && c.paint !== c.plate ? c.paint.replace(` (${nr})`, '').trim() : '';
    return [nr, [model(c.file), paint].filter(Boolean).join(', ')].filter(Boolean).join(' – '); }).filter((x, i, A) => x && A.indexOf(x) === i);
};
// Busgröße aus dem Gruppennamen, sonst aus den Fahrzeugdateien der Gruppe. '' = nicht erkennbar.
const kindOf = (s, file) => {
  const w = s.toLowerCase().split(/[\s_\-\/\\().,+&|]+/), has = r => w.some(x => r.test(x)), t = [];
  const bend = has(/^(elektro|e)?(gro(ss|ß)(raum)?)?gelenk/) || has(/^(18m|18c|ng\d*|sg\d{3}|gn\d*|a23|a43|u18\w*|urbino18|o\d{3}gn?\d*|capacityl?)$/) || has(file ? /^18$/ : /^g$/);
  const midi = has(/^(mini|midi|klein)(bus(se)?)?$/) || file && has(/^(10m|8m|u10\w*)$/), dd = has(/^(doppeldecker|dd|sd\d{3}|dn\d*|dl\d*|a39)$/);
  const solo = has(/^(elektro|e)?solo/) || has(/^(12m|12c|nl\d*|sl\d{3}|standardbus(se)?|u12\w*|a37|a21|a20|urbino12)$/) || file && has(/^(12|o530|o405n?|41[2-9]|2d|2door|lle)$/);
  if (bend) t.push('Gelenkbus'); if (dd) t.push('Doppeldecker'); if (midi && !bend) t.push('Midibus'); if (solo && !bend && !midi && !dd) t.push('Solobus');
  return t;
};
Core.busType = (ai, g) => {
  const t = kindOf(ai); if (t.length) return t.join(' / ');
  const f = g?.files ?? [], k = new Set(f.flatMap(x => { const p = x.split(/[\\/]/), n = p.pop().replace(/\.\w+$/, ''), r = kindOf(n, true); return r.length ? r : kindOf(p.at(-1) ?? '', true); }));
  return [...k].join(' / ');
};

// Gelenkbus (g), kurzer Bus (s), beides möglich (b) oder unbekannt ('')
Core.size = bus => /Gelenk/.test(bus) ? /Solo|Midi/.test(bus) ? 'b' : 'g' : bus ? 's' : '';
Core.fits = (a, b) => { const x = Core.size(a), y = Core.size(b); return x === y || !x || !y || x === 'b' || y === 'b'; };

// Verkehrsunternehmen aus dem Namen der KI-Fahrzeuggruppe: Fahrzeugangaben weglassen, "Taxi Brenk Gelenkbus" -> "Taxi Brenk".
const VEH = /^(x-?bus|x-?busse|x-?bus-?linien?|(elektro|e-?|diesel|hybrid|gro(ss|ß)(raum)?|doppel|niederflur)*(solo|gelenk)(bus|busse|wagen|zug|züge)?|express|nacht|regio|schul|ki|ai|bus|busse|omnibusse|linienbus|linienbusse|fahrzeuge?|standard|standardbus|midi|midibus(se)?|mini|minibus(se)?|kleinbus(se)?|doppeldecker|(elektro|e-?)bus(se)?|überland|niederflur|hochflur|low|entry|le|nf|dd|sl|sg|sb|gb|nl|ng|nn|nü|ül|kb|gn|gl|g|c2|e|ü|euro|eev|hybrid|elektro|man|mb|mercedes|mercedes-benz|benz|evobus|setra|solaris|urbino|citaro|capacity|lion|lions|lion's|lion´s|city|facelift|fl|vdl|citea|iveco|crossway|urbanway|volvo|neoplan|irisbus|o\d+\w*|a\d\d|linien?|umlauf|umläufe|kurse?|gruppe|depot|alle|und|\d+([.,]\d+)?m?)$/i;
// Straßenbahnen und Züge: der Gruppenname nennt dann meist nur Fahrzeug und Gegend
const RAIL = /^(tram|trams|straßenbahn(en)?|strassenbahn(en)?|stadtbahn(en)?|variobahn|combino|flexity|avenio|citadis|tramino|tango|gt\d+\w*|m8c|nf6d|t6|b80|tw\d*|triebwagen|s-?bahn|u-?bahn|zug|züge|zuege|lok|regionalbahn|regionalexpress|ice|ic|lint\d*|talent\d*|flirt\d*|desiro)$/i;
// Gattungen, die am Anfang zu einem Namen gehören können ("Stadtbus Zweiberg"), sonst aber keiner sind.
const WEAK = /^(stadt|regio|schnell|express|nacht|metro|schul|fahrschul|reise|überland|orts|bürger|regional)bus(se)?$/i;
Core.opName = ai => {
  const bare = ai.replace(/\([^)]*\)/g, ' '); if (bare !== ai) { const n = Core.opName(bare); if (n) return n; } // Standort in Klammern: "AVG Solowagen (Kranenburg)"
  const parts = ai.split(/[\s_()\[\]\/,;:+&|]+|-(?=\s|$)|(?<=\s)-/).filter(Boolean);
  const w = parts.filter(x => !VEH.test(x) && !RAIL.test(x) && /[a-zäöüß].*[a-zäöüß]/i.test(x));
  return w.some(x => !WEAK.test(x)) ? w.filter((x, i) => !i || !WEAK.test(x)).join(' ') : '';
};
// Allgemeine Wörter reichen allein nicht, um zwei Namen demselben Unternehmen zuzuordnen.
const GENERIC = /^(taxi|stadtwerke|verkehrsbetriebe?|verkehrsgesellschaft|reisen|reisedienst|omnibus|omnibusbetrieb|autobus|busbetrieb|touristik|tours|firma|fa\.?|die|der|stadtbus|db)$/i, SUB = /^(sub|subs|subunternehme[rn]?|fremd|fremdfirma|auftragnehmer)$/i;
const most = a => { const m = new Map(); for (const x of a) if (x) m.set(x, (m.get(x) ?? 0) + 1); const b = [...m].sort((p, q) => q[1] - p[1])[0]; return b && b[1] * 2 > a.length ? b[0] : ''; };
const plateOf = p => p.replace(/\s*\d.*$/, '').trim().toUpperCase();
// Liefert KI-Gruppe -> Verkehrsunternehmen. names: eigene Zuordnungen der Person je Gruppe.
// Bekannte Maps und ihr Verkehrsunternehmen (nach der Liste der IVU.ticket.box), falls die Map selbst keins nennt
const MAPOP = [['Aachen', 'ASEAG'], ['Aachen 2015', 'ASEAG'], ['Aachen Kleinschreibung', 'ASEAG'], ['Aachen Kleinschreibung 2015', 'ASEAG'], ['Ahlheim 3.1', 'AVG'], ['Ahlheim 4_neu', 'AVG'], ['Ahlheim_Laurenzbach', 'AVG'], ['Ahlheim_Laurenzbach_Updated', 'AVG'], ['BRT Berlin', 'BVG'], ['Bad Huegelsdorf 2020 Eurobus', 'Eurobus'], ['Bad Huegelsdorf 2020 VBBH', 'VBBH'], ['Bad_Kinzau_3', 'VKL'], ['Baumgarten', 'BGVB'], ['Berlin_Buch', 'BVG'], ['Bremen', 'BSAG'], ['Bremen SEV', 'BSAG'], ['Bremen ab 2016', 'BSAG'], ['Bremen ab 2018', 'BSAG'], ['Dobel', 'RVS'], ['DresdenV1', 'DVB'], ['Dusseldorf', 'Rheinbahn'], ['Felsheim', 'SWF'], ['Fikcyjny Szczecin', 'ZDiTM'], ['Freyfurt 2016', 'VGF'], ['Freyfurt Modded', 'VGF'], ['Friedrichstadt', 'VKF'], ['GPM InterEssonne', 'GPM'], ['GPM Transdev les Cars Moulon', 'GPM'], ['Grundorf', 'RGV'], ['HafenCity Linienpack 2018', 'HOCHBAHN'], ['Hagenau', 'SWH'], ['Hamburg (HHA 2015)', 'HOCHBAHN'], ['Hamburg (HHA 2022)', 'HOCHBAHN'], ['Hamburg (HHA)', 'HOCHBAHN'], ['Hamburg (VHH PVG 2015)', 'VHH'], ['Hamburg (VHH PVG)', 'VHH'], ['Innsbruck', 'IVB'], ['Koeln', 'KVB'], ['Krefrath', 'SWK'], ['Krummenaab', 'KVG'], ['Krummenaab 2019', 'KVG'], ['Lahnau V2', 'OLG'], ['Lemmental V3', 'RVL'], ['Lemmental V3 Updated', 'RVL'], ['Lucerne_Line_24_', 'VBL'], ['Mainz', 'MM'], ['Manningen', 'MVB'], ['Muenchen', 'MVG'], ['Neuendorf', 'NEU'], ['Neustedt', 'NVB'], ['Oberstedt V2', 'OVV'], ['Palma', 'EMT'], ['Probacher Land v1.2', 'PBV'], ['Projekt Szczecin', 'ZDiTM'], ['Projekt Szczecin XC6', 'ZDiTM'], ['Regiobus Mittelsachsen', 'RBM'], ['Region Grundorf V4.0', 'RGV'], ['Rheinhausen', 'RVB'], ['Ruhrau', 'RVAG'], ['Ruhrau_V2', 'RVAG'], ['Ruhrgebiet', 'BOGESTRA'], ['Spandau', 'BVG'], ['Spandau 1986', 'BVG'], ['Spandau 1988', 'BVG'], ['Spandau 1989-11', 'BVG'], ['Spandau 1989-12', 'BVG'], ['Spandau 1990', 'BVG'], ['Spandau 1991', 'BVG'], ['Spandau 1992', 'BVG'], ['Spandau 1994', 'BVG'], ['St-Servan', 'PDO'], ['Steinkirchen V2', 'VGS'], ['Städtedreieck V3', 'ROGIS'], ['Städtedreieck21', 'ROGIS'], ['Tettau', 'OVF'], ['Waldhofen', 'BWh'], ['Waldhofen 2013', 'BWh'], ['Wuppertal', 'WSW'], ['X10 Berlin', 'BVG']];
const flatName = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
Core.mapOperator = name => { const n = flatName(name); if (n.length < 4) return ''; const hit = MAPOP.filter(([k]) => { const f = flatName(k); return n === f || n.startsWith(f) || f.startsWith(n); }).sort((a, b) => b[0].length - a[0].length)[0]; return hit?.[1] ?? ''; };
Core.operators = (data, names) => {
  const raw = new Map(), words = n => n.toLowerCase().split(/[\s-]+/).filter(Boolean), squash = n => words(n).join('');
  // Nennt der Gruppenname kein Unternehmen, zählt die Lackierung: "ROGIS21 Trolli" -> "ROGIS"
  const paint = k => { const n = most((data.ai[k]?.paints ?? []).map(p => p.split(/[\s_]+/)[0].replace(/\d+$/, ''))); return n.length > 1 && !VEH.test(n) && !WEAK.test(n) ? n : ''; };
  const groups = new Set(Object.keys(data.ai)); for (const l of Object.values(data.lines)) for (const t of l.tours) groups.add(low(t.ai));
  const disp = new Map(); for (const l of Object.values(data.lines)) for (const t of l.tours) disp.set(low(t.ai), t.ai);
  // Ein Gruppenname, der nur die Gegend der Map nennt ("Ruhrgebiet Variobahn" auf der Map Ruhrgebiet), ist kein Unternehmen
  const region = n => { const f = flatName(n), m = flatName(data.name); return f.length > 2 && m.startsWith(f); };
  const name0 = k => { const n = Core.opName(disp.get(k) ?? k); return n && !region(n) ? n : paint(k); };
  for (const k of disp.keys()) { const n = name0(k); if (n && !raw.has(squash(n))) raw.set(squash(n), n); }
  // "TL Tours", "TL-Tours" und "TL Tours Nord" zu einem Unternehmen zusammenfassen
  const canon = new Map(), short = [...raw.values()].sort((a, b) => words(a).length - words(b).length || a.length - b.length), done = [];
  for (const n of short) {
    const w = words(n); let hit = null;
    for (const d of done) {
      const v = words(d.name); let k = 0; while (k < v.length && k < w.length && v[k] === w[k]) k++;
      if (w.slice(k).some(x => SUB.test(x)) || v.slice(k).some(x => SUB.test(x))) continue;
      if (k === v.length && (k > 1 || !GENERIC.test(v[0]))) { hit = d; break; }
      if (k > 1) { d.name = d.name.split(/\s+/).slice(0, k).join(' '); hit = d; break; }
    }
    if (!hit) done.push(hit = { name: n }); canon.set(squash(n), hit);
  }
  const known = k => names[k] || canon.get(squash(name0(k)))?.name || '';
  // Busgattungen ohne Firmenlackierung (Xbus): Unternehmen mit den meisten Bussen gleicher Kennzeichenreihe
  const plates = new Map();
  for (const k of groups) { const n = known(k); if (n) for (const p of data.ai[k]?.plates ?? []) { const m = plates.get(plateOf(p)) ?? new Map(); m.set(n, (m.get(n) ?? 0) + 1); plates.set(plateOf(p), m); } }
  const byPlate = k => { const p = most((data.ai[k]?.plates ?? []).map(plateOf)); return p && [...plates.get(p) ?? []].sort((a, b) => b[1] - a[1])[0]?.[0]; };
  const seen = new Map(), same = n => { n = n.trim(); const k = low(n); if (!seen.has(k)) seen.set(k, n); return seen.get(k); };
  const memo = new Map();
  return ai => { const k = low(ai); if (!memo.has(k)) { const h = data.ai[k]?.hof ?? ''; memo.set(k, same(known(k) || byPlate(k) || (h && !low(h).startsWith(low(data.name || '\u0000')) ? h : Core.mapOperator(data.folder || data.name) || Core.mapOperator(data.name) || 'Stammbetrieb'))); } return memo.get(k); };
};

// .hof (Busordner): Ziele und IBIS-Routen. Zeilenenden ohne Tabs, Leerzeichen und Anführungszeichen.
Core.parseHof = text => {
  const h = { name: '', terms: {}, alt: {}, routes: [], ivu: {} }, L = text.split(/\r\n|\n|\r/).map(s => s.replace(/[\t "]+$/, ''));
  const term = (code, id) => { const k = low(id ?? ''); if (k && /^\d+$/.test(code.trim())) h.terms[k] ??= code.trim(); };
  for (let i = 0; i < L.length; i++) {
    const k = low(L[i]);
    if (k === '[name]') h.name = (L[++i] ?? '').trim();
    else if (k === '[addterminus]' || k === '[addterminus_allexit]') { term(L[i + 1] ?? '', L[i + 2]); i += 2; }
    else if (k === '[addterminus_list]') for (i++; i < L.length && low(L[i]) !== '[end]'; i++) { const c = L[i].split('\t'); term(c[1] ?? '', c[2]); if (/^\d+$/.test(c[1] ?? '')) for (const x of c.slice(3)) if (low(x) && !/\.(tga|bmp|png|jpg|dds)$/i.test(x)) h.alt[low(x)] ??= c[1]; }
    // IVU.ticket.box: Umläufe stehen als "IVU_<Umlauf>_<Seite>" mit Einträgen HHMM_LLLL_SS_RRR in der Haltestellenliste
    else if (k === '[addbusstop_list]') for (i++; i < L.length && low(L[i]) !== '[end]'; i++) { const c = L[i].split('\t'), m = /^IVU_(\d{1,7})_(\d+)$/i.exec(c[0].trim()); if (m) for (const x of c.slice(1)) { const v = /^(\d\d)(\d\d)_(\d{1,4})_(\d{1,2})_(\d{1,3})$/.exec(x.trim()); if (v) (h.ivu[m[1]] ??= []).push({ t: +v[1] * 60 + +v[2], line: String(+v[3]), suf: +v[4], route: +v[5], page: +m[2] }); } }
    else if (k === '[infosystem_trip]') { h.routes.push({ code: (L[i + 1] ?? '').trim(), name: (L[i + 2] ?? '').trim(), term: (L[i + 3] ?? '').trim(), line: (L[i + 4] ?? '').trim(), stops: [] }); i += 4; }
    else if (k === '[infosystem_busstop_list]' && h.routes.length) { const n = Math.min(500, num(L[++i])); h.routes.at(-1).stops = L.slice(i + 1, i + 1 + n).map(x => x.trim()); i += n; }
  }
  return h;
};
// Haltestellen sind in der .hof oft abgekürzt: "Gis.-M.-W.-Weg" entspricht "Gisela-Müller-Wolff-Weg"
const bits = new Map(), bitsOf = s => { s = String(s ?? ''); let b = bits.get(s); if (!b) bits.set(s, b = place(s.replace(/^[A-Za-z]{1,4}_(?=\S)/, '').replace(/_\w+$/, '')).replaceAll('ß', 'ss').replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').split(/[\s.\-\/,()]+/).filter(Boolean)); return b; };
const alike = (a, b) => { const x = bitsOf(a), y = bitsOf(b); let i = 0, j = 0, n = 0; while (i < x.length && j < y.length) { if (x[i].startsWith(y[j]) || y[j].startsWith(x[i])) { n++; i++; j++; } else if (x.length - i > y.length - j) i++; else j++; } return n / Math.max(x.length, y.length, 1); };
// Liefert Fahrt -> { line, route, dest } für die Eingabe im IBIS; fehlende Angaben sind ''
Core.ibis = hof => {
  const memo = new Map(), by = new Map(); for (const r of hof.routes) { const k = low(r.line); by.has(k) ? by.get(k).push(r) : by.set(k, [r]); }
  const split = c => /^\d{3,}$/.test(c) ? { line: String(+c.slice(0, -2)), route: c.slice(-2) } : { line: '', route: c };
  return l => {
    const key = l.trip + '|' + l.from + '|' + l.to; if (memo.has(key)) return memo.get(key);
    const dest = hof.terms[low(l.term)] ?? hof.alt?.[low(l.term)] ?? ''; let out = { line: '', route: '', dest };
    if (!l.svc && l.st?.length) {
      const A = l.st.map(s => s.name ?? ''); let best = null, top = 0, part = 0; // part: Anteil gleicher Haltestellen
      const look = L => { for (const r of L) {
        const B = r.stops; if (!B.length) continue;
        let prev = Array(B.length + 1).fill(0); // längste gemeinsame Haltestellenfolge
        for (const a of A) { const row = [0]; B.forEach((b, j) => row.push(alike(a, b) > .6 ? prev[j] + 1 : Math.max(prev[j + 1], row[j]))); prev = row; }
        const sc = (low(r.line) === low(l.route) ? .15 : 0) + prev[B.length] / Math.max(A.length, B.length) + (dest && r.term === dest ? .5 : 0) + .1 * alike(A[0], B[0]) + .1 * alike(A.at(-1), B.at(-1));
        if (sc > top + 1e-9) { top = sc; best = r; part = prev[B.length] / Math.max(A.length, B.length); }
      } };
      const nr = /\d+/.exec(l.route)?.[0], ends = r => r.stops.length && Math.abs(r.stops.length - A.length) <= 3 + A.length * .15 && (alike(A[0], r.stops[0]) > .6) + (alike(A.at(-1), r.stops.at(-1)) > .6) + (dest !== '' && r.term === dest) >= 1;
      look(by.get(low(l.route)) ?? []);
      // Manche .hof beschriften Linien falsch oder anders (NE21 als 421): dann zählen Nummer oder Haltestellenfolge
      if (top < .9 && nr) look(hof.routes.filter(r => split(r.code).line === String(+nr)));
      if (top < .9) { const t0 = top, b0 = best; look(hof.routes.filter(ends)); if (part < .85) { top = t0; best = b0; } }
      if (best && top >= .9) out = { ...split(best.code), dest: /[1-9]/.test(best.term) ? best.term : dest };
    }
    memo.set(key, out); return out;
  };
};
// Welcher IVU-Umlauf der .hof gehört zu welchem Umlauf der Map? Vergleicht Abfahrt, Linie und Route aller Fahrten eines Umlaufs.
// Liefert Map tk -> Umlaufnummer (nur wenn eindeutig genug)
Core.ivuTours = (hof, legs, ibis) => {
  const U = hof?.ivu ?? {}, idx = new Map(), out = new Map(); if (!Object.keys(U).length) return out;
  for (const [nr, E] of Object.entries(U)) for (const e of E) if (e.suf !== 2) { const k = `${e.t}|${e.line}|${e.route}`; idx.has(k) ? idx.get(k).push(nr) : idx.set(k, [nr]); }
  const votes = new Map();
  for (const l of legs) { if (l.svc) continue; let x; try { x = ibis(l); } catch { continue; } if (!x.line || !x.route) continue;
    const dep = +String(l.key).split('|').at(-1), t = Number.isFinite(dep) ? dep : l.s; // Abfahrt laut .ttl, wie in der IVU
    const hit = idx.get(`${((Math.round(t) % 1440) + 1440) % 1440}|${+x.line}|${+x.route}`); if (!hit) continue;
    const v = votes.get(l.tk) ?? { n: 0, c: new Map(), tour: String(l.tour) }; for (const nr of hit) v.c.set(nr, (v.c.get(nr) ?? 0) + 1); v.n++; votes.set(l.tk, v); }
  // Gleich gute Kandidaten (z. B. identische Umläufe an Werktag und Wochenende): passende Fahrtenzahl, dann Nummer endet auf die Umlaufnummer der Map
  const fare = nr => U[nr].filter(e => e.suf !== 2).length, tail = (nr, t) => /^\d+$/.test(t) && nr.endsWith(t.padStart(2, '0'));
  for (const [tk, v] of votes) { const [nr, n] = [...v.c].sort((a, b) => b[1] - a[1] || (fare(b[0]) === v.n) - (fare(a[0]) === v.n) || tail(b[0], v.tour) - tail(a[0], v.tour) || a[0] - b[0])[0]; if (n >= Math.max(1, v.n * .5)) out.set(tk, nr); }
  return out;
};
// Wie gut passt eine .hof zu den Fahrten der Map? 0 bis 1
Core.hofFit = (hof, map) => {
  const lines = new Set(hof.routes.map(r => low(r.line))), T = new Set(), R = new Set();
  for (const l of map.layers) for (const t of Object.values(l.trips)) if (t.line) { T.add(low(t.term)); R.add(low(t.line)); }
  const part = (S, f) => S.size ? [...S].filter(f).length / S.size : 0;
  return .7 * part(T, x => hof.terms[x] !== undefined || hof.alt[x] !== undefined) + .3 * part(R, x => lines.has(x));
};
// Alle Routen einer IBIS-Linie aus der .hof, nach Routennummer sortiert
Core.lineRoutes = (hof, line) => hof.routes.filter(r => /^\d{3,}$/.test(r.code) && String(+r.code.slice(0, -2)) === line).sort((a, b) => +a.code - +b.code)
  .map(r => ({ route: r.code.slice(-2), dest: r.term, name: r.name.replace(/\s*>>\s*/g, ' – ').trim(), stops: r.stops.length }));
Core.ibisText = x => [x.line && `Linie ${x.line}`, x.route && `Route ${x.route}`, x.dest && `Ziel ${x.dest}`].filter(Boolean).join(', ');

const newLayer = dir => ({ dir, start: 0, end: 0, off: [], stops: {}, links: {}, trips: {}, lines: {}, ai: {} });
// files: [{path, text}] relativ zum Map-Ordner -> Map-Daten
Core.build = (name, files) => {
  const map = { name, cal: null, layers: [] }, ls = {};
  const layer = d => ls[d.toLowerCase()] ??= newLayer(d);
  layer('');
  for (const { path, text } of files) {
    const parts = path.split('/'), file = parts.at(-1), f = file.toLowerCase();
    const dir = /^chrono$/i.test(parts[0]) ? parts[1] : '';
    const stem = file.replace(/\.[^.]*$/, '');
    if (f === 'global.cfg') { let a = '', b = ''; blocks(text, (k, n) => { if (k === 'friendlyname') a = n().trim(); else if (k === 'name') b = n().trim(); }); map.name = a || b || name; }
    else if (f === 'holidays.txt') map.cal = Core.parseCal(text);
    else if (f === 'chrono.cfg') Object.assign(layer(dir), Core.parseChrono(text));
    else if (/^ailists.*\.cfg$/.test(f)) Object.assign(layer(dir).ai, Core.parseAi(text));
    else if (f === 'busstops.cfg') layer(dir).stops = Core.parseStops(text);
    else if (f === 'stnlinks.cfg') layer(dir).links = Core.parseLinks(text);
    else if (f.endsWith('.ttp')) layer(dir).trips[low(stem)] = Core.parseTrip(stem.trim(), text);
    else if (f.endsWith('.ttl')) layer(dir).lines[low(stem)] = Core.parseLine(stem.trim(), text);
  }
  const base = ls['']; delete ls[''];
  map.layers = [base, ...Object.values(ls).sort((a, b) => a.dir.toLowerCase() < b.dir.toLowerCase() ? -1 : 1)];
  return map;
};

// Stand der Map an einem Datum: aktive Chrono-Ordner überlagern die Grunddaten.
Core.at = (map, date) => {
  const d = { stops: {}, links: {}, trips: {}, lines: {}, ai: {}, name: map.name };
  map.layers.forEach((l, i) => {
    if (i && !(l.start <= date && (!l.end || date < l.end))) return;
    for (const o of l.off) delete d.lines[o];
    for (const k of ['stops', 'links', 'trips', 'lines', 'ai']) Object.assign(d[k], l[k]);
  });
  return d;
};

Core.day = (map, iso, kind) => {
  const date = +iso.replaceAll('-', ''), [y, m, t] = iso.split('-').map(Number);
  const wd = (new Date(y, m - 1, t).getDay() + 6) % 7, c = map.cal;
  const hol = c?.days.find(x => x[0] === date), ran = c?.ranges.find(r => r[0] <= date && date <= r[1]);
  const holiday = kind ? kind === 'h' : !!hol, school = kind ? kind === 'f' : !!ran;
  const known = !!c && [...c.days.map(x => x[0]), ...c.ranges.map(x => x[0])].some(v => Math.floor(v / 1e4) === y);
  return { date, wd, holiday, school, name: hol?.[1] || ran?.[2] || '', known, dayBit: holiday ? 128 : 1 << wd, schoolBit: school ? 512 : 256 };
};
Core.runs = (mask, day) => !!(mask & day.dayBit) && !!(mask & day.schoolBit);

// Minuten ab Fahrtbeginn je Halt; fehlende Zeiten nach Streckenlänge verteilt.
Core.times = (trip, pi, links) => {
  const n = trip.st.length, p = trip.profs[pi], dur = p?.min > 0 ? p.min : 10;
  const arr = Array(n).fill(null), dep = Array(n).fill(null), skip = Array(n).fill(false);
  for (const [i, v] of p?.arr ?? []) if (i >= 0 && i < n) arr[i] = v;
  for (const [i, v] of p?.dep ?? []) if (i >= 0 && i < n) dep[i] = v;
  for (const [i, v] of p?.other ?? []) if (i >= 0 && i < n && v === 2) skip[i] = true;
  if (!n) return { out: [], dur };
  if (arr[0] == null && dep[0] == null) dep[0] = 0;
  if (n > 1 && arr[n - 1] == null && dep[n - 1] == null) arr[n - 1] = dur;
  const along = [0]; for (let i = 1; i < n; i++) along[i] = along[i - 1] + Math.max(1, links[trip.st[i - 1].id + '>' + trip.st[i].id] ?? 500);
  const timed = i => arr[i] != null || dep[i] != null;
  const out = []; let last = 0;
  for (let i = 0; i < n; i++) {
    let a = arr[i] ?? dep[i], d = dep[i] ?? arr[i];
    if (!timed(i)) {
      let l = i, r = i; while (l >= 0 && !timed(l)) l--; while (r < n && !timed(r)) r++;
      const t0 = dep[l] ?? arr[l], t1 = arr[r] ?? dep[r];
      a = d = t0 + (t1 - t0) * (along[i] - along[l]) / (along[r] - along[l]);
    }
    a = Math.max(a, last); d = Math.max(a, d); last = d; out.push({ a, d, skip: skip[i] });
  }
  return { out, dur: n > 1 ? out[n - 1].a : dur };
};

const fl = x => Math.floor(x + 0.01);
// Alle Fahrten (auch an anderen Tagen), mit Kennzeichen runs.
// Dienstfahrten tragen keine Liniennummer: Ausrücken, Einrücken, Pause oder sonstige Betriebsfahrt
const YARD = /\b(bth|btf|bbh|betriebshof|betriebshöfe|busdepot|depot|wagenhalle|abstellung)\b/i;
const serviceOf = (tr, from, to) => {
  if (tr.line) return ''; const n = tr.name, same = place(from) === place(to);
  if (/pause|wende/i.test(n + ' ' + tr.term) && same || /^p[_ ]/i.test(n) && same) return 'Pause';
  if (/^ausr|ausr(ück|_)|ausfahrt/i.test(n) || YARD.test(from) && !YARD.test(to)) return 'Ausrücken';
  if (/^einr|einr(ück|_)|einfahrt/i.test(n) || YARD.test(to) && !YARD.test(from)) return 'Einrücken';
  return 'Betriebsfahrt';
};
Core.legs = (data, day, names = {}) => {
  const opOf = Core.operators(data, names);
  const res = [], cache = new Map(), lost = new Map(); let missing = 0;
  for (const l of Object.values(data.lines)) l.tours.forEach((t, ti) => {
    let prev = -1e9, add = 0, before = '', seq = 0; const runs = Core.runs(t.mask, day), op = opOf(t.ai), bus = Core.busType(t.ai, data.ai[low(t.ai)]);
    t.trips.forEach((x, i) => {
      const tr = data.trips[low(x.trip)]; if (!tr) { missing++; const k = x.trip + '\u0000' + l.name; lost.set(k, (lost.get(k) ?? 0) + 1); before = ''; seq++; return; }
      if (x.dep + add < prev - 720) add += 1440;
      const base = x.dep + add; prev = base;
      const ck = low(x.trip) + '|' + x.prof; let tm = cache.get(ck); if (!tm) cache.set(ck, tm = Core.times(tr, x.prof, data.links));
      const st = tr.st.map((s, j) => ({ name: s.name || data.stops[s.id] || 'Halt ' + s.id, a: fl(base + tm.out[j].a), d: fl(base + tm.out[j].d), skip: tm.out[j].skip }));
      // Fahrten mit nur einem Halt (Einrücken, Umsetzen) beginnen dort, wo die vorige Fahrt endete
      const one = st.length < 2, to = st.at(-1)?.name || tr.term || '?', from = one ? before || to : st[0].name, svc = serviceOf(tr, from, to);
      const s = one || st[0].d - base > 1 ? fl(base) : st[0].d, e = one ? fl(base + tm.dur) : st.at(-1).a;
      before = to; if (svc !== 'Pause') seq++;
      res.push({ key: [l.name, t.nr, ti, i, x.trip, x.dep].join('|'), line: l.name, user: l.user, op, bus, ai: t.ai, tour: t.nr, tk: l.name + '|' + ti, i, seq, svc, route: tr.line || svc || l.name, term: tr.term, trip: tr.name, s, e, from, to, st, runs });
    });
  });
  res.sort((a, b) => a.s - b.s || a.line.localeCompare(b.line, 'de', { numeric: true }));
  return { legs: res, missing, lost: [...lost].map(([k, n]) => { const [trip, line] = k.split('\u0000'); return { trip, line, n }; }).sort((a, b) => b.n - a.n || a.trip.localeCompare(b.trip)) };
};
// Gleicher Ort auch bei anderem Steig: "ZOB (P1)", "ZOB [2]", "ZOB Steig 3", "ZOB Bstg. A".
const place = s => low(s).replace(/\s*(?:\((?:(?:p|st\.?|steig|stg\.?|bstg\.?|bussteig|bucht|pos\.?)?\s*(?:\d{1,2}[a-z]?|[a-z])|ankunft|abfahrt|ausstieg|einstieg|an|ab|pause)\)|\[(?:\d{1,2}[a-z]?|[a-z])\]|,?\s(?:steig|stg\.?|bstg\.?|bussteig)\s*(?:\d{1,2}[a-z]?|[a-z]))$/, '');
Core.place = place;
Core.same = (a, b) => place(a) === place(b);

// Fahrzeiten für Leerfahrten: Haltestellennetz aus den Linienfahrten, mittlere Minuten je Abschnitt, beide Richtungen.
Core.net = (legs, max) => {
  const g = new Map(), own = legs.filter(l => l.user), seen = new Set();
  const edge = (a, b, m) => { if (!g.has(a)) g.set(a, new Map()); const e = g.get(a), v = e.get(b) ?? [0, 0]; v[0] += m; v[1]++; e.set(b, v); };
  for (const l of own.length ? own : legs) for (let i = 1; i < l.st.length; i++) {
    const a = place(l.st[i - 1].name), b = place(l.st[i].name), m = l.st[i].a - l.st[i - 1].d; if (a !== b) { edge(a, b, m); edge(b, a, m); }
  }
  for (const l of own.length ? own : legs) if (l.st.length < 2 && l.svc !== 'Pause' && place(l.from) !== place(l.to)) { edge(place(l.from), place(l.to), l.e - l.s); edge(place(l.to), place(l.from), l.e - l.s); }
  const memo = new Map();
  const near = src => { // alle Orte, die in höchstens max Minuten erreichbar sind
    if (memo.has(src)) return memo.get(src);
    const d = new Map([[src, 0]]), q = [src];
    while (q.length) { const a = q.shift(), da = d.get(a); for (const [b, [sum, n]] of g.get(a) ?? []) { const t = da + Math.max(.5, sum / n); if (t <= max && t < (d.get(b) ?? 1e9) - 1e-6) { d.set(b, t); q.push(b); } } }
    d.delete(src); const r = new Map([...d].map(([k, v]) => [k, Math.ceil(v - 1e-6)]).sort((a, b) => a[1] - b[1])); memo.set(src, r); return r;
  };
  return { near, min: (a, b) => near(place(a)).get(place(b)) };
};

Core.check = (legs, o) => {
  const r = { items: [], drive: 0, pause: 0, dead: 0, trips: 0, bad: 0 }; if (!legs.length) return r;
  let run = 0;
  const go = (m, w) => { if (run <= o.maxd && run + m > o.maxd) w.push(`Mehr als ${o.maxd} min Fahrzeit ohne Pause`); run += m; };
  legs.forEach((l, i) => {
    const p = legs[i - 1], g = { warn: [], own: [], dead: 0 };
    if (p) {
      g.min = l.s - p.e;
      if (g.min < 0) g.warn.push(`Überschneidung um ${-g.min} min`);
      const next = p.tk === l.tk && l.seq === p.seq + 1; // so im Fahrplan der Map vorgesehen
      const t = next || Core.same(p.to, l.from) ? 0 : g.min >= 0 ? o.net?.min(p.to, l.from) : undefined;
      if (t === undefined) g.warn.push(`Ortswechsel: ${p.to} → ${l.from}`);
      else if (t > g.min && t) g.warn.push(`Ortswechsel: ${p.to} → ${l.from}, die Leerfahrt dauert etwa ${t} min, Zeit ist nur für ${g.min} min`);
      else if (t) { g.dead = t; g.ds = p.e; g.df = p.to; r.dead += t; r.trips++; go(t, g.warn); }
      if (p.op !== l.op) g.warn.push(`Anderes Verkehrsunternehmen: ${p.op} → ${l.op}`);
      if (!Core.fits(p.bus, l.bus)) g.warn.push(`Buswechsel: ${p.bus} → ${l.bus}`);
      g.rest = g.min - g.dead;
      if (g.min >= 0 && g.rest < o.turn && !next) g.warn.push(`Nur ${g.rest} min Wendezeit`);
      g.pause = g.rest >= o.brk; if (g.pause) { r.pause += g.rest; run = 0; }
    }
    go(l.e - l.s, g.own); if (l.svc) { r.dead += l.e - l.s; r.trips++; } else r.drive += l.e - l.s;
    if (!l.runs) g.own.push('Fährt an diesem Tag nicht');
    if (!l.user) g.own.push('Linie ist nicht für Spieler freigegeben');
    r.bad += g.warn.length + g.own.length; r.items.push({ l, g });
  });
  const z = legs.at(-1), b = o.back && !Core.same(z.to, legs[0].from) ? o.net?.min(z.to, legs[0].from) : 0;
  if (b) { r.back = { min: b, s: z.e, from: z.to, to: legs[0].from, warn: [] }; r.dead += b; r.trips++; go(b, r.back.warn); r.bad += r.back.warn.length; }
  r.start = legs[0].s - o.pre; r.end = Math.max(...legs.map(l => l.e), z.e + (b || 0)) + o.post; r.len = r.end - r.start;
  return r;
};
// Stellt Dienste zusammen. Geht die Fahrten zeitlich durch und merkt sich je Fahrt die günstigsten Wege dorthin.
// o: beg, len, from, home, pause, stick sowie die Grenzwerte pre, post, turn, brk, maxd, wait
Core.suggest = (legs, o) => {
  const win = 90, max = o.len + 15, gapMax = Math.max(o.wait, o.brk + 20), keep = o.net ? 3 : 4;
  const L = legs.filter(l => l.s - o.pre >= o.beg && l.e + o.post <= o.beg + win + max && l.e > l.s && l.from !== '?').sort((a, b) => a.s - b.s || a.e - b.e);
  // Orte je Unternehmen und Busgröße getrennt, damit ein Dienst beides nie mischt
  const at = (op, p) => op + '\u0001' + p, O = L.map(l => l.op + '|' + Core.size(l.bus)), F = L.map(l => place(l.from)), T = L.map(l => place(l.to));
  const P = F.map((p, i) => at(O[i], p)), Q = T.map((p, i) => at(O[i], p)), by = new Map();
  const back = (i, home) => { const [op, p] = home.split('\u0001'); return op === O[i] ? o.net?.near(T[i]).get(p) : undefined; };
  P.forEach((p, i) => by.has(p) ? by.get(p).push(i) : by.set(p, [i]));

  const seqAt = new Map(L.map((l, i) => [l.tk + '|' + l.seq, i]));
  // Dienstfahrten kosten etwas, Ausrücken zu Beginn und Einrücken am Ende sind erwünscht
  const svc = l => l.svc ? 4 + (l.e - l.s) * .3 : 0;
  // Mögliche Anschlüsse je Fahrt: [Fahrt, Leerfahrt-Minuten, verbleibende Zeit]
  const succ = L.map((l, i) => {
    const out = [];
    const reach = (to, d) => {
      const next = by.get(to); if (!next) return false; let lo = 0, hi = next.length, n = 0, rested = false;
      while (lo < hi) { const m = (lo + hi) >> 1; if (L[next[m]].s < l.e + d + o.turn) lo = m + 1; else hi = m; }
      for (; lo < next.length; lo++) {
        const rest = L[next[lo]].s - l.e - d; if (rest > gapMax) break;
        // nach Leerfahrten genügen die nächste Abfahrt und die erste nach einer Pause
        if (d && n) { if (rested) break; if (rest < o.brk) continue; }
        n++; if (rest >= o.brk) rested = true; if (next[lo] > i) out.push([next[lo], d, rest]);
      }
      return true;
    };
    reach(Q[i], 0); let spots = 0;
    // die im Umlauf direkt folgende Fahrt passt immer, auch ohne Mindestwendezeit
    const n = seqAt.get(l.tk + '|' + (l.seq + 1)); if (n > i && L[n].s >= l.e && L[n].s - l.e <= gapMax && !out.some(x => x[0] === n)) out.push([n, 0, L[n].s - l.e]);
    if (o.net) for (const [to, d] of o.net.near(T[i])) if (reach(at(O[i], to), d) && ++spots === 8) break;
    return out;
  });

  // Ein Suchlauf; homes: erlaubte Startorte (null = beliebig, ohne Rückkehr zum Start)
  const search = (homes, lim) => {
    const lab = L.map(() => new Map()), fin = [], hid = homes && new Map(homes.map((h, n) => [h, n]));
    const put = (i, c, s0, home, brk, dead, run, prev) => {
      const has = !o.must || prev?.has || L[i].route === o.must; // gewünschte Linie schon enthalten?
      const k = home * 16 + (has ? 8 : 0) + brk * 2 + dead; let a = lab[i].get(k); if (!a) lab[i].set(k, a = []);
      if (a.length === keep && a[keep - 1].c <= c) return;
      const same = a.findIndex(y => y.s0 === s0);
      if (same >= 0) { if (a[same].c <= c) return; a.splice(same, 1); }
      let n = a.length; while (n && a[n - 1].c > c) n--; a.splice(n, 0, { i, c, s0, home, brk, dead, run, prev, has }); if (a.length > keep) a.pop();
    };
    L.forEach((l, i) => {
      const wait = l.s - o.pre - o.beg;
      if (wait <= win && (!o.from || F[i] === o.from) && (!hid || hid.has(P[i]))) put(i, wait * .1 + svc(l) - (l.svc === 'Ausrücken' ? 20 : 0), l.s, hid ? hid.get(P[i]) : 0, 0, l.svc ? 1 : 0, l.e - l.s, null);
      for (const a of lab[i].values()) for (const x of a) {
        const b = !homes || Q[i] === homes[x.home] ? 0 : back(i, homes[x.home]), len = l.e + (b ?? 0) + o.post - x.s0 + o.pre;
        if (!x.prev || !x.has) { /* eine einzelne Fahrt oder ohne die gewünschte Linie: kein Dienst */ } else if (b !== undefined && len <= max && x.run + b <= o.maxd) fin.push({ x, len, back: b, dead: x.dead || (b ? 1 : 0), c: x.c - (l.svc === 'Einrücken' ? 20 : 0) + (b ? 4 + b * .5 : 0) + Math.abs(o.len - len) + (o.pause && !x.brk ? 120 : 0) });
        for (const [j, d, gap] of succ[i]) {
          const t = L[j]; if (t.e + o.post - x.s0 + o.pre > max || x.run + d > o.maxd) continue;
          const isB = gap >= o.brk, run = (isB ? 0 : x.run + d) + t.e - t.s; if (run > o.maxd || isB && x.brk >= lim) continue;
          let c = x.c + svc(t) + (d ? 4 + d * .5 : 0) + (o.stick ? (t.tk !== l.tk ? 12 : 0) : t.tk === l.tk ? 5 : t.line === l.line ? 3 : 0);
          if (isB) c += (gap - o.brk) * 1.2 + (o.pause && !x.brk ? Math.abs((l.e - x.s0) / o.len - .5) * 40 : 40); else c += Math.max(0, gap - 10);
          put(j, c, x.s0, x.home, x.brk + (isB ? 1 : 0), x.dead || d || t.svc ? 1 : 0, run, x);
        }
      }
    });
    return fin.sort((a, b) => a.c - b.c);
  };

  const all = lim => {
  let fin = [];
  if (!o.home) fin = search(null, lim);
  else { // Startorte in Gruppen, die mit den meisten Abfahrten zuerst
    const n = new Map(); L.forEach((l, i) => { if (l.s - o.pre - o.beg <= win && (!o.from || F[i] === o.from)) n.set(P[i], (n.get(P[i]) ?? 0) + (l.route === o.must ? 1000 : 1)); });
    const H = [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    for (let i = 0; i < H.length && !fin.length; i += 8) fin = search(H.slice(i, i + 8), lim);
  }
  return fin;
  };
  // Höchstens eine Pause (ohne „Pause einplanen“ keine). Mehr nur, wenn der Dienst sonst deutlich zu kurz bliebe.
  let fin = [];
  for (let lim = o.pause ? 1 : 0; lim <= 3; lim++) {
    const f = all(lim); if (f.length && (!fin.length || f[0].len > fin[0].len + 45)) fin = f;
    if (fin.length && fin[0].len >= o.len - 45) break;
  }
  const pick = (list, most, out) => {
    for (const f of list) {
      if (out.length >= most || f.c > list[0].c + 90) break;
      const way = []; for (let x = f.x; x; x = x.prev) way.unshift(L[x.i]);
      const keys = new Set(way.map(l => l.key));
      if (out.some(r => r.legs.filter(l => keys.has(l.key)).length > .6 * Math.min(way.length, r.legs.length))) continue;
      out.push({ legs: way, len: f.len, back: !!f.back, pause: !!f.x.brk, breaks: f.x.brk });
    }
    return out;
  };
  if (!o.net) return pick(fin, 8, []);
  // Mit Leerfahrten: abwechselnd Dienste mit und ohne, sofern es beides gibt
  const best = fin[0]?.c + 90, A = pick(fin.filter(f => f.dead && f.c <= best), 4, []), B = pick(fin.filter(f => !f.dead), 4, []);
  return Array.from({ length: 4 }, (_, i) => [A[i], B[i]]).flat().filter(Boolean);
};
Core.clock = m => { const x = ((m % 1440) + 1440) % 1440; return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
Core.span = m => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');


}
if (typeof module !== 'undefined') module.exports = Core;
