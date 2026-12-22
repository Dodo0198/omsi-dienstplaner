{
const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const D = window.omsiHost, C = Core, WD = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const now = new Date(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(x => String(x).padStart(2, '0')).join('-');
const OPT = { pre: 5, post: 5, turn: 3, brk: 15, maxd: 270, wait: 90, dead: 0 };
const VER = 4; // ältere gespeicherte Maps werden neu eingelesen
let ivuOf = new Map(), ibis = () => ({}), map, demo = false, data, day, all = [], byKey = new Map(), missing = 0, lost = [], many = false, shown = 120, view = 'c', undo = [], roots = {}, sug = null, net = null;
let S = { date: today, kind: '', ua: true, stops: false, opt: { ...OPT }, duties: [], cur: 0 };
// Dienstbeginn: folgt der Systemzeit, bis man ihn selbst ändert
let begSet = '';
const clockNow = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const tick = () => { if (!begSet && !sug && document.activeElement !== $('aBeg')) $('aBeg').value = S.auto.beg = clockNow(); };
const AUTO = { beg: '06:00', len: 360, line: '', from: '', pause: true, home: true, stay: false, op: '', bus: '', must: '' };
// Fahrername gilt für alle Maps; neue Dienste bekommen eine zufällige sechsstellige Nummer
const me = () => { try { return localStorage.getItem('omsi-dienst-fahrer') ?? ''; } catch { return ''; } };
const newNr = () => { const used = new Set((S.duties ?? []).map(d => d.nr)); let n; do n = String(100000 + Math.floor(Math.random() * 900000)); while (used.has(n)); return n; };
const lastBus = () => { try { return localStorage.getItem('omsi-dienst-bus') ?? ''; } catch { return ''; } };
const blank = () => ({ nr: newNr(), drv: me(), bus: lastBus(), note: '', date: S.date, legs: [] });
const duty = () => S.duties[S.cur];

// ---- Speichern im Browser: Map in IndexedDB, Dienste je Map in localStorage
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('omsi-dienst', 1); r.onupgradeneeded = () => r.result.createObjectStore('m'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, f) => { try { const d = await idb(); return await new Promise(ok => { const r = f(d.transaction('m', mode).objectStore('m')); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); } catch { return null; } };
const putMap = m => tx('readwrite', o => o.put(m, 'map:' + m.folder));
const getMap = k => tx('readonly', o => o.get(k));
let stored = [];
const listStored = async () => { stored = ((await tx('readonly', o => o.getAllKeys())) ?? []).filter(k => String(k).startsWith('map:')).map(k => k.slice(4)); };
const sk = () => 'omsi-dienst:' + (demo ? '~beispiel' : map.name);
const save = () => { try { localStorage.setItem(sk(), JSON.stringify(S)); } catch {} };
const mark = () => { undo.push(JSON.stringify([S.duties, S.cur])); if (undo.length > 50) undo.shift(); };

function useMap(m, isDemo) {
  try { localStorage.setItem('omsi-dienst-karte', isDemo ? '' : m.folder || m.name); } catch {}
  map = m; demo = isDemo; undo = []; let old = null;
  try { old = JSON.parse(localStorage.getItem(sk())); } catch {}
  S = { date: today, kind: '', ua: true, stops: false, duties: [], cur: 0, ops: {}, ...old, opt: { ...OPT, ...old?.opt, ...(old?.opt && !old.optV ? { pre: old.opt.pre === 10 ? 5 : old.opt.pre, brk: old.opt.brk === 30 ? 15 : old.opt.brk } : {}) }, optV: 2, auto: { ...AUTO, ...old?.auto, beg: begSet || clockNow() } };
  if ('stick' in S.auto) { delete S.auto.stick; S.auto.line = ''; }
  if (!S.duties.length) S.duties = [blank()];
  if (!S.nrV) { for (const d of S.duties) if (/^\d{1,5}$/.test(String(d.nr).trim())) d.nr = newNr(); S.nrV = 1; } // alte Nummern wie 1, 2 einmalig ersetzen
  S.cur = Math.min(S.cur, S.duties.length - 1);
  ibis = m.hof ? C.ibis(m.hof) : () => ({ line: '', route: '', dest: '' }); load(); if (!isDemo && (!(m.v >= VER) || m.hof && m.hof.ivu === undefined)) $('msg').textContent = 'Diese Map wurde mit einer älteren Version eingelesen. Klick auf „Neu einlesen“, damit auch die IBIS-Codes erscheinen.';
  if (!old) {
    if (!all.some(l => l.user)) { S.ua = false; }
  }
  $('q').value = ''; $('from').value = ''; fill(); render();
}
function load() {
  day = C.day(map, S.date, S.kind); data = C.at(map, day.date); data.name = map.name;
  // Keine fahrbaren Linien: KI_..., Z_KI ..., AI_..., Züge und Ampelsteuerungen ausblenden
  for (const k in data.lines) if (/(^|[^a-zäöüß])(ki|ai)(?![a-zäöüß])|(^|[^a-zäöüß])ampel|(^|[^a-zäöüß])(züge|zuege|zug)([^a-zäöüß]|$)/i.test(data.lines[k].name)) delete data.lines[k];
  const r = C.legs(data, day, S.ops); all = r.legs; missing = r.missing; lost = r.lost ?? []; many = new Set(all.map(l => l.op)).size > 1; makeNet(); opForm(); overview(); byKey = new Map(all.map(l => [l.key, l])); ivuOf = C.ivuTours(map.hof, all, ibis);
  fillLines(); autoFrom();
}
function fillLines() {
  const names = routes(pool()); for (const id of ['line', 'aLine']) { const v = id === 'line' ? $(id).value : S.auto.line;
    $(id).innerHTML = '<option value="">Alle Linien</option>' + names.map(n => `<option>${esc(n)}</option>`).join(''); $(id).value = names.includes(v) ? v : ''; }
}
const opsIn = () => [...new Set(pool().map(l => l.op))].sort((a, b) => a.localeCompare(b, 'de'));
function autoFrom() {
  const A = S.auto, m = new Map(), os = opsIn(); if (!os.includes(A.op)) A.op = '';
  $('aOp').innerHTML = `<option value="">${os.length > 1 ? 'Alle, nie gemischt' : os[0] || 'Nicht erkannt'}</option>` + (os.length > 1 ? os.map(x => `<option>${esc(x)}</option>`).join('') : ''); $('aOp').value = os.length > 1 ? A.op : ''; if (![...$('aLine').options].some(o => o.value === A.line)) A.line = '';
  for (const l of pool()) if ((!A.line || l.route === A.line || l.svc) && (!l.svc || S.opt.dead) && (!A.op || l.op === A.op) && busOk(l, A.bus)) { const k = C.place(l.from); if (!m.has(k) || l.from.length < m.get(k).length) m.set(k, l.from); }
  if (!m.has(A.from)) A.from = '';
  $('aFrom').innerHTML = '<option value="">Beliebig</option>' + [...m].sort((a, b) => a[1].localeCompare(b[1], 'de')).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('');
  $('aMust').innerHTML = '<option value="">Egal</option>' + routes(pool()).map(n => `<option>${esc(n)}</option>`).join(''); $('aMust').value = A.must; if ($('aMust').value !== A.must) $('aMust').value = A.must = ''; $('aLine').value = A.line; $('aFrom').value = A.from; fresh();
}
let ovRows = [];
function overview() {
  const G = new Map(), low = s => s.trim().toLowerCase();
  for (const l of all) if (!l.svc) { const k = [l.route, l.op, l.ai].join('\u0001'); const g = G.get(k) ?? { line: l.route, op: l.op, bus: l.bus, ai: l.ai, t: new Set() }; g.t.add(l.tk); G.set(k, g); }
  ovRows = [...G.values()].sort((a, b) => a.line.localeCompare(b.line, 'de', { numeric: true }) || b.t.size - a.t.size);
  const A = Object.keys(data.ai).length;
  $('ovn').textContent = 'Gezählt sind alle Umläufe, unabhängig vom Verkehrstag. ' + (A ? `Die ailists.cfg nennt ${A} Fahrzeuggruppen.` : demo ? '' : 'Es wurde keine ailists.cfg gelesen. Öffne den ganzen Map-Ordner erneut, damit auch die Fahrzeuge erkannt werden.');
  $('ovl').innerHTML = '<div class="o hd"><span>Linie</span><span>Unternehmen</span><span>Bus</span><span>KI-Gruppe</span><span>Umläufe</span></div>' + ovRows.map(r => `<div class="o"><span><span class="ln">${esc(r.line)}</span></span><span>${esc(r.op)}</span><span>${esc(r.bus || 'Nicht erkennbar')}</span><span class="mut">${esc(r.ai || 'Ohne Gruppe')}</span><span>${r.t.size}<span class="mut"> Uml.</span></span></div>`).join('');
  ovText = () => [map.name, '', 'Linie\tUnternehmen\tBus\tKI-Gruppe\tUmläufe', ...ovRows.map(r => [r.line, r.op, r.bus || '?', r.ai, r.t.size].join('\t')), '', 'KI-Gruppe\tDepot\tFahrzeuge',
    ...[...new Set(ovRows.map(r => r.ai))].map(ai => { const g = data.ai[low(ai)]; return [ai, g?.hof ?? '', [...new Set(g?.files ?? [])].join(', ')].join('\t'); })].join('\n');
}
let ovText = () => '';
$('ovc').onclick = async () => { try { await navigator.clipboard.writeText(ovText()); $('ovn').textContent = 'Übersicht kopiert.'; } catch { $('ovn').textContent = 'Kopieren wurde vom Browser abgelehnt.'; } };
function opForm() {
  const O = new Map();
  for (const l of all) { const o = O.get(l.op) ?? { tours: new Set(), lines: new Set(), ai: new Map() }; o.tours.add(l.tk); if (!l.svc) o.lines.add(l.route);
    if (!o.ai.has(l.ai)) o.ai.set(l.ai, new Set()); o.ai.get(l.ai).add(l.tk); O.set(l.op, o); }
  let n = 0;
  $('opl').innerHTML = [...O].sort((a, b) => nat(a[0], b[0])).map(([op, o]) => { const ln = [...o.lines].sort(nat), G = [...o.ai].sort((a, b) => nat(a[0], b[0]));
    return `<div class="op"><label>Unternehmen<input id="op${n++}" data-ai="${esc(JSON.stringify(G.map(g => g[0])))}" value="${esc(op)}"></label><span class="mut">${o.tours.size} Umläufe, Linien ${esc(ln.slice(0, 12).join(', '))}${ln.length > 12 ? ' und weitere' : ''}</span>
      <details><summary>${G.length} ${G.length > 1 ? 'Fahrzeuggruppen' : 'Fahrzeuggruppe'}, einzeln zuordnen</summary>${G.map(([ai, t]) => `<label>${esc(ai || 'Ohne Gruppe')} (${t.size} Umläufe)<input id="op${n++}" data-ai="${esc(JSON.stringify([ai]))}" value="${esc(op)}"></label>`).join('')}</details></div>`; }).join('');
}
function makeNet() { net = S.opt.dead ? C.net(all, S.opt.dead) : null; }
const lim = () => ({ ...S.opt, net, back: duty().back });
function fresh() { sug = null; $('aGo').textContent = 'Dienst vorschlagen'; $('aMsg').textContent = ''; }
function fill() {
  const A = S.auto; $('aBeg').value = A.beg; $('aLen').value = A.len; $('aPause').checked = A.pause; $('aHome').checked = A.home; $('aBus').value = A.bus; $('aStay').checked = A.stay;
  $('date').value = S.date; $('kind').value = S.kind; $('ua').checked = S.ua; $('stops').checked = S.stops;
  for (const k in OPT) $(k).value = S.opt[k];
  if (!duty().drv && me()) duty().drv = me();
  for (const k of ['nr', 'drv', 'note']) $(k).value = duty()[k]; fillBus();
}
const legsOf = d => d.legs.map(k => byKey.get(k)).filter(Boolean).sort((a, b) => a.s - b.s);
const pool = () => all.filter(l => l.runs && l.svc !== 'Pause' && (!S.ua || l.user));
const nat = (a, b) => a.localeCompare(b, 'de', { numeric: true });
const routes = L => [...new Set(L.filter(l => !l.svc).map(l => l.route))].sort(nat);
// Linien ohne Gelenkbusse zählen als Solo, auch Midibusse
const busOk = (l, b) => !b || (b === 'g' ? /Gelenk/.test(l.bus) : /Solo|Midi/.test(l.bus));
const ivuNr = l => ivuOf.get(l.tk) ?? '';
const under = l => `Umlauf ${l.tour}${l.line === l.route ? '' : ` (${l.line})`}${ivuNr(l) ? `, IVU-Umlauf ${ivuNr(l)}` : ''}`;
const chip = l => `<span class="ln${l.svc ? ' sv' : ''}">${esc(l.route)}</span>`;

// ---- Anzeige
function render() { head(); list(); card(); save(); }
function head() {
  const d = duty(), L = legsOf(d), r = C.check(L, lim());
  $('src').textContent = demo ? 'Noch keine Map geladen. Wähle oben im gelben Feld deine Map aus. Findet der Dienstplaner OMSI 2 nicht selbst, gib den Ordner über das Zahnrad an. Deine OMSI-Dateien werden nur gelesen.' : `${map.note || `Map: ${map.name}.`} Am gewählten Tag fahren ${routes(pool()).length} Linien mit ${pool().filter(l => !l.svc).length} Fahrten. ${map.hof ? `IBIS-Codes aus „${map.hof.file}“.` : 'Keine passende .hof in den Busordnern gefunden, deshalb ohne IBIS-Codes.'}`;
  $('miss').hidden = demo || !missing; if (missing) { $('misss').textContent = `Bei ${missing} Fahrten fehlt die .ttp-Datei. Welche?`;
    $('missl').innerHTML = '<p>Diese Fahrten stehen in den Fahrplänen (.ttl), aber die passende .ttp-Datei wurde nicht gefunden. Sie fehlen im Dienstplaner. <button id="missc" style="min-height:26px;padding:1px 8px;font-size:13px">Liste kopieren</button></p><table><tr><th>Fahrt (.ttp)</th><th>Fahrplan (.ttl)</th><th>Anzahl</th></tr>' + lost.map(x => `<tr><td>${esc(x.trip)}.ttp</td><td>${esc(x.line)}</td><td>${x.n}</td></tr>`).join('') + '</table>';
    $('missc').onclick = async () => { try { await navigator.clipboard.writeText(lost.map(x => `${x.trip}.ttp\t${x.line}\t${x.n}`).join('\n')); $('missc').textContent = 'Kopiert'; } catch { $('missc').textContent = 'Kopieren nicht möglich'; } }; }
  const f = L.length ? [['Dienstbeginn', C.clock(r.start)], ['Dienstende', C.clock(r.end)], ['Dienstlänge', C.span(r.len)], ['Fahrzeit', C.span(r.drive)], ...(r.dead ? [['Dienstfahrten', C.span(r.dead)]] : []), ['Pausen', C.span(r.pause)], ['Hinweise', r.bad]] : [['Dienst ' + d.nr, 'Noch leer']];
  $('facts').innerHTML = f.map(([a, b]) => `<div><span class="big">${esc(b)}</span>${esc(a)}</div>`).join('');
  const x = m => ((m - r.start) / r.len * 100).toFixed(3) + '%', deadBar = (s, m) => `<i class="d" title="Leerfahrt, ca. ${m} min" style="left:${x(s)};width:${(m / r.len * 100).toFixed(3)}%"></i>`;
  $('band').innerHTML = r.items.map(({ l, g }, i) => `<button data-i="${i}" class="${g.warn.length || g.own.length ? 'bad' : ''}" style="left:${x(l.s)};width:${(Math.max(1, l.e - l.s) / r.len * 100).toFixed(3)}%" title="${esc(`${C.clock(l.s)} ${l.from} → ${C.clock(l.e)} ${l.to}`)}">${esc(l.route)}</button>` + (g.dead ? deadBar(g.ds, g.dead) : '') + (g.pause ? `<i style="left:${x(l.s - g.rest)};width:${(g.rest / r.len * 100).toFixed(3)}%"></i>` : '')).join('') + (r.back ? deadBar(r.back.s, r.back.min) : '');
  let ax = ''; if (L.length) { const st = r.len > 600 ? 120 : r.len > 240 ? 60 : 30; for (let t = Math.ceil(r.start / st) * st; t <= r.end; t += st) { const p = (t - r.start) / r.len; if (p > .03 && p < .97) ax += `<span style="left:${p * 100}%">${C.clock(t)}</span>`; } } $('ax').innerHTML = ax;
}
function usedBy(key) { const i = S.duties.findIndex((d, j) => j !== S.cur && d.date === S.date && d.legs.includes(key)); return i < 0 ? '' : S.duties[i].nr; }
const rowHtml = (l, extra = '') => { const inD = duty().legs.includes(l.key), u = usedBy(l.key);
  return `<div class="t"><span><b>${C.clock(l.s)}</b>–${C.clock(l.e)}</span><span>${chip(l)}${esc(l.from)} → ${esc(l.to)}<small>${esc(under(l))}${many ? ', ' + esc(l.op) : ''}${l.bus ? ', ' + esc(l.bus) : ''}${extra}${u ? `, schon in Dienst ${esc(u)}` : ''}</small></span><button data-add="${esc(l.key)}" ${inD ? 'disabled' : ''} aria-label="Fahrt ${C.clock(l.s)} hinzufügen">${inD ? 'Im Dienst' : 'Hinzufügen'}</button></div>`; };
function filtered() {
  const ln = $('line').value, q = $('q').value.trim().toLowerCase(), [h, m] = ($('from').value || '0:0').split(':').map(Number), min = h * 60 + m;
  return pool().filter(l => (!ln || l.route === ln) && l.s >= min && (!q || [l.term, l.tour, l.route, l.trip, l.op, l.bus, ...l.st.filter(s => !s.skip).map(s => s.name)].some(s => s.toLowerCase().includes(q))));
}
const dayText = () => WD[day.wd] + (day.holiday ? ', Feiertag' : '') + (day.school ? ', Ferien' : ', keine Ferien') + (day.name && !S.kind ? ` (${day.name})` : '');
function list() {
  for (const b of $('seg').children) b.setAttribute('aria-pressed', b.dataset.v === view);
  const n = day, w = dayText();
  $('day').textContent = w + (!S.kind && !n.known ? '. Für dieses Jahr stehen keine Ferien oder Feiertage in der Map; du kannst die Tagesart selbst wählen.' : '');
  let P = filtered(), h = '', cut = P.length;
  if (view === 'c') {
    const last = legsOf(duty()).at(-1);
    if (last) {
      P = P.filter(l => l.op === last.op && C.fits(l.bus, last.bus) && l.s <= last.e + S.opt.wait && (C.same(l.from, last.to) ? l.s >= last.e + S.opt.turn : l.s >= last.e + S.opt.turn + (net?.min(last.to, l.from) ?? 1e9)) && !duty().legs.includes(l.key));
      h = `<p class="mut">Abfahrten ab ${esc(last.to)} nach Ankunft um ${C.clock(last.e)}, bis ${S.opt.wait} min später.</p>`;
      if (!P.length) h += '<p class="empty">Hier gibt es in dieser Zeit keinen Anschluss. Verlängere die Suchzeit unter „Zeiten und Grenzwerte“ oder wähle unter „Alle Fahrten“.</p>';
    } else { h = '<p class="mut">Wähle die erste Fahrt. Danach stehen hier passende Anschlüsse.</p>'; }
    cut = P.length; h += P.slice(0, shown).map(l => rowHtml(l, last ? `, ${l.s - last.e} min nach Ankunft${l.tk === last.tk ? ', gleicher Umlauf' : ''}${C.same(l.from, last.to) ? '' : `, mit Leerfahrt von ca. ${net.min(last.to, l.from)} min`}` : '')).join('');
  } else if (view === 'a') h = P.slice(0, shown).map(l => rowHtml(l)).join('');
  else {
    const G = new Map(); for (const l of P) (G.get(l.tk) ?? G.set(l.tk, []).get(l.tk)).push(l);
    const T = [...G.values()].sort((a, b) => a[0].line.localeCompare(b[0].line, 'de', { numeric: true }) || a[0].tour.localeCompare(b[0].tour, 'de', { numeric: true })); cut = T.length; shown = Math.max(shown, 20);
    h = T.slice(0, shown).map(t => `<div class="tour"><span>${routes(t).slice(0, 4).map(x => `<span class="ln">${esc(x)}</span>`).join('')}<b>Umlauf ${esc(t[0].tour)}</b><br><span class="mut">${C.clock(t[0].s)}–${C.clock(t.at(-1).e)}, ${t.length} Fahrten</span></span><button data-tour="${esc(t[0].tk)}">Alle hinzufügen</button></div><details><summary>Fahrten zeigen</summary>${t.map(l => rowHtml(l)).join('')}</details>`).join('');
  }
  if (!h) h = '<p class="empty">Keine Fahrten gefunden. Prüfe Datum, Tagesart und Filter.</p>';
  if (cut > shown) h += `<p><button id="more">Weitere anzeigen (${cut - shown})</button></p>`;
  $('list').innerHTML = h;
}
// Was zwischen zwei Fahrten passiert, für Karte, Text und PDF: [Art, Text]
const deadText = (s, m, a, b) => `${C.clock(s)}–${C.clock(s + m)} Leerfahrt ${a} → ${b}, ca. ${m} min`;
const between = ({ l, g }) => [...g.warn.map(w => ['err', w]), ...(g.dead ? [['dead', deadText(g.ds, g.dead, g.df, l.from)]] : []), ...(g.min >= 0 ? [[g.pause ? 'brk' : 'turn', `${g.pause ? 'Pause' : 'Wendezeit'}: ${g.rest} min`]] : [])];
const after = r => r.back ? [...r.back.warn.map(w => ['err', w]), ['dead', deadText(r.back.s, r.back.min, r.back.from, r.back.to)]] : [];
const stopRows = l => l.st.filter(s => !s.skip).map((s, i, a) => [C.clock(i === a.length - 1 ? s.a : s.d), s.name]);
const ibisHtml = l => { const x = ibis(l); return C.ibisText(x) ? `<span class="ib" title="Eingabe im IBIS">${[['Linie', x.line], ['Route', x.route], ['Ziel', x.dest]].filter(y => y[1]).map(([a, b]) => `<span>${a} <b>${esc(b)}</b></span>`).join('')}</span>` : ''; };
const gapHtml = ([c, t]) => `<div class="gap ${c}">${esc(t)}</div>`;
function card() {
  const d = duty(), L = legsOf(d), r = C.check(L, lim()), lost = d.legs.length - L.length;
  $('duty').innerHTML = S.duties.map((x, i) => `<option value="${i}" ${i === S.cur ? 'selected' : ''}>Dienst ${esc(x.nr)}, ${x.date.split('-').reverse().join('.')}, ${x.legs.length} Fahrten</option>`).join('');
  $('undo').disabled = !undo.length; $('pdf').disabled = $('copy').disabled = !L.length;
  let h = lost ? `<p class="err">${lost} Fahrten gibt es an diesem Datum nicht im Fahrplan der Map.</p>` : '';
  if (!L.length) h += '<p class="empty">Füge links Fahrten oder einen ganzen Umlauf hinzu.</p>';
  h += r.items.map(({ l, g }, i) => (i ? between({ l, g }).map(gapHtml).join('') : '') +
    `<div class="t" id="leg${i}"><span><b>${C.clock(l.s)}</b>–${C.clock(l.e)}</span><span>${chip(l)}${esc(l.from)} → ${esc(l.to)}<small>${esc(under(l))}${l.bus ? ', ' + esc(l.bus) : ''}</small>${ibisHtml(l)}${g.own.map(w => `<small class="err">${esc(w)}</small>`).join('')}<details><summary>Haltestellen</summary><ul class="st">${stopRows(l).map(([t, n]) => `<li><span>${t}</span>${esc(n)}</li>`).join('')}</ul></details></span><button data-rm="${esc(l.key)}" aria-label="Fahrt ${C.clock(l.s)} entfernen">Entfernen</button></div>`).join('');
  h += after(r).map(gapHtml).join('') + (r.back ? '<p><button data-back>Rückfahrt zum Startort entfernen</button></p>' : '');
  $('legs').innerHTML = h;
}

// ---- Automatischer Vorschlag
$('aLen').innerHTML = Array.from({ length: 17 }, (_, i) => 120 + i * 30).map(m => `<option value="${m}">${C.span(m)} Stunden</option>`).join('');
function propose() {
  tick();
  const A = S.auto, [h, m] = A.beg.split(':').map(Number);
  if (!sug) {
    const own = duty().auto ? S.cur : -1, used = new Set(S.duties.flatMap((d, i) => i !== own && d.date === S.date ? d.legs : []));
    const P = pool().filter(l => (!A.line || l.route === A.line || l.svc) && (!l.svc || S.opt.dead) && (!A.op || l.op === A.op) && busOk(l, A.bus) && !used.has(l.key)), o = { ...S.opt, net, beg: h * 60 + m, len: +A.len, from: A.from, must: A.must, home: A.home, pause: A.pause, stick: A.stay };
    sug = { n: -1, list: C.suggest(P, o) };
    if (!sug.list.length) { const alt = A.home && C.suggest(P, { ...o, home: false }).length; sug = null;
      $('aMsg').textContent = A.must && C.suggest(P, { ...o, must: '' }).length ? `Ein Dienst mit Linie ${A.must} lässt sich mit diesen Angaben nicht bilden. Ändere Beginn, Dienstlänge, Unternehmen oder Bus, oder erlaube Leerfahrten.` : alt ? 'Kein passender Dienst endet wieder am Startort. Ohne „Am Startort enden“ oder mit Leerfahrten gibt es Vorschläge.' : 'Mit diesen Angaben gibt es keinen Dienst. Ändere Beginn, Linie oder Startort, oder prüfe Datum und Tagesart.'; return; }
  }
  sug.n = (sug.n + 1) % sug.list.length; const r = sug.list[sug.n]; const lines = routes(r.legs); mark();
  if (duty().legs.length && !duty().auto) { const b = blank(); b.drv = b.drv || duty().drv; S.duties.push(b); S.cur = S.duties.length - 1; }
  Object.assign(duty(), { auto: true, date: S.date, legs: r.legs.map(l => l.key), back: r.back });
  fill(); render(); const dn = C.check(r.legs, lim()).trips;
  $('aGo').textContent = sug.list.length > 1 ? 'Anderer Vorschlag' : 'Dienst vorschlagen';
  $('aMsg').textContent = `Vorschlag ${sug.n + 1} von ${sug.list.length}: ${C.span(r.len)} Stunden, ${r.legs.filter(l => !l.svc).length} Fahrten auf ${lines.length === 1 ? 'Linie' : 'den Linien'} ${lines.join(', ')}${dn ? `, dazu ${dn} ${dn > 1 ? 'Dienstfahrten' : 'Dienstfahrt'}` : ''}. ${many ? `Unternehmen: ${r.legs[0].op}. ` : ''}Gerechnet für ${dayText()}.` + (r.len < A.len - 30 ? ' Kürzer als gewünscht, denn mehr passt mit diesen Angaben nicht zusammen.' : '') + (A.pause && !r.pause ? ' Eine Pause ließ sich nicht unterbringen.' : '') + (r.breaks > (A.pause ? 1 : 0) ? ` Enthält ${r.breaks} ${r.breaks > 1 ? 'Pausen' : 'Pause'}, weil der Dienst sonst deutlich kürzer wäre.` : '');
}
$('aGo').onclick = propose; setInterval(tick, 10000);
for (const [id, k] of [['aBeg', 'beg'], ['aLen', 'len'], ['aLine', 'line'], ['aMust', 'must'], ['aOp', 'op'], ['aBus', 'bus'], ['aFrom', 'from'], ['aPause', 'pause'], ['aHome', 'home'], ['aStay', 'stay']]) $(id).onchange = () => {
  const e = $(id); if (k === 'beg') begSet = e.value; S.auto[k] = e.type === 'checkbox' ? e.checked : k === 'len' ? +e.value : e.value || (k === 'beg' ? clockNow() : ''); if (k === 'line' && e.value) S.auto.must = ''; if (k === 'must' && e.value) S.auto.line = ''; if (/^(line|must|op|bus)$/.test(k)) autoFrom(); else fresh(); save(); };

// ---- Bedienung
const addKeys = ks => { const d = duty(), n = ks.filter(k => !d.legs.includes(k)); if (!n.length) return; mark(); d.auto = false; sug = null; $('aGo').textContent = 'Dienst vorschlagen'; $('aMsg').textContent = ''; d.legs.push(...n); d.date = S.date; shown = 120; render(); };
$('list').onclick = e => { const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'more') { shown += 120; list(); } else if (b.dataset.add) addKeys([b.dataset.add]); else if (b.dataset.tour) addKeys(filtered().filter(l => l.tk === b.dataset.tour).map(l => l.key)); };
$('legs').onclick = e => { if (e.target.closest('[data-back]')) { mark(); fresh(); duty().back = false; render(); return; } const k = e.target.closest('button')?.dataset.rm; if (k) { mark(); fresh(); duty().auto = false; duty().legs = duty().legs.filter(x => x !== k); render(); } };
$('band').onclick = e => { const i = e.target.closest('button')?.dataset.i; if (i) $('leg' + i).scrollIntoView({ block: 'center' }); };
// Fahrername: beim ersten Start fragen, in den Einstellungen änderbar
const setMe = n => { n = n.trim(); try { localStorage.setItem('omsi-dienst-fahrer', n); } catch {} $('meset').value = n; if (n) { for (const d of S.duties) if (!d.drv) d.drv = n; save(); fill(); } };
$('meset').value = me(); $('meset').onchange = () => setMe($('meset').value);
$('meok').onclick = () => { setMe($('mename').value); $('medlg').close(); };
$('meskip').onclick = () => { try { localStorage.setItem('omsi-dienst-fahrer', ''); } catch {} $('medlg').close(); };
$('medlg').oncancel = () => $('meskip').click();
$('mename').onkeydown = e => { if (e.key === 'Enter') $('meok').click(); };
if ((() => { try { return localStorage.getItem('omsi-dienst-fahrer') === null; } catch { return false; } })()) setTimeout(() => { if (!$('updd').open) $('medlg').showModal(); }, 600);
// Reiter links: Vorschlagen, Fahrten, Übersicht, Regeln
const tab = id => { for (const b of document.querySelectorAll('#tabs button')) { const on = b.dataset.tab === id; b.setAttribute('aria-selected', on); $(b.dataset.tab).hidden = !on; } try { localStorage.setItem('omsi-dienst-tab', id); } catch {} };
$('tabs').onclick = e => { const id = e.target.closest('button')?.dataset.tab; if (id) tab(id); };
tab((t => ['tV', 'tF', 'tR'].includes(t) ? t : 'tV')((() => { try { return localStorage.getItem('omsi-dienst-tab'); } catch {} })()));
if (D.frame) document.documentElement.classList.add('frame');
$('seg').onclick = e => { const v = e.target.dataset.v; if (v) { view = v; shown = 120; list(); $('list').scrollTop = 0; } };
for (const id of ['line', 'from', 'q']) $(id).addEventListener('input', () => { shown = 120; list(); });
$('date').onchange = () => { if (!$('date').value) return; S.date = duty().date = $('date').value; load(); render(); };
$('kind').onchange = () => { S.kind = $('kind').value; load(); render(); };
$('ua').onchange = () => { S.ua = $('ua').checked; fillLines(); autoFrom(); list(); save(); };
$('stops').onchange = () => { S.stops = $('stops').checked; save(); };
for (const k of ['nr', 'drv', 'bus', 'note']) $(k).oninput = () => { duty()[k] = $(k).value; if (k === 'bus') try { localStorage.setItem('omsi-dienst-bus', $(k).value); } catch {} if (k === 'nr') card(); save(); };
for (const k in OPT) $(k).onchange = () => { const v = parseInt($(k).value, 10); S.opt[k] = v >= 0 ? v : OPT[k]; $(k).value = S.opt[k]; if (k === 'dead') { makeNet(); autoFrom(); } fresh(); render(); };
$('new').onclick = () => { mark(); const b = blank(); b.drv = b.drv || duty().drv; S.duties.push(b); S.cur = S.duties.length - 1; fresh(); fill(); render(); };
$('del').onclick = () => { mark(); S.duties.splice(S.cur, 1); if (!S.duties.length) S.duties = [blank()]; S.cur = Math.max(0, S.cur - 1); go(); };
$('duty').onchange = () => { S.cur = +$('duty').value; go(); };
$('undo').onclick = () => { const u = undo.pop(); if (!u) return; [S.duties, S.cur] = JSON.parse(u); go(); };
function go() { S.date = duty().date; fill(); load(); render(); }

$('opl').onchange = e => { if (!e.target.dataset.ai) return; const v = e.target.value.trim(); for (const a of JSON.parse(e.target.dataset.ai)) { const k = a.trim().toLowerCase(); if (v) S.ops[k] = v; else delete S.ops[k]; } load(); render(); };

// ---- Maps finden und einlesen. roots: Map-Name -> Funktion, die ihre Dateien [{ path, buf }] liefert
$('open').onclick = async () => {
  const p = await D.pickFolder(savedPath()); if (!p) return; const c = cleanPath(p);
  if (await ok2(c + '/maps')) return listFrom(c);
  $('msg').textContent = 'In diesem Ordner liegt kein Unterordner „maps“. Wähle den Ordner „OMSI 2“.';
};
const WANT = /^(.*?\/)??((?:chrono\/[^/]+\/)?ttdata\/[^/]+\.(?:ttl|ttp)|(?:chrono\/[^/]+\/)?ttdata\/(?:busstops|stnlinks)\.cfg|chrono\/[^/]+\/(?:chrono|ailists[^/]*)\.cfg)$/i, BASE = /^(.*\/)?(global\.cfg|holidays\.txt|ailists\.cfg)$/i;
function mapList() {
  const a = Object.keys(roots).sort(nat), b = stored.filter(x => !roots[x]).sort(nat), cur = demo ? '' : map.folder || map.name;
  const opt = x => `<option value="${esc(x)}">${esc(x)}</option>`;
  if (cur && !a.includes(cur) && !b.includes(cur)) b.unshift(cur);
  $('map').innerHTML = (cur ? '' : '<option value="" disabled>Map wählen</option>') + (a.length ? `<optgroup label="In deinem OMSI-Ordner">${a.map(opt).join('')}</optgroup>` : '') + (b.length ? `<optgroup label="Bereits eingelesen">${b.map(opt).join('')}</optgroup>` : '');
  $('map').value = cur; $('again').hidden = !cur || !roots[cur];
}
async function pickMap(n, again) {
  if (!n) { mapList(); return; }
  const m = !again && stored.includes(n) ? await getMap('map:' + n) : null;
  if (m?.v >= VER) { $('msg').textContent = ''; useMap(m, false); mapList(); } else if (roots[n]) read(n);
  else { if (m) useMap(m, false); mapList(); }
}
$('map').onchange = () => pickMap($('map').value);
$('again').onclick = () => pickMap($('map').value, true);
let reading = 0;
async function read(n) {
  const id = ++reading; $('msg').textContent = `Lese ${n}.`;
  try {
    const src = await roots[n](), out = []; let bad = 0;
    for (let i = 0; i < src.length; i += 40) {
      if (id !== reading) return; $('msg').textContent = `Lese ${n}: ${i} von ${src.length} Dateien`;
      await Promise.all(src.slice(i, i + 40).map(async x => { try { out.push({ path: x.path, text: C.decode(await x.buf()) }); } catch { bad++; } }));
    }
    if (id !== reading) return;
    const m = C.build(n, out); m.folder = n; m.v = VER; $('msg').textContent = `Suche IBIS-Codes für ${n}.`; m.hof = map.folder === n && map.hof?.own ? await ownHof(map.hof) : null; m.hof ??= await findHof(m); if (id !== reading) return; $('msg').textContent = bad ? `${bad} Dateien konnten nicht gelesen werden.` : '';
    if (!m.layers.some(l => Object.keys(l.lines).length)) { $('msg').textContent = `${n} enthält keine Fahrpläne.`; mapList(); return; }
    useMap(m, false); await putMap(m); await listStored(); mapList();
  } catch (e) { $('msg').textContent = 'Der Fahrplan ließ sich nicht auswerten: ' + e.message; mapList(); }
}

// ---- OMSI 2 auf dem PC finden. Es wird nur gelesen.
const savedPath = () => { try { return localStorage.getItem('omsi-pfad') || ''; } catch { return ''; } };
const savePath = p => { try { p ? localStorage.setItem('omsi-pfad', p) : localStorage.removeItem('omsi-pfad'); } catch {} setTimeout(() => busScan(), 0); };
const cleanPath = p => p.trim().replace(/^["']+|["']+$/g, '').replaceAll('\\', '/').replace(/\/+$/, '').replace(/\/maps$/i, '');
const winPath = p => /^[a-z]:/i.test(p) ? p.replaceAll('/', '\\') : p;
async function listFrom(hit) {
  savePath(hit); if (document.activeElement !== $('path')) $('path').value = winPath(hit);
  const maps = (await D.fs.readdir(hit + '/maps')).filter(x => x.isDirectory), has = await Promise.all(maps.map(x => ok2(`${hit}/maps/${x.name}/TTData`)));
  roots = Object.fromEntries(maps.filter((x, i) => has[i]).map(x => [x.name, () => deskFiles(`${hit}/maps/${x.name}`)]));
  mapList(); $('msg').textContent = `${D.preview ? 'Ordner geöffnet.' : `OMSI 2 gefunden: ${winPath(hit)}.`} ${Object.keys(roots).length} Maps stehen zur Auswahl.`;
}
// Bus: Auswahl der Repaints aus dem Ordner Vehicles (KI-Busse und Anhänger ausgeblendet)
var BUSES = [];
const NOBUS = /(^|[^a-z])(ki|ai)([^a-z]|$)|parked|_trail|trail[^a-z]|anh(a|ä)nger|nachläufer/i;
async function busScan() {
  const V = savedPath() + '/Vehicles'; if (!savedPath() || !await ok2(V)) return fillBus();
  const out = [], dirs = (await D.fs.readdir(V).catch(() => [])).filter(x => x.isDirectory && !NOBUS.test(x.name)).map(x => x.name);
  const text = async f => C.decode(await D.fs.readFile(f)).split(/\r\n|\n|\r/);
  const key = (t, k) => { const i = t.findIndex(x => x.trim().toLowerCase() === k); return i >= 0 ? (t[i + 1] ?? '').trim() : ''; };
  for (let i = 0; i < dirs.length; i += 20) await Promise.all(dirs.slice(i, i + 20).map(async d => {
    const all = await D.fs.readdir(`${V}/${d}`).catch(() => []);
    const hofs = all.filter(x => x.isFile && /\.hof$/i.test(x.name)).map(x => hofKey(x.name));
    const buses = all.filter(x => x.isFile && /\.bus$/i.test(x.name) && !NOBUS.test(x.name)); if (!buses.length) return;
    // Repaints: .clb-Dateien im Ordner Texture (auch eine Ebene tiefer), der Name steht hinter [name]
    const clbs = [], T = `${V}/${d}/Texture`, tl = await D.fs.readdir(T).catch(() => []);
    for (const x of tl) if (x.isFile && /\.clb$/i.test(x.name)) clbs.push(`${T}/${x.name}`);
    await Promise.all(tl.filter(x => x.isDirectory).map(async x => { for (const y of await D.fs.readdir(`${T}/${x.name}`).catch(() => [])) if (y.isFile && /\.clb$/i.test(y.name)) clbs.push(`${T}/${x.name}/${y.name}`); }));
    const paints = new Set(); for (const f of clbs) { try { paints.add(key(await text(f), '[name]') || f.split('/').at(-1).replace(/\.clb$/i, '')); } catch {} }
    let model = ''; try { const t = await text(`${V}/${d}/${buses[0].name}`), k = t.findIndex(x => x.trim().toLowerCase() === '[friendlyname]'); model = k >= 0 ? (t[k + 2] ?? '').trim() : ''; } catch {}
    const group = d.replace(/_/g, ' ');
    if (paints.size) for (const r of paints) out.push({ hofs, group, label: r, value: `${r} (${group})` });
    else for (const b of buses) out.push({ hofs, group, label: b.name.replace(/\.bus$/i, ''), value: `${b.name.replace(/\.bus$/i, '')} (${group})` });
  }));
  BUSES = out.sort((a, b) => a.group.localeCompare(b.group, 'de') || a.label.localeCompare(b.label, 'de', { numeric: true }));
  fillBus();
}
// Nur Busse, in deren Ordner die .hof der gewählten Map liegt (dieselbe Datei wie für die IBIS-Codes oder eine, die die KI-Gruppen der Map nennen)
const hofKey = s => String(s ?? '').toLowerCase().replace(/\.hof$/, '').replace(/[^a-z0-9äöüß]/g, '');
function fitBuses() {
  if (demo || !map) return BUSES;
  const want = new Set([map.hof?.file, ...(map.layers ?? []).flatMap(l => Object.values(l.ai ?? {}).map(g => g.hof))].map(hofKey).filter(Boolean));
  return want.size ? BUSES.filter(b => b.hofs.some(h => want.has(h))) : [];
}
function fillBus() {
  const v = duty().bus ?? '', G = new Map(), fit = fitBuses(); for (const b of fit) (G.get(b.group) ?? G.set(b.group, []).get(b.group)).push(b);
  const val = b => b.value, has = fit.some(b => val(b) === v);
  $('bus').innerHTML = `<option value="">${fit.length ? 'Bus wählen' : BUSES.length ? 'Kein Bus mit passender .hof' : 'Keine Busse gefunden'}</option>` + (v && !has ? `<option>${esc(v)}</option>` : '') + [...G].map(([g, L]) => `<optgroup label="${esc(g)}">${L.map(b => `<option value="${esc(val(b))}">${esc(b.label)}</option>`).join('')}</optgroup>`).join('');
  $('bus').value = v;
updates();
// Updates (nur im Programm): neue Version aus dem GitHub-Repository melden und auf Klick installieren
async function updates() {
  if (!D.updateCheck) return;
  $('updset').hidden = false;
  try { $('ver').textContent = $('verh').textContent = 'Version ' + await D.version(); } catch {}
  const mode = () => { try { return localStorage.getItem('omsi-dienst-update') || 'ask'; } catch { return 'ask'; } };
  const setMode = m => { try { localStorage.setItem('omsi-dienst-update', m); } catch {} for (const r of document.querySelectorAll('[name=updm]')) r.checked = r.value === m; };
  setMode(mode());
  for (const r of document.querySelectorAll('[name=updm]')) r.onchange = () => setMode(r.value);
  const clean = e => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const install = async u => { $('updh').textContent = 'Update wird installiert'; $('updt').textContent = `Version ${u.latest} wird geladen. Der Dienstplaner startet danach neu.`; $('updgo').disabled = true; $('updlater').hidden = true; $('updal').hidden = true; if (!$('updd').open) $('updd').showModal();
    try { await D.updateInstall(); } catch (e) { $('updh').textContent = 'Update fehlgeschlagen'; $('updt').textContent = clean(e) + ' Die bisherige Version bleibt.'; $('updgo').disabled = false; $('updlater').hidden = false; } };
  const show = u => {
    $('updh').textContent = `Version ${u.latest} ist da`; const pts = String(u.notes ?? '').split(/\n|;\s*/).map(x => x.trim().replace(/^[-•]\s*/, '').replace(/\.$/, '')).filter(Boolean); $('updn').innerHTML = pts.length ? 'Neu:<ul style="margin:4px 0 0;padding-left:20px;font-size:15px">' + pts.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : '';
    $('updt').textContent = u.setup ? `Du hast ${u.current}. Diese Version braucht ein neues Setup: Lade den aktuellen Stand von GitHub, baue ihn mit „npm run setup“ und installiere ihn.` : `Du hast ${u.current}. Das Update dauert nur ein paar Sekunden.`;
    $('updgo').hidden = u.setup; $('updweb').hidden = !u.setup; $('updal').hidden = u.setup; $('updauto').checked = mode() === 'auto'; $('updgo').disabled = false; $('updlater').hidden = false;
    $('updgo').onclick = () => { if ($('updauto').checked) setMode('auto'); install(u); };
    $('updd').showModal();
  };
  $('updlater').onclick = $('updx').onclick = () => $('updd').close();
  $('updnow').onclick = async () => { $('updm').textContent = 'Suche …'; try { const u = await D.updateCheck(); $('updm').textContent = u.available ? '' : `Du hast die neueste Version (${u.current}).`; if (u.available) { $('dlg').close(); show(u); } } catch (e) { $('updm').textContent = 'Keine Verbindung zu GitHub. ' + clean(e); } };
  let u; try { u = await D.updateCheck(); } catch { return; } // ohne Internet einfach weiter
  if (!u?.available) return;
  if (mode() === 'auto' && !u.setup) install(u); else show(u);
}
}
async function findOmsi(fresh) {
  const ok = async p => { try { return await D.fs.exists(p + '/maps'); } catch { return false; } };
  $('msg').textContent = 'Suche OMSI 2 auf diesem PC.';
  try {
    let hit = ''; const tryAll = async L => { for (const p of L) if (!hit && await ok(p)) hit = p; };
    const last = savedPath();
    if (last && fresh !== true) await tryAll([last]);
    const G = '/steamapps/common/OMSI 2', LW = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    if (!hit) { // Steam nennt seinen Ordner in der Registry und alle Bibliotheken in libraryfolders.vdf
      const st = new Set(['C:/Program Files (x86)/Steam']);
      { const x = await D.steamPath(); if (x) st.add(x.replaceAll('\\', '/')); }
      for (const s of [...st]) try { const v = await D.fs.readFile(s + '/steamapps/libraryfolders.vdf', 'utf8'); for (const m of v.matchAll(/"path"\s+"([^"]+)"/g)) st.add(m[1].replace(/\\+/g, '/')); } catch {}
      await tryAll([...st].map(s => s + G));
    }
    if (!hit) await tryAll(LW.flatMap(l => [`${l}:/Program Files (x86)/Steam${G}`, `${l}:/SteamLibrary${G}`, `${l}:/Steam${G}`, `${l}:/Games/Steam${G}`, `${l}:/Games/SteamLibrary${G}`, `${l}:/Program Files (x86)/aerosoft/OMSI 2`, `${l}:/Program Files/aerosoft/OMSI 2`, `${l}:/aerosoft/OMSI 2`, `${l}:/OMSI 2`, `${l}:/Games/OMSI 2`]));
    if (!hit) { $('msg').textContent = D.preview ? 'Vorschau: Hier findet sich OMSI 2 nicht von selbst. Öffne dafür einmal den Ordner „maps“.' : 'OMSI 2 wurde auf diesem PC nicht gefunden. Wähle den Ordner „OMSI 2“ bitte selbst aus.'; return false; }
    await listFrom(hit); if (!demo && !(map.v >= VER) && roots[map.folder]) read(map.folder); return true;
  } catch (e) { $('msg').textContent = 'Die Suche ist fehlgeschlagen: ' + e.message; }
}
const ok2 = p => D.fs.exists(p).catch(() => false);
// Die passende .hof steht in den Busordnern. Es zählt, welche die Ziele und Linien der Map am besten abdeckt.
async function findHof(m) {
  const V = savedPath() + '/Vehicles', flat = s => s.toLowerCase().replace(/[^a-z0-9äöüß]/g, ''); if (!await ok2(V)) return null;
  const want = new Set(m.layers.flatMap(l => Object.values(l.ai).map(g => flat(g.hof))).filter(Boolean)), me = [flat(m.folder), flat(m.name)];
  const own = new Set(m.layers.flatMap(l => Object.values(l.ai).flatMap(g => g.files)).map(f => (/vehicles[\\/]([^\\/]+)/i.exec(f)?.[1] ?? '').toLowerCase()));
  const dirs = (await D.fs.readdir(V)).filter(x => x.isDirectory).map(x => x.name).sort((a, b) => own.has(b.toLowerCase()) - own.has(a.toLowerCase())), byName = new Map();
  for (let i = 0; i < dirs.length; i += 30) (await Promise.all(dirs.slice(i, i + 30).map(async d => [d, await D.fs.readdir(`${V}/${d}`).catch(() => [])]))).forEach(([d, L]) => { for (const x of L) if (/\.hof$/i.test(x.name)) { const k = x.name.toLowerCase(); byName.has(k) ? byName.get(k).push(`${V}/${d}/${x.name}`) : byName.set(k, [`${V}/${d}/${x.name}`]); } });
  const near = k => { const f = flat(k.replace(/\.hof$/, '')); return want.has(f) || me.includes(f) ? 3 : [...want, ...me].some(w => w && f.length > 3 && (w.startsWith(f) || f.startsWith(w))) ? 2 : me.some(w => w.slice(0, 6) === f.slice(0, 6)) ? 1 : 0; };
  const names = [...byName.keys()].sort((a, b) => near(b) - near(a)); let best = null, top = 0;
  const look = async p => { try { const h = C.parseHof(C.decode(await D.fs.readFile(p))), fit = C.hofFit(h, m) + (want.has(flat(h.name)) ? .05 : 0) + (Object.keys(h.ivu ?? {}).length ? .1 : 0); if (fit > top + 1e-6) { top = fit; best = h; h.file = p.split('/').at(-1); } } catch {} };
  for (const k of names.filter(k => near(k)).slice(0, 12)) for (const p of byName.get(k).slice(0, 3)) await look(p);
  if (top < .6) for (const k of names.filter(k => !near(k)).slice(0, 80)) { await look(byName.get(k)[0]); if (top > .9) break; }
  return top >= .4 ? best : null;
}
async function deskFiles(root) {
  const out = [], add = p => out.push({ path: p, buf: () => D.fs.readFile(root + '/' + p) });
  const dir = async p => (await ok2(root + '/' + p)) ? D.fs.readdir(root + '/' + p) : [];
  const take = L => { for (const p of L) if (WANT.test(p) || BASE.test(p)) add(p); };
  take((await D.fs.readdir(root)).filter(x => x.isFile).map(x => x.name)); take((await dir('TTData')).map(x => 'TTData/' + x.name));
  for (const c of await dir('Chrono')) if (c.isDirectory) { take((await dir('Chrono/' + c.name)).filter(x => x.isFile).map(x => `Chrono/${c.name}/${x.name}`)); take((await dir(`Chrono/${c.name}/TTData`)).map(x => `Chrono/${c.name}/TTData/${x.name}`)); }
  return out;
}
// Einstellungen: OMSI-Pfad
$('cfg').onclick = () => { hofInfo(); $('path').value = winPath(savedPath()); $('pathm').textContent = ''; $('dlg').showModal(); if (!savedPath()) $('pathauto').click(); };
$('pathx').onclick = () => $('dlg').close();
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) { const r = $('dlg').getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('dlg').close(); } }); // Klick daneben schließt
function hofInfo() { $('hofn').textContent = demo ? 'Wähle zuerst eine Map aus.' : map.hof ? `Für ${map.name} wird „${map.hof.file}“ verwendet.${Object.keys(map.hof.ivu ?? {}).length ? ` Sie enthält ${Object.keys(map.hof.ivu).length} IVU-Umläufe.` : ''}` : `Für ${map.name} wurde keine passende .hof gefunden.`; $('hofpick').disabled = demo; }
// Selbst gewählte .hof beim Neu-Einlesen frisch lesen (sonst fehlen neue Angaben wie IVU-Umläufe)
async function ownHof(h) { if (!h.path) return null; try { const x = C.parseHof(C.decode(await D.fs.readFile(h.path))); if (!x.routes.length) return null; x.file = h.file; x.path = h.path; x.own = true; return x; } catch { return null; } }
$('hofpick').onclick = async () => {
  const p = await D.pickHof(savedPath()); if (!p) return;
  try { const h = C.parseHof(C.decode(await D.fs.readFile(p))); if (!h.routes.length) { $('hofn').textContent = 'In dieser Datei stehen keine IBIS-Routen.'; return; }
    h.file = p.split(/[\\/]/).at(-1); h.path = p; h.own = true; map.hof = h; ibis = C.ibis(h); ivuOf = C.ivuTours(h, all, ibis); await putMap(map); hofInfo(); render(); }
  catch (e) { $('hofn').textContent = 'Die Datei ließ sich nicht lesen: ' + e.message; }
};
$('pathdir').onclick = async () => { const p = await D.pickFolder(savedPath()); if (p) { $('path').value = winPath(cleanPath(p)); $('pathok').click(); } };
$('pathauto').onclick = async () => { $('pathm').textContent = 'Suche läuft.'; const ok = await findOmsi(true); $('path').value = winPath(savedPath()); $('pathm').textContent = ok ? 'OMSI 2 gefunden und gespeichert.' : $('msg').textContent; };
$('pathok').onclick = async () => {
  const p = cleanPath($('path').value); if (!p) { $('pathm').textContent = 'Gib einen Pfad ein oder lass automatisch suchen.'; return; }
  try { if (!await D.fs.exists(p + '/maps')) { $('pathm').textContent = 'Dort liegt kein Ordner „maps“. Der bisherige Pfad bleibt gespeichert.'; return; } await listFrom(p); $('path').value = winPath(p); $('pathm').textContent = `Gespeichert. ${Object.keys(roots).length} Maps gefunden.`; }
  catch (e) { $('pathm').textContent = 'Der Pfad ließ sich nicht lesen: ' + e.message; }
};
// ---- Ausgabe
function lines() {
  const d = duty(), r = C.check(legsOf(d), lim());
  return { d, r, title: `Dienst ${d.nr}`, sub: `${map.name}, ${WD[day.wd]}, ${S.date.split('-').reverse().join('.')}`, who: [many && r.items.length && 'Unternehmen: ' + [...new Set(r.items.map(x => x.l.op))].join(', '), (() => { const U = [...new Set(r.items.map(x => ivuNr(x.l)).filter(Boolean))]; return U.length ? (U.length > 1 ? 'IVU-Umläufe: ' : 'IVU-Umlauf: ') + U.join(', ') : ''; })(), d.drv && 'Fahrer: ' + d.drv, d.bus && 'Bus: ' + d.bus].filter(Boolean).join('   '),
    sums: [['Beginn', C.clock(r.start)], ['Ende', C.clock(r.end)], ['Dienstlänge', C.span(r.len)], ['Fahrzeit', C.span(r.drive)], ['Pausen', C.span(r.pause)], ...(r.dead ? [['Dienstfahrten', C.span(r.dead)]] : [])] };
}
function ibisLines(legs) {
  if (!map.hof) return [];
  const G = new Map();
  for (const l of legs) { if (l.svc) continue; const x = ibis(l); const line = x.line || (/^\d+$/.test(l.route) ? String(+l.route) : ''); if (!line) continue;
    const g = G.get(line) ?? { line, route: l.route, used: new Set() }; if (x.route) g.used.add(x.route); G.set(line, g); }
  return [...G.values()].map(g => ({ ...g, list: C.lineRoutes(map.hof, g.line).map(r => ({ ...r, used: g.used.has(r.route) })) })).filter(g => g.list.length);
}
const gapTxt = ([c, t]) => (c === 'err' ? '  ! ' : '  ') + t;
$('copy').onclick = async () => {
  const x = lines(), T = [x.title, x.sub, x.who, x.sums.map(s => s.join(' ')).join(' | '), ''];
  x.r.items.forEach(({ l, g }, i) => { if (i) T.push(...between({ l, g }).map(gapTxt));
    T.push(`${C.clock(l.s)} ${l.from} -> ${C.clock(l.e)} ${l.to}  [${l.route}, ${under(l)}]`); if (C.ibisText(ibis(l))) T.push('    IBIS: ' + C.ibisText(ibis(l))); if (S.stops) T.push(...stopRows(l).map(s => '    ' + s.join(' '))); });
  T.push(...after(x.r).map(gapTxt));
  for (const g of ibisLines(x.r.items.map(i => i.l))) T.push('', `IBIS Linie ${g.line}` + (g.line !== g.route ? ` (${g.route})` : ''), ...g.list.map(r => `  Route ${r.route}  Ziel ${r.dest}  ${r.name}${r.used ? '  *' : ''}`));
  if (x.d.note) T.push('', 'Notiz: ' + x.d.note);
  try { await navigator.clipboard.writeText(T.filter((t, i) => t || i !== 2).join('\n')); $('out').textContent = 'Text kopiert.'; } catch { $('out').textContent = 'Kopieren wurde vom Browser abgelehnt.'; }
};
function makePdf() {
  const x = lines(), p = new jspdf.jsPDF({ unit: 'mm', format: 'a4' }); let y = 0;
  // Die eingebauten PDF-Schriften kennen nur Windows-1252.
  const t = s => String(s).replaceAll('→', '-').replace(/[^\x20-\x7e\xa0-\xff–„“”’€\n]/g, '?');
  const f = (b, s) => p.setFont('helvetica', b ? 'bold' : 'normal').setFontSize(s);
  const page = n => { if (y + n > 283) { p.addPage(); y = 16; } };
  p.setFillColor(247, 198, 0).rect(0, 0, 210, 34, 'F'); f(1, 26); p.text(t(x.title), 14, 16); f(0, 11); p.text(t(x.sub), 14, 23); if (x.who) p.text(t(x.who), 14, 29);
  x.sums.forEach(([a, b], i) => { f(0, 9); p.text(t(a), 14 + i * 31, 42); f(1, 15); p.text(t(b), 14 + i * 31, 49); }); y = 57;
  p.setDrawColor(150);
  const gap = ([c, txt]) => { f(c !== 'turn', 9); const W = p.splitTextToSize(t(txt), 145); page(W.length * 4.5 + 2.5); if (c === 'brk') p.setFillColor(240, 237, 225).rect(14, y - 4.2, 182, 6.4, 'F');
    if (c === 'err') p.setTextColor(184, 19, 43); p.text(W, 48, y); p.setTextColor(0); y += 4.5 * W.length + 1.5; };
  x.r.items.forEach(({ l, g }, i) => {
    if (i) between({ l, g }).forEach(gap);
    f(1, 11); const N = p.splitTextToSize(t(`${l.from} - ${l.to}`), 118); page(13 + N.length * 5); p.line(14, y - 4, 196, y - 4); y += 1;
    p.text(`${C.clock(l.s)} – ${C.clock(l.e)}`, 14, y); p.text(N, 48, y); p.text(t(l.route), 196, y, { align: 'right' }); y += 5 * N.length; f(0, 9); p.text(t(`${under(l)}${l.bus ? ', ' + l.bus : ''}`), 48, y); const ib = C.ibisText(ibis(l)); if (ib) { y += 4.6; f(1, 9); p.text(t('IBIS: ' + ib), 48, y); } y += 6;
    if (S.stops) { f(0, 9); for (const [a, b] of stopRows(l)) { page(5); p.text(a, 48, y); p.text(t(b), 60, y); y += 4.3; } y += 2; }
  });
  after(x.r).forEach(gap);
  // Übersicht: alle IBIS-Routen der Linien in diesem Dienst
  const T = ibisLines(x.r.items.map(i => i.l));
  if (T.length) {
    page(30); y += 6; f(1, 14); p.text(t('IBIS-Codes der Linien'), 14, y); y += 5; f(0, 9); p.text(t(`aus ${map.hof.file || 'der .hof-Datei'}. Fett: im Dienst gefahren.`), 14, y); y += 7;
    for (const g of T) {
      page(20); f(1, 11); p.text(t(`Linie ${g.route}` + (g.line !== g.route ? `  (im IBIS Linie ${g.line})` : '')), 14, y); y += 5.5;
      f(0, 8.5); p.setTextColor(90); p.text('Route', 14, y); p.text('Ziel', 30, y); p.text('Fahrtverlauf', 46, y); p.setTextColor(0); y += 4.5;
      for (const r of g.list) { const N = p.splitTextToSize(t(r.name), 150); page(N.length * 4.3 + 1); f(r.used, 9); p.text(r.route, 14, y); p.text(r.dest, 30, y); p.text(N, 46, y); y += N.length * 4.3 + .6; }
      y += 3;
    }
  }
  if (x.d.note) { f(0, 10); const N = p.splitTextToSize(t('Notiz: ' + x.d.note), 182); page(N.length * 5 + 4); y += 3; p.text(N, 14, y); }
  return p;
}
window.makePdf = makePdf;
$('pdf').onclick = async () => {
  $('out').textContent = '';
  try { await D.save({ filename: `Dienst_${duty().nr.replace(/[^\wäöüÄÖÜß-]/g, '_')}_${S.date}.pdf`, data: makePdf().output('blob') }); $('out').textContent = 'PDF gespeichert.'; }
  catch (e) { $('out').textContent = 'Das PDF wurde nicht gespeichert. Nutze sonst „Als Text kopieren“.'; }
};
let letzte = null; try { letzte = localStorage.getItem('omsi-dienst-karte'); } catch {}
useMap(C.build('', []), true); mapList();
(async () => {
  await listStored(); let m = letzte && await getMap('map:' + letzte);
  if (!m) m = await getMap('last');
  if (!m && stored.length) m = await getMap('map:' + [...stored].sort(nat)[0]);
  if (!m && D.sample) try { m = await D.sample(); await putMap(m); await listStored(); } catch {}
  if (m && demo && !reading) useMap(m, false); mapList();
  await findOmsi(); busScan();
})();

}
