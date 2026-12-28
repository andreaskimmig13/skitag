'use strict';
const S = window.Score, P = window.Prices, $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LR = 'https://liftradar.eu/', HOUR = 3600e3;
const CRIT = { piste: 'Pisten', schnee: 'Schnee', wetter: 'Sicht & Wetter' };

/* ---------- Speicher (nur auf diesem Gerät) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('skitag.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('skitag.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};
const clone = o => JSON.parse(JSON.stringify(o));
const CRIT_OLD = { piste: 3, schnee: 3, wetter: 2, wind: 1 };
function mergeCfg(saved) {
  const c = clone(S.DEFAULTS);
  if (!saved) return c;
  Object.assign(c.weights, saved.weights); // kann noch die frühere Kategorie „Wind“ enthalten
  // frühere Regler (0 bis 100) auf Stufen 0 bis 3 umrechnen
  const top = Math.max(...Object.values(c.weights));
  if (top > 3) for (const k in c.weights) c.weights[k] = c.weights[k] > 0 ? Math.max(1, Math.round(c.weights[k] / top * 3)) : 0;
  // unveränderte alte Standardgewichte durch die neuen ersetzen (Wetter als Einziges sehr wichtig)
  if (saved.v !== 2 && String(Object.keys(CRIT_OLD).map(k => c.weights[k])) === String(Object.values(CRIT_OLD))) c.weights = { ...S.DEFAULTS.weights };
  for (const k in c.weights) if (!(k in S.DEFAULTS.weights)) delete c.weights[k];
  for (const k of ['skiFrom', 'skiTo']) if (saved[k] != null) c[k] = saved[k];
  return c;
}

/* Gebiete, die LiftRadar nicht führt (Höhen und km: Richtwerte aus Skigebiets-Verzeichnissen) */
const EXTRA = [
  { key: 'x/seibelseckle', name: 'Seibelseckle', region: 'Baden-Württemberg', lat: 48.594, lon: 8.222, bottom: 950, top: 1060, totalKm: 0.5 },
  { key: 'x/mehliskopf', name: 'Mehliskopf', region: 'Baden-Württemberg', lat: 48.6486, lon: 8.2409, bottom: 825, top: 1008, totalKm: 1.5 },
  { key: 'x/ruhestein', name: 'Ruhestein', region: 'Baden-Württemberg', lat: 48.5623, lon: 8.2234, bottom: 915, top: 1014, totalKm: 1 }
];
const QUICK = ['de/feldberg', 'x/seibelseckle', 'x/mehliskopf', 'de/unterstmatt', 'de/todtnauberg', 'fr/la-bresse-hohneck', 'at/ski-arlberg'];

const st = { tab: 'rang', day: 1, open: null, favs: store.get('favs', []), cfg: mergeCfg(store.get('cfg')), index: null, indexAt: null,
  reports: store.get('reports', {}), wx: (w => w && w.v === 3 ? w : null)(store.get('wx', null)), err: [], busy: false, q: '',
  maxH: store.get('maxH', 0), start: store.get('start', null), drive: store.get('drive', null), hits: null, fx: store.get('fx', null), depths: store.get('depths', null) };
st.favs = Verbund.favs(st.favs); // früher einzeln gespeicherte Gebiete
let days = [];

/* ---------- Datum: immer mitteleuropäische Zeit ---------- */
const ymd = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
const hourNow = () => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
// days[0] = heute, days[1] = morgen …
function calcDays() {
  const [y, m, d] = ymd(new Date()).split('-').map(Number);
  days = Array.from({ length: 8 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}
const wd = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { timeZone: 'UTC', ...o });
const when = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

/* ---------- Daten laden ---------- */
async function getJson(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
let indexJob = null;
function loadIndex() {
  if (st.index && Date.now() - st.indexAt < HOUR) return Promise.resolve();
  return indexJob ||= getJson(LR + 'json/index.json').then(j => {
    st.index = Verbund.index(j.resorts.map(r => ({ key: r.country + '/' + r.id, name: r.name, region: r.region, country: r.country,
      lat: r.location?.lat, lon: r.location?.lon, status: r.status, totalKm: r.slopes?.total_km,
      find: norm([r.name, r.region, ...(r.aliases || [])].join(' ')) })).filter(r => r.lat != null));
    st.indexAt = Date.now();
  }).finally(() => { indexJob = null; });
}
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const dayOf = t => ymd(new Date(t));
// Pistenhöhen aus den echten Pisten: unteres, mittleres und oberes Fünftel nach Länge
function slopeHeights(d) {
  const e = (d?.slopes || []).filter(x => x.map_bottom_m != null && x.map_top_m != null)
    .flatMap(x => { const l = (x.length_m || x.map_length_m || 500) / 2; return [[x.map_bottom_m, l], [x.map_top_m, l]]; }).sort((x, y) => x[0] - y[0]);
  if (e.length < 10) return null;
  const sum = e.reduce((n, x) => n + x[1], 0);
  return [0.2, 0.5, 0.8].map(q => { let c = 0; for (const x of e) { c += x[1]; if (c >= sum * q) return Math.round(x[0]); } });
}
// Sind vor allem die tiefen Pisten zu?
function lowClosed(d) {
  const e = (d?.slopes || []).filter(x => x.map_bottom_m != null && ['open', 'closed'].includes(x.status));
  const m = v => { const l = e.filter(x => x.status === v); return l.length >= 4 ? l.reduce((n, x) => n + x.map_bottom_m, 0) / l.length : null; };
  const o = m('open'), c = m('closed'); return o != null && c != null && o - c >= 150;
}
const heights = f => f.pist || [0.4, 0.67, 0.9].map(q => Math.round(f.bottom + (f.top - f.bottom) * q));

async function loadReport(f) {
  const old = st.reports[f.key], keys = Verbund.keys(f.key);
  if (f.key.startsWith('x/') || (old && old.v === 2 && (old.parts || 1) === keys.length && old.valley !== undefined && old.count !== undefined && old.blue !== undefined && old.condText !== undefined && old.local !== undefined && old.prep !== undefined && old.fetched && Date.now() - old.at < HOUR)) return;
  const each = (a, b, opt) => Promise.all(keys.map(k => { const g = getJson(LR + a + k + b); return opt ? g.catch(() => null) : g; }));
  const [rr, dd, hi] = await Promise.all([each('json/', '.json'), each('json/', '.details.json', 1), each('history/', '.json', 1).then(Verbund.history)]);
  const r = Verbund.report(rr), d = Verbund.details(dd);
  if (keys.length > 1 && r.slopes.total_km && f.totalKm !== r.slopes.total_km) { f.totalKm = r.slopes.total_km; saveFavs(); }
  if (!f.own && d) { const p = slopeHeights(d); if (p && String(p) !== String(f.pist)) { f.pist = p; saveFavs(); } }
  const seen = r.lifts_updated_at || r.status_from || r.fetched_at, total = r.slopes?.total_km;
  // je Tag der letzte Stand der vergangenen Woche
  const share = (km, o, t, lo, lt) => km != null && total ? Math.min(1, km / total) : o != null && t ? o / t : lt ? lo / lt : null;
  const H = hi?.runs, per = {}, now = share(r.slopes?.open_km, r.slopes?.open, r.slopes?.total, r.lifts?.open, r.lifts?.total);
  const sameUnit = r.slopes?.open_km != null && total ? 'km' : r.slopes?.open != null ? 'n' : 'l';
  if (H) H.time.forEach((t, i) => {
    if (H.status[i] !== 'open' || Date.now() - new Date(t) > 9 * 24 * HOUR) return;
    const v = sameUnit === 'km' ? (H.slopes_open_km[i] != null ? Math.min(1, H.slopes_open_km[i] / total) : null)
      : sameUnit === 'n' ? (H.slopes_open[i] != null && H.slopes_total[i] ? H.slopes_open[i] / H.slopes_total[i] : null)
      : H.lifts_total[i] ? H.lifts_open[i] / H.lifts_total[i] : null;
    if (v != null) per[dayOf(t)] = v;
  });
  const cd = dayOf(r.status_from || r.fetched_at);
  const hist = Object.keys(per).filter(x => x < cd).sort().map(day => ({ day, share: per[day] }));
  if (now != null) hist.push({ day: cd, share: now });
  st.reports[f.key] = { v: 2, parts: keys.length, at: Date.now(), status: r.status, seen, fetched: r.fetched_at, website: r.website, hist, low: lowClosed(d),
    openKm: r.slopes?.open_km, totalKm: total, est: r.slopes?.open_km_estimated, share: now,
    count: { lo: r.lifts?.open ?? null, lt: r.lifts?.total ?? null, so: r.slopes?.open ?? null, st: r.slopes?.total ?? null },
    depth: r.snow?.mountain_cm, valley: r.snow?.valley_cm ?? null, cond: r.snow?.condition_type, condText: r.snow?.condition ?? null, aval: r.avalanche?.danger_level, snowed: r.snow?.last_snowfall, local: r.local || Verbund.local([r]), prep: Verbund.prep(rr, dd),
    blue: (!d && old?.blue) || Blue.share(d, r),
    src: (r.source_details?.conditions || []).filter(x => x.attribution_required !== false).map(x => x.url) };
}
// Schneehöhen aus offiziellen Berichten für Gebiete, bei denen LiftRadar keine passenden hat (GitHub liest sie zweimal täglich).
// Fällt das Laden aus, gilt der letzte Stand.
async function loadDepths(force) {
  if (!force && st.depths && Date.now() - st.depths.at < HOUR) return;
  const data = await getJson('schneehoehen/werte.json');
  st.depths = { at: Date.now(), data }; store.set('depths', st.depths);
}
// Älter als 4 Tage: lieber kein Wert als ein veralteter
function depthOf(f, r) {
  const w = st.depths?.data[f.key];
  if (!w) return { depthCm: r?.depth, valleyCm: r?.valley };
  return Date.now() - new Date(w.stand) < 4 * 24 * HOUR ? { depthCm: w.berg, valleyCm: w.tal, depthSrc: `${w.quelle}, ${when(w.stand)}` } : { depthCm: null, valleyCm: null };
}
const ZONES = ['low', 'mid', 'high', 'top'];
async function loadWeather(force) {
  const sig = st.favs.map(f => [f.key, f.lat, f.lon, heights(f), f.top].join()).join('|');
  if (!force && st.wx && st.wx.sig === sig && Date.now() - st.wx.at < HOUR) return;
  const pts = st.favs.flatMap(f => [...heights(f), f.top].map((e, i) => ({ f, e, z: ZONES[i] })));
  const data = {}, sunJob = loadSun().catch(() => null);
  for (let i = 0; i < pts.length; i += 40) {
    const p = pts.slice(i, i + 40);
    const j = await getJson('https://api.open-meteo.com/v1/forecast?latitude=' + p.map(x => x.f.lat) + '&longitude=' + p.map(x => x.f.lon) +
      '&elevation=' + p.map(x => x.e) + '&hourly=temperature_2m,wet_bulb_temperature_2m,precipitation,wind_gusts_10m,visibility,sunshine_duration,cloud_cover&past_days=6&forecast_days=8&timezone=Europe%2FBerlin');
    p.forEach((x, n) => { (data[x.f.key] ||= {})[x.z] = j[n].hourly; });
  }
  // Bewertet wird je Stunde das Modell mit der wenigsten Sonne. Fällt der Abruf aus, bleibt die Sonne des Standardmodells
  const sun = await sunJob;
  if (sun) for (const k in data) if (sun[k]) data[k].mid.sunshine_duration = Forecast.leastSun(data[k].mid, sun[k]);
  st.wx = { v: 3, sig, at: Date.now(), data, sun };
  store.set('wx', st.wx);
}
// Zusatzwerte für die Detailseite, getrennt geladen: fallen sie aus, läuft die Bewertung weiter
/* Sonne nach drei Wettermodellen: ICON (DWD), ECMWF mit 9 km und ICON-CH2 (MeteoSchweiz, 2 km, 5 Tage, nur Alpenraum).
   Verglichen mit der gemessenen Sonne an 14 Bergstationen in Österreich (Jan. bis März und Dez. 2026): Alle Modelle sagen zu viel Sonne voraus,
   der niedrigste Wert lag am nächsten. GFS und ECMWF mit 25 km waren deutlich schlechter und sind deshalb nicht dabei. */
const MODELS = ['icon_seamless', 'ecmwf_ifs', 'meteoswiss_icon_ch2'];
async function loadSun() {
  const out = {};
  for (let i = 0; i < st.favs.length; i += 40) {
    const p = st.favs.slice(i, i + 40), r = await getJson('https://api.open-meteo.com/v1/forecast?latitude=' + p.map(f => f.lat) + '&longitude=' + p.map(f => f.lon) + '&elevation=' + p.map(f => heights(f)[1]) +
      '&hourly=sunshine_duration&forecast_days=8&timezone=Europe%2FBerlin&models=' + MODELS);
    [].concat(r).forEach((j, n) => { out[p[n].key] = { start: j.hourly.time[0].slice(0, 10), m: MODELS.map(m => (j.hourly['sunshine_duration_' + m] || []).map(v => v == null ? null : Math.round(v / 60))) }; });
  }
  return out;
}
const sunRange = (f, r, day) => { const x = st.wx?.sun?.[f.key]; return x && r.c.wetter != null ? Forecast.sunRange(x, day, st.cfg.skiFrom, st.cfg.skiTo, r.raw.sunH) : null; };
const sunHint = (f, r, day) => { const x = sunRange(f, r, day); return x ? `Sonne unsicher: je nach Wettermodell ${S.fmt(x[0])} bis ${S.fmt(x[1])} h.` : ''; };
async function loadExtra(force) {
  const sig = st.favs.map(f => [f.key, f.lat, f.lon, heights(f)[1]].join()).join('|');
  if (!force && st.fx && st.fx.sig === sig && Date.now() - st.fx.at < HOUR) return;
  const pts = st.favs.flatMap(f => [{ f, e: heights(f)[1] }, { f, e: 2000 }]), data = {};
  for (let i = 0; i < pts.length; i += 40) {
    const p = pts.slice(i, i + 40);
    const j = await getJson('https://api.open-meteo.com/v1/forecast?latitude=' + p.map(x => x.f.lat) + '&longitude=' + p.map(x => x.f.lon) + '&elevation=' + p.map(x => x.e) +
      '&hourly=temperature_2m,wet_bulb_temperature_2m,precipitation,sunshine_duration,cloud_cover,freezing_level_height&past_days=14&forecast_days=8&timezone=Europe%2FBerlin');
    for (let n = 0; n < p.length; n += 2) {
      const a = j[n].hourly, b = j[n + 1].hourly, start = a.time[0].slice(0, 10), cut = 14 * 24, now = a.time[cut].slice(0, 10);
      data[p[n].f.key] = { t: { start: now, v: b.temperature_2m.slice(cut) }, zero: { start: now, v: a.freezing_level_height.slice(cut) },
        snow: { start, v: S.split(a).map(x => Math.round(x.snow * 100) / 100) } };
    }
  }
  st.fx = { sig, at: Date.now(), data }; store.set('fx', st.fx);
}
// Fahrzeit vom Startort zur Talstation, ohne Verkehr
const goal = f => { const x = P.find(f) || f.road; return x ? { lat: x.lat, lon: x.lon, place: x.place } : { lat: f.lat, lon: f.lon, place: null }; };
// Die Lage eines Gebiets ist oft mitten am Berg. Dann führt die Route auf die falsche Bergseite, deshalb den Talort suchen.
async function findRoad(f) {
  if (f.road !== undefined || f.key.startsWith('x/') || P.find(f)) return;
  for (const n of f.name.split(/\s*[-–/,(]\s*/).filter(w => w.length > 2).slice(0, 3)) {
    const l = (await getJson('https://geocoding-api.open-meteo.com/v1/search?count=5&language=de&name=' + encodeURIComponent(n))).results || [];
    const km = x => Math.hypot((x.latitude - f.lat) * 111, (x.longitude - f.lon) * 111 * Math.cos(f.lat * Math.PI / 180));
    const hit = l.filter(x => /^PPL/.test(x.feature_code || '') && km(x) < 12).sort((a, b) => km(a) - km(b))[0];
    if (hit) { f.road = { lat: hit.latitude, lon: hit.longitude, place: hit.name }; return; }
  }
  f.road = null;
}
async function loadDrive() {
  if (!st.start || !st.favs.length) return;
  await Promise.allSettled(st.favs.map(findRoad)); saveFavs();
  const g = st.favs.map(goal), sig = [st.start, ...g].map(x => x.lon + ',' + x.lat).join(';');
  if (st.drive && st.drive.sig === sig && Date.now() - st.drive.at < 30 * 24 * HOUR) return;
  const keys = st.favs.map(f => f.key), j = await getJson(`https://router.project-osrm.org/table/v1/driving/${sig}?sources=0&annotations=duration,distance`);
  if (j.code !== 'Ok') throw new Error(j.code);
  const to = {}; keys.forEach((k, i) => { const s = j.durations[0][i + 1], m = j.distances[0][i + 1]; if (s != null) to[k] = { min: s / 60, km: m / 1000 }; });
  st.drive = { sig, at: Date.now(), to }; store.set('drive', st.drive);
}
// OSRM rechnet zu langsam, vor allem auf Schweizer Autobahnen. Faktoren aus dem Vergleich mit Google Maps ab Oberkirch (27.12.2026, wenig Verkehr).
// Gespeichert bleibt der Rohwert, korrigiert wird erst beim Lesen.
const driveMin = f => { const d = st.start && st.drive?.to[f.key]; return d ? Math.round(d.min * (f.key.startsWith('ch/') || P.find(f)?.cc === 'ch' ? .9 : .98) / 5) * 5 : null; };
function driveText(f) {
  const d = st.start && st.drive?.to[f.key]; if (!d) return null;
  const m = driveMin(f), h = Math.floor(m / 60);
  return `${h ? h + ' h ' : ''}${m % 60 || !h ? m % 60 + ' min' : ''}`.trim() + ` (${Math.round(d.km)} km)`;
}
function money(p, k) {
  const v = p[k]; if (v == null) return 'unbekannt'; if (v === 0) return 'frei';
  return (p.ab ? 'ab ' : p.live || p.ca.includes(k) ? 'ca. ' : '') + (v % 1 ? v.toFixed(2).replace('.', ',') : v) + ' ' + p.cur;
}
let again = false;
async function refresh(force) {
  if (st.busy) { again = true; return; }
  calcDays();
  if (!st.favs.length) return render();
  st.busy = true; st.err = []; render();
  if (force) for (const k in st.reports) st.reports[k].at = 0;
  const drive = Promise.allSettled([loadDrive()]), favs = [...st.favs], rep = await Promise.allSettled(favs.map(loadReport)); // liefert auch die Pistenhöhen fürs Wetter
  const extra = Promise.allSettled([loadExtra(force), loadDepths(force)]);
  const res = [...await Promise.allSettled([loadWeather(force)]), ...rep];
  await extra;
  if (res[0].status === 'rejected') st.err.push('Das Wetter konnte nicht geladen werden' + (st.wx ? `. Du siehst den Stand von ${when(st.wx.at)}.` : '. Prüfe die Verbindung und tippe auf „Aktualisieren“.'));
  const bad = favs.filter((f, i) => res[i + 1]?.status === 'rejected').map(f => f.name);
  if (bad.length) st.err.push('Pistenstand nicht aktualisiert: ' + bad.join(', '));
  if ((await drive)[0].status === 'rejected') st.err.push('Die Fahrzeit konnte nicht geladen werden. Der Dienst ist gerade nicht erreichbar.');
  store.set('reports', st.reports);
  st.busy = false; render();
  if (again) { again = false; refresh(); }
}

/* ---------- Bewertung ---------- */
// Meldungen je Ort; ältere gespeicherte Berichte kennen nur eine
const localOf = r => r.local || [{ name: null, part: 1, type: r.cond, text: r.condText, snowed: r.snowed, at: r.seen }];
function resortState(f, h) {
  const r = st.reports[f.key], m = f.manual;
  if (m && Date.now() - m.at < 48 * HOUR) return { status: m.status, share: m.status === 'open' && f.totalKm ? m.openKm / f.totalKm : null, totalKm: f.totalKm, openKm: m.openKm,
    ...depthOf(f, r), from: `von dir eingetragen, ${when(m.at)}` };
  // „seen“ ist die letzte Änderung, nicht die letzte Abfrage: Abfrage höchstens 3 Tage alt, letzte Änderung höchstens 14
  const age = t => Date.now() - new Date(t);
  if (!r || r.v !== 2 || r.status === 'no_report' || age(r.fetched || r.seen) > 72 * HOUR || age(r.seen) > 14 * 24 * HOUR) return { status: 'unknown', from: 'keine aktuelle Meldung' };
  // Meldung von vor Betriebsbeginn: ab 9 Uhr zählt mit, was „in Vorbereitung“ war
  const p = r.prep && r.share != null && Date.now() >= r.prep.from ? r.prep : null, share = p ? Math.min(1, r.share + p.share) : r.share;
  const hist = p ? r.hist.map((x, i) => i === r.hist.length - 1 ? { ...x, share } : x) : r.hist;
  const o = r.status === 'open' && hist.length && share != null ? S.analyseOpening(hist, h) : null;
  if (o) o.aval = Number(r.aval) || 0;
  return { status: r.status, share, prep: p, totalKm: r.totalKm ?? f.totalKm, opening: o, low: r.low, count: r.count, openKm: r.openKm, ...depthOf(f, r), est: r.est, seen: r.seen,
    report: localOf(r).filter(x => S.dayDiff(dayOf(x.at), days[0]) <= 1).map(x => { const y = S.snowReport(x.type, x.text); return y && { ...y, name: x.name, part: x.part, at: x.at }; }).filter(Boolean), // Schneezustand nur von heute oder gestern
    from: age(r.seen) > 72 * HOUR ? `Abgefragt am ${when(r.fetched)}, seit ${wd(dayOf(r.seen), { day: 'numeric', month: 'numeric' })} unverändert` : `Meldung vom ${when(r.seen)}${p ? ', vor Betriebsbeginn' : ''}` };
}
function evaluate(f) {
  const h = st.wx?.data[f.key];
  if (!h) return { f, days: days.map(() => null) };
  const rs = resortState(f, h);
  const series = {};
  for (const z of ['low', 'mid', 'high']) series[z] = S.split(h[z]);
  return { f, rs, days: days.map((d, i) => S.scoreDay(i > 1 ? { ...rs, report: null } : rs, h, d, st.cfg, series)) /* Meldung zählt nur für heute und morgen */ };
}
// Warum ist weniger als 75 % offen, und ist das vorübergehend?
function whyClosed(rs) {
  const o = rs.opening; if (!o || o.cur >= 0.75) return null;
  const was = S.pts(o.best * 100), d = o.fallDay ? wd(o.fallDay, { day: 'numeric', month: 'numeric' }) : '';
  if (o.cause === 'sturm') return { temp: true, short: 'Vorübergehend zu: Sturm', text: `Vor dem ${d} waren ${was} % offen. Am ${d} gab es starken Wind (Böen um ${Math.round(o.gust)} km/h). Die Sperrungen sind wahrscheinlich vorübergehend.` };
  if (o.cause === 'schneefall') return { temp: true, short: 'Vorübergehend zu: Neuschnee', text: `Vor dem ${d} waren ${was} % offen. Dann fielen rund ${Math.round(o.snow)} cm Schnee. Die Sperrungen sind wahrscheinlich vorübergehend, bis Pisten gesichert und präpariert sind.${o.back ? ' Es öffnen bereits wieder Pisten.' : ''}` };
  if (o.cause === 'tauwetter') return { temp: true, short: 'Vorübergehend zu: Tauwetter', text: `Vor dem ${d} waren ${was} % offen. Dann war es warm oder nass. Meist öffnet der Großteil nach etwa zwei Tagen wieder.` };
  if (o.cause === 'erholung') return { temp: true, short: 'Öffnet schon wieder', text: `Vor dem ${d} waren ${was} % offen. Nach dem Rückgang öffnen bereits wieder Pisten, die Sperrungen waren also vorübergehend.` };
  if (o.cause === 'unklar') return { temp: null, short: 'Zuletzt weniger offen, Grund unklar', text: `Vor dem ${d} waren ${was} % offen. Das Wetter erklärt den Rückgang nicht. Die App rechnet nur mit langsamer Öffnung.` };
  if (o.cause === 'aufbau') return { temp: false, short: 'Öffnet nach und nach', text: `Das Gebiet hat in den letzten Tagen laufend Pisten geöffnet, zuletzt etwa ${S.fmt(o.rise * 100)} Prozentpunkte pro Tag.${rs.low ? ' Zu sind vor allem tiefere Pisten.' : ''}` };
  return { temp: false, short: 'Eher dauerhaft zu', text: `Der Stand ist seit Tagen etwa gleich, also eher kein vorübergehendes Problem.${rs.low ? ' Zu sind vor allem tiefere Pisten, das spricht für Schneemangel.' : rs.depthCm != null && rs.depthCm < 50 ? ` Am Berg liegen nur ${rs.depthCm} cm Schnee.` : ''}` };
}

/* ---------- Bausteine ---------- */
const starHtml = n => `<span class="stars" role="img" aria-label="${n} von 5 Sternen">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;
const trust = (i, unsure) => i < 3 && !unsure ? 'Verlässlichkeit hoch' : i < 5 ? 'Verlässlichkeit mittel' : 'Nur eine Tendenz';
// Bergkette = Wochenvorschau: Gipfelhöhe ist der beste Wert des Tages, die Fahne steht auf dem gewählten Tag
function peaks(best, day, sunny) {
  const n = best.length, X = i => (i + 0.5) * 390 / n, Y = best.map(p => 296 - 1.4 * (p ?? 8)), f = v => v.toFixed(1);
  const V = Array.from({ length: n + 1 }, (_, i) => Math.min(288, Math.max(Y[i - 1] ?? 0, Y[i] ?? 0) + 40));
  let d = `M0 ${f(V[0])}`, caps = '';
  Y.forEach((y, i) => {
    const x = X(i), h = 195 / n; d += `L${f(x)} ${f(y)}L${f(x + h)} ${f(V[i + 1])}`;
    if ((best[i] ?? 0) >= 30) { const l = (V[i] - y) * .33, r = (V[i + 1] - y) * .33, a = h * .33;
      caps += `M${f(x)} ${f(y)}L${f(x + a)} ${f(y + r)}L${f(x + a * .5)} ${f(y + r * .8)}L${f(x)} ${f(y + Math.min(l, r) * 1.25)}L${f(x - a * .5)} ${f(y + l * .8)}L${f(x - a)} ${f(y + l)}Z`; }
  });
  const fx = X(day), fy = Y[day];
  return `<svg viewBox="0 0 390 290" preserveAspectRatio="none" aria-hidden="true">
    ${sunny ? '<circle cx="322" cy="128" r="32" fill="var(--sunny)"/>' : '<path d="M268 142a18 18 0 0 1 4-35 27 27 0 0 1 51-5 21 21 0 0 1 9 40Z" fill="var(--cloud)"/>'}
    <path d="M0 236L46 192L82 224L140 166L190 220L236 176L290 226L338 184L390 228V290H0Z" fill="var(--far)"/><path d="M0 274L38 246L78 268L130 218L170 260L214 222L262 268L306 228L350 262L390 242V290H0Z" fill="var(--near)"/>
    <path d="${d}V290H0Z" fill="var(--ridge)"/><path d="${caps}" fill="#fff"/>
    <path d="M${f(fx)} ${f(fy + 2)}v-32" stroke="var(--ink)" stroke-width="2.5"/><path d="M${f(fx + 1)} ${f(fy - 30)}l${day > n - 2 ? -23 : 22} 8l${day > n - 2 ? 23 : -22} 8Z" fill="var(--hot)"/></svg>`;
}

/* ---------- Ansichten ---------- */
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.dataset.tab === (st.tab === 'krit' ? 'set' : st.tab) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('#app').innerHTML = st.tab === 'rang' ? viewRank() : st.tab === 'fav' ? viewFav() : st.tab === 'krit' ? Criteria.view(st.cfg, starHtml) : viewSet();
  if (st.tab === 'fav') showHits();
}
function viewRank() {
  if (!st.favs.length) return `<h1>Wohin zum Skifahren?</h1><p>Wähle deine Skigebiete. Danach siehst du hier für heute und die nächsten 7 Tage, wo es sich lohnt.</p>${quick()}<button class="pri" data-go="fav">Skigebiet suchen</button>`;
  // Filter Anfahrt: gilt für Liste, Bergkette und Empfehlung; Gebiete ohne bekannte Fahrzeit bleiben sichtbar
  const mins = driveMin;
  const hasTimes = st.favs.some(f => mins(f) != null), lim = hasTimes ? st.maxH : 0;
  const near = st.favs.filter(f => !lim || mins(f) == null || mins(f) <= lim * 60), away = st.favs.length - near.length;
  const ev = near.map(evaluate);
  const best = days.map((_, i) => { const v = ev.map(e => e.days[i]).filter(r => r && !r.closed).map(r => r.points); return v.length ? Math.max(...v) : null; });
  const list = S.rank(ev.map(e => ({ ...e, r: e.days[st.day] })));
  const top = list[0]?.r && !list[0].r.closed ? list[0] : null;
  const head = !st.wx ? (st.busy ? 'Daten werden geladen …' : 'Noch keine Daten') : !near.length ? 'Kein Gebiet in Reichweite' : !top ? 'Alle Favoriten geschlossen'
    : top.r.stars >= 4 ? `${esc(nick(top.f.name))} ${top.r.raw.unsure ? 'könnte sich lohnen' : 'lohnt sich'}` : top.r.stars === 3 ? `${esc(nick(top.f.name))} ist in Ordnung` : 'Lohnt sich eher nicht';
  const bi = best.reduce((b, v, i) => i > 0 && v != null && (b < 0 || S.pts(v) > S.pts(best[b])) ? i : b, -1);
  const label = (d, i) => `${wd(d, { weekday: 'long', day: 'numeric', month: 'long' })}, bester Wert ${best[i] == null ? 'keiner' : S.stars(best[i]) + (S.stars(best[i]) === 1 ? ' Stern' : ' Sterne')}`;
  return `<header class="hero">${peaks(best, st.day, !top || top.r.raw.sunH >= 0.4 * top.r.raw.hours)}
    <div class="sky"><div class="top"><b>${wd(days[st.day], { weekday: 'long', day: 'numeric', month: 'long' })}</b><button class="round ${st.busy ? 'busy' : ''}" data-act="reload" aria-label="${st.busy ? 'Lädt' : 'Aktualisieren'}" ${st.busy ? 'disabled' : ''}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/></svg></button></div>
    <h1>${head}</h1><p>${near.length ? trust(st.day, top?.r.raw.unsure) : 'Erhöhe unten die Anfahrt.'}</p></div>
    <div class="days">${days.map((d, i) => `<button data-day="${i}" aria-pressed="${i === st.day}" aria-label="${label(d, i)}"><b>${i ? wd(d, { weekday: 'short' }) : 'Heute'}</b><span>${best[i] == null ? '–' : S.stars(best[i]) + ' ★'}</span></button>`).join('')}</div></header>
  ${st.err.map(e => `<p class="msg">${esc(e)}</p>`).join('')}
  ${bi >= 0 ? `<p class="mute">Bester Tag ab morgen: ${wd(days[bi], { weekday: 'long' })}</p>` : ''}
  ${st.start ? '' : '<p class="msg">Für die Fahrzeit fehlt noch dein Startort. <button class="txt" data-go="set">Startort eintragen</button></p>'}
  ${hasTimes ? `<div class="filter" role="group" aria-label="Anfahrt höchstens"><span>Anfahrt bis</span>${[2, 3, 4, 5, 0].map(h => `<button data-maxh="${h}" aria-pressed="${h === lim}">${h ? h + ' h' : 'Alle'}</button>`).join('')}</div>` : ''}
  ${list.map(card).join('')}
  ${away ? `<p class="mute">${away} ${away === 1 ? 'Gebiet' : 'Gebiete'} mit mehr als ${lim} h Anfahrt ausgeblendet.</p>` : ''}
  <p class="mute">Offene Pisten sind eine Prognose aus letzter Meldung, Verlauf und Wetter.${st.wx ? ` Wetter von ${when(st.wx.at)}.` : ''}</p>${credits()}`;
}
const nick = n => n.length > 20 ? n.split(' ')[0] : n; // lange Namen in der Überschrift kürzen
// Kennzahlen der Übersicht: Sonnenstunden, gemeldete Schneehöhe Tal/Berg, mittlere Temperatur auf 2.000 m zur Skizeit
const ICON = { sun: '<circle cx="12" cy="12" r="5" fill="currentColor"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 3.5l3 3 3-3M9 20.5l3-3 3 3"/>' };
const icon = k => `<svg class="${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
function facts(f, r, rs) {
  const x = st.fx?.data[f.key]?.t, t = x ? Forecast.mean(x, days[st.day], st.cfg.skiFrom, st.cfg.skiTo) : null;
  const far = sunRange(f, r, days[st.day]); // Wettermodelle uneinig
  const sun = r.c.wetter == null ? '–' : Math.round(r.raw.sunH), v = rs.valleyCm ?? '–', b = rs.depthCm ?? '–', deg = t == null ? '–' : String(Math.round(t) || 0).replace('-', '−');
  return `<span class="facts"><span role="img" class="alt" aria-label="Skigebiet von ${f.bottom} bis ${f.top} Meter${f.guess ? ', geschätzt' : ''}">${alt(f)}</span><span role="img" aria-label="${sun} Stunden Sonne${far ? ', unsicher' : ''}">${icon('sun')}${sun} h${far ? ' ?' : ''}</span><span role="img" aria-label="Schneehöhe Tal ${v}, Berg ${b} Zentimeter">${icon('snow')}${v}/${b} cm</span><span>${deg} °C auf 2.000 m</span></span>`;
}
const alt = f => `${f.guess ? 'ca. ' : ''}${f.bottom.toLocaleString('de-DE')}–${f.top.toLocaleString('de-DE')} m`;
// Zugeklappt: Punkte, Sterne, kurzer Kommentar, Kennzahlen. Aufgeklappt: Kommentar, Einzelwerte, Anfahrt, Skipass
function card({ f, r, rs, days: all }) {
  if (!r) return `<div class="card pad"><h3>${esc(f.name)}</h3><small>${st.busy ? 'Wird geladen …' : 'Keine Wetterdaten'}</small></div>`;
  const open = st.open === f.key;
  return `<div class="card res"><button class="sum" data-tog="${esc(f.key)}" aria-expanded="${open}"><span class="name"><h3>${esc(f.name)}</h3>${r.closed ? '' : `<span class="rate">${starHtml(r.stars)}<small>${S.pts(r.points)}</small></span>`}</span><small>${esc(Notes.short(r, rs))}</small>${facts(f, r, rs)}</button>${open ? cardBody(f, r, rs, all[0]) : ''}</div>`;
}
// Zusatzinfo ohne Einfluss auf die Bewertung
function blueInfo(f) {
  const b = st.reports[f.key]?.blue; if (!b) return null;
  const p = S.pts(b.pct), n = Blue.stars(p), w = Blue.WIDTH[f.key];
  return { stars: starHtml(n).replace('class="stars"', 'class="stars blue"'), text: `${p} % ${b.by === 'km' ? 'der Pistenkilometer' : 'der Pisten (nach Anzahl)'}${b.km != null ? `, rund ${b.km < 10 ? S.fmt(b.km) : Math.round(b.km)} km` : ''}`, width: w ? `im Mittel ca. ${w} m breit` : null };
}
function cardBody(f, r, rs, t) {
  const bl = blueInfo(f);
  const p = P.price(f, days[st.day]), dt = driveText(f), m = dt && dt.match(/^(.*) \((.*)\)$/);
  const hint = sunHint(f, r, days[st.day]);
  return `<div class="body"><p>${esc(Notes.long(r, rs, st.day === 0))}</p>${hint ? `<p class="mute">${hint}</p>` : ''}
    ${r.ko.map(k => `<div class="ko">${esc(k.text)} – höchstens ${k.stars} ${k.stars === 1 ? 'Stern' : 'Sterne'}</div>`).join('')}${r.raw.gaps.length ? `<div class="ko">Daten unvollständig: ${esc(r.raw.gaps.join(', '))}</div>` : ''}
    <div class="vals">${Object.keys(CRIT).map(k => { const v = r.c[k] == null ? null : S.pts(r.c[k]); return `<div><b>${k === 'wetter' ? 'Wetter' : CRIT[k]}</b><i>${v == null ? '' : `<i class="${v >= 60 ? 'a' : v >= 40 ? 'b' : 'c'}" style="width:${v}%"></i>`}</i><b>${v == null ? '–' : v}</b></div>`; }).join('')}</div>
    <div class="tiles"><div><small>Anfahrt</small><b>${m ? m[1] : st.start ? 'unbekannt' : 'Startort fehlt'}</b><small>${m ? m[2] + ', ohne Stau' : ''}</small></div>
    <div><small>Skipass</small><b>${p.known ? money(p, 'a') : 'nicht hinterlegt'}</b><small>${p.known ? `Kind 9: ${money(p, 'k9')}<br>Kind 6: ${money(p, 'k6')}` : ''}</small></div>
    <div class="wide"><small>Blaue Pisten (zählt nicht zur Bewertung)</small>${bl ? `${bl.stars}<small>${bl.text}${bl.width ? '<br>' + bl.width : ''}</small>` : '<b>nicht bekannt</b>'}</div></div>
    ${st.day && t && !t.closed ? `<p class="mute">Zum Vergleich heute: ${S.pts(t.points)} Punkte</p>` : ''}
    <button class="pri" data-open="${esc(f.key)}">Alle Details</button></div>`;
}
// Schneerechnung zum Nachvollziehen, z. B. „80 − 14 Regen − 12 Wärme = 54 Punkte“
function snowSum(r) {
  const p = r.raw.snowPart, N = { rain: 'Regen', warm: 'Wärme', fresh: 'Neuschnee', loose: 'nicht gewalzt', depth: 'wenig Schnee', report: (r.raw.report?.good ? 'Pulver gemeldet' : `${r.raw.report?.most}${r.raw.report?.word} gemeldet`) + (r.raw.report?.name ? ` (nur ${r.raw.report.name})` : '') };
  const l = Object.keys(N).filter(k => p[k]).map(k => `${p[k] < 0 ? '−' : '+'} ${Math.abs(p[k])} ${N[k]}`), sum = 80 + Object.values(p).reduce((a, b) => a + b, 0);
  return l.length ? `Rechnung: 80 ${l.join(' ')} = ${sum < 10 ? 'unter 10, gewertet als 10' : Math.min(100, sum)} Punkte.` : 'Rechnung: 80 Punkte, nichts abzuziehen.';
}
// Herkunft und Zeit der Schneemeldung. Eine eigene Uhrzeit für den Schnee gibt es nicht, es ist die des Pistenberichts
function snowSource(f, r) {
  const rep = st.reports[f.key]; if (!r.raw.report || !rep) return '';
  const l = localOf(rep), one = x => `${x.name || 'Das Gebiet'} meldet ${x.y.good ? 'Pulver' : x.y.most + x.y.word + 'en Schnee'} (Bericht vom ${when(x.at)}${x.name ? `, ${Math.round(x.part * 100)} % der Pistenkilometer` : ''}).`;
  const on = l.map(x => ({ ...x, y: S.dayDiff(dayOf(x.at), days[0]) <= 1 ? S.snowReport(x.type, x.text) : null })), no = on.filter(x => !x.y && x.name);
  return ' ' + on.filter(x => x.y).map(one).join(' ') + (no.length ? ` Für ${no.map(x => x.name).join(' und ')} liegt keine eindeutige Meldung vor, dort zählt nur die Rechnung.` : '');
}
const cut = w => { const l = [[w.windLoss, 'starker Wind'], [w.coldLoss, 'große Kälte']].filter(x => Math.round(x[0]) >= 1).map(x => `${x[1]} ${Math.round(x[0])}`); return l.length ? ` Abzug in Punkten: ${l.join(', ')}.` : ''; };
function reasons(f, r, rs) {
  const w = r.raw, km = x => S.fmt(x);
  return {
    piste: r.c.piste == null ? `Nicht bewertet: ${rs.from}.` : st.day === 0 ? `${Notes.reported(rs)} ${w.isForecast ? `Die Meldung ist nicht von heute. Für die Punkte rechnet die App mit ${S.pts(w.share * 100)} % offenen Pisten.` : `Für die Punkte zählt der offene Anteil: ${S.pts(w.share * 100)} %, ab 80 % gibt es volle Punkte.`} ${whyClosed(rs)?.text || ''}` : `${w.isForecast ? 'Erwartet: ' : ''}${S.pts(w.share * 100)} % offen${w.km != null ? `, rund ${w.km < 10 ? km(w.km) : Math.round(w.km)} von ${km(rs.totalKm)} km` : ''}. ${w.isForecast ? `Zuletzt gemeldet: ${S.pts(rs.opening.cur * 100)} %. ` : ''}${rs.from}. ${whyClosed(rs)?.text || ''}${w.early ? ' Auch davor war wenig offen, vermutlich fehlt Schnee oder die Saison beginnt erst.' : ''}${w.unsure ? ` Wie schnell wieder geöffnet wird, ist unsicher.${rs.opening.aval >= 4 ? ` Wegen Lawinenstufe ${rs.opening.aval} rechnet die App mit einem Tag Verzögerung.` : ''}` : ''}`,
    schnee: r.c.schnee == null ? 'Nicht bewertet: Wetterdaten fehlen.' : `${w.zone.low === w.zone.high && w.zone.mid === w.zone.low ? 'Voraussichtlich ' + w.zone.mid : `Unten ${w.zone.low}, Mitte ${w.zone.mid}, oben ${w.zone.high}`}. ${snowSum(r)}${snowSource(f, r)}${rs.depthCm != null ? ` Schneehöhe ${rs.valleyCm != null ? `Tal ${rs.valleyCm} cm, ` : ''}Berg ${rs.depthCm} cm${rs.depthSrc ? ` (${rs.depthSrc})` : ''}.` : ''}`,
    wetter: r.c.wetter == null ? 'Nicht bewertet: Wetterdaten fehlen.' : `${Notes.sky(w, st.cfg.skiFrom)} ${Math.round(w.temp)} °C auf Pistenmitte, Böen bis ${Math.round(w.gust)} km/h am Berg.${cut(w)}${st.wx.sun?.[f.key] ? '' : ' Die Sonne stammt nur aus einem Wettermodell und ist deshalb unsicherer.'}`
  };
}
function weatherDetail(f, r, rs) {
  const x = st.fx?.data[f.key], day = days[st.day], c = st.cfg, w = r.raw, F = window.Forecast, dm = (d, o = {}) => wd(d, { day: 'numeric', month: 'numeric', ...o });
  const t = x && F.span(x.t, day, c.skiFrom, c.skiTo), z = x && F.span(x.zero, day, c.skiFrom, c.skiTo), s = x && F.lastSnow(x.snow, day, c.skiTo);
  const m = v => (Math.round(v / 50) * 50).toLocaleString('de-DE'), deg = v => String(Math.round(v) || 0).replace('-', '−');
  const two = (a, u, g) => !a ? 'unbekannt' : g(a[0]) === g(a[1]) ? `${g(a[0])} ${u}` : `${g(a[0])} bis ${g(a[1])} ${u}`;
  const snow = !x ? 'unbekannt' : !s ? 'keiner in den letzten 14 Tagen' : `${s.start === s.end ? dm(s.end) : `${dm(s.start)} bis ${dm(s.end)}`}, ca. ${Math.round(s.cm)} cm`;
  const part = s && s.end >= days[0] ? (s.start > days[0] ? ' Der Schneefall ist vorhergesagt.' : ' Der Schneefall ist teilweise vorhergesagt.') : '';
  // Gemeldeter Schneefall: jüngste Angabe der Orte, mit Hinweis, wenn die Wetterdaten sie nicht bestätigen
  const rp = st.reports[f.key], sn = (rp ? localOf(rp) : []).filter(y => /^\d{4}-\d\d-\d\d$/.test(y.snowed || '')).sort((a, b) => a.snowed < b.snowed ? 1 : -1)[0], cm = sn && x ? F.daySnow(x.snow, sn.snowed) : null;
  const rep = !sn ? 'keine Angabe' : `${dm(sn.snowed)}${sn.name ? ` (${sn.name})` : ''}, Menge unbekannt`;
  const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
  return `<h2>Wettervorhersage</h2><div class="wxd">${row('Temperatur auf 2.000 m', two(t, '°C', deg))}${row('Sonne', r.c.wetter == null ? 'unbekannt' : `${S.fmt(w.sunH)} von ${c.skiTo - c.skiFrom} h`)}${row('Böen am Berg', w.gust == null ? 'unbekannt' : `bis ${Math.round(w.gust)} km/h`)}${row('Nullgradgrenze', two(z, 'm', m))}${row('Schneefall berechnet', snow)}${row('Schneefall gemeldet', rep)}</div>
  ${sunHint(f, r, day) ? `<p class="msg">${sunHint(f, r, day)} Bewertet wird mit ${S.fmt(w.sunH)} h.</p>` : ''}
  <p class="mute">Zur Skizeit von ${c.skiFrom} bis ${c.skiTo} Uhr. Schneemenge berechnet für ${heights(f)[1].toLocaleString('de-DE')} m, nicht gemessen.${part}${cm != null && cm < F.MIN ? ` Für den ${dm(sn.snowed)} ergeben die Wetterdaten weniger als 1 cm, deshalb weichen die beiden Angaben ab.` : ''}</p>`;
}
function tripDetail(f) {
  const p = P.price(f, days[st.day]), dt = driveText(f), g = goal(f);
  return `<h2>Anfahrt und Skipass</h2><div class="trip big"><div><span>Fahrzeit${st.start ? ' ab ' + esc(st.start.name) : ''}</span><span>${dt || (st.start ? 'unbekannt' : 'Startort fehlt')}</span></div>
    <div><span>Erwachsener</span><span>${money(p, 'a')}</span></div><div><span>Kind 9</span><span>${money(p, 'k9')}</span></div><div><span>Kind 6</span><span>${money(p, 'k6')}</span></div></div>
  <p class="mute">${dt ? `Einfache Strecke${g.place ? ' bis ' + esc(g.place) : ''}, ohne Stau, Pausen und Maut.${g.place || f.key.startsWith('x/') ? '' : ' Der Talort ist nicht bekannt, die Zeit kann deshalb falsch sein.'} ` : ''}${p.known ? 'Tageskarte' + (p.own ? ' mit deinen eigenen Preisen. ' : `, geprüft am ${p.checked}. `) : 'Für diesen Tag ist kein Preis hinterlegt. '}${p.notes.map(esc).join(' ')}${p.ca.length ? ' „ca.“ heißt: abgeleitet, nicht direkt belegt.' : ''} Ändern kannst du die Preise unter „Favoriten“.</p>
  <div class="links">${extLink(`https://www.google.com/maps/dir/?api=1&destination=${g.lat},${g.lon}&travelmode=driving`, 'Route mit Verkehr (Google Maps)')}${p.url ? extLink(p.url, 'Aktuelle Skipasspreise') : ''}</div>`;
}
function blueDetail(f) {
  const b = blueInfo(f);
  return `<h2>Blaue Pisten</h2>${b ? `<div class="row">${b.stars}<span>${b.text}</span></div>` : ''}
  <p class="mute">${b ? `${b.width ? `Blaue Pisten sind ${b.width}, gemessen an den Flächen in OpenStreetMap.` : 'Die Breite der Pisten ist nicht bekannt.'} Skirouten sind nicht mitgezählt. Kinderland, Skischule und Übungslifte sind nicht berücksichtigt.` : 'Für dieses Gebiet ist nicht bekannt, welche Pisten blau sind.'} Nur zur Information, zählt nicht zur Bewertung.</p>`;
}
// Offizielle Pistenpläne, falls hinterlegt (prices.js), sonst eine Suche
const extLink = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
function planLink(f) {
  return (P.find(f)?.plan || [['https://www.google.com/search?q=' + encodeURIComponent(f.name + ' Pistenplan'), 'Pistenplan suchen']]).map(x => extLink(...x)).join('');
}
// Wetterberichte: meteoblue für die Pistenmitte, MeteoSchweiz für den Talort (nur Schweiz)
function weatherLinks(f) {
  const ms = P.find(f)?.ms, c = (v, a, b) => Math.abs(v).toFixed(3) + (v < 0 ? b : a);
  return `<div class="links">${extLink(`https://www.meteoblue.com/de/wetter/woche/${c(Number(f.lat), 'N', 'S')}${c(Number(f.lon), 'E', 'W')}${Math.round(heights(f)[1])}_Europe%2FBerlin`, 'meteoblue (Berg)')}${ms ? extLink(`https://www.meteoschweiz.admin.ch/lokalprognose/${ms}.html`, 'MeteoSchweiz (Talort)') : ''}</div>`;
}
function openDetail(key, keep) {
  const f = st.favs.find(x => x.key === key); if (!f) return;
  const e = evaluate(f), r = e.days[st.day], rep = st.reports[key]; if (!r) return;
  const why = reasons(f, r, e.rs), sumW = Object.keys(CRIT).reduce((s, k) => s + (r.c[k] == null ? 0 : st.cfg.weights[k]), 0);
  const site = /^https?:\/\//.test(rep?.website || '') ? rep.website : null;
  $('#dlg').innerHTML = `<div class="top"><div><h1>${esc(f.name)}</h1><p class="mute">${wd(days[st.day], { weekday: 'long', day: 'numeric', month: 'long' })} · Pisten meist ${heights(f)[0]}–${heights(f)[2]} m</p></div><button data-act="close">Schließen</button></div>
  <div class="mini">${e.days.map((x, i) => `<button data-dday="${i}" data-key="${esc(key)}" class="${i === st.day ? 'on' : ''}" aria-pressed="${i === st.day}">${i ? wd(days[i], { weekday: 'short' }) : 'Heute'}<b>${!x || x.closed ? '–' : x.stars + '★'}</b></button>`).join('')}</div>
  ${r.closed ? `<p class="msg">Zuletzt als geschlossen gemeldet (${esc(e.rs.from)}). Die Werte unten zeigen nur, wie die Bedingungen wären.</p>` : `<div class="row"><div class="pts">${S.pts(r.points)}</div>${starHtml(r.stars)}${r.ko.length && r.rawTotal > r.points + .5 ? `<small>mit bekanntem Stand ${S.pts(r.rawTotal)}</small>` : ''}</div>${r.ko.map(k => `<div class="ko">${esc(k.text)} – höchstens ${k.stars} ${k.stars === 1 ? 'Stern' : 'Sterne'}</div>`).join('')}`}
  ${r.raw.gaps.length ? `<div class="ko">Daten unvollständig: ${esc(r.raw.gaps.join(', '))}. Größere Lücken werden nicht bewertet, einzelne Stunden überbrückt.</div>` : ''}
  ${weatherDetail(f, r, e.rs)}
  ${weatherLinks(f)}
  <p class="mute">Wetter von ${when(st.wx.at)}${r.raw.gaps.length ? '' : ', vollständig'}.</p>
  <div style="margin-top:12px">${Object.keys(CRIT).map(k => `<div class="det"><div class="row"><h3>${CRIT[k]} <small>${r.c[k] == null || !sumW ? '' : Math.round(st.cfg.weights[k] / sumW * 100) + ' %'}</small></h3>${r.c[k] == null ? '' : `<span><b>${S.pts(r.c[k])}</b> ${starHtml(S.stars(r.c[k]))}</span>`}</div>${r.c[k] == null ? '' : `<div class="bar"><b style="width:${Math.round(r.c[k])}%"></b></div>`}<p class="mute">${esc(why[k])}</p></div>`).join('')}</div>
  <button class="txt" data-go="krit">Wann gibt es wie viele Sterne?</button>
  ${rep?.aval ? `<p>Lawinenwarnstufe abseits der Piste: <b>${Number(rep.aval)}</b> von 5</p>` : ''}
  ${blueDetail(f)}
  ${tripDetail(f)}
  <h2>Pistenstand selbst eintragen</h2><p class="mute">Gilt 48 Stunden und ersetzt die Meldung.</p>
  <div class="two"><label>Betrieb<select id="mS"><option value="open">Geöffnet</option><option value="closed">Geschlossen</option></select></label><label>Offene km<input id="mK" type="number" inputmode="decimal" min="0" step="0.1" value="${f.manual?.openKm ?? ''}"></label></div>
  <div class="chips"><button class="pri" data-man="${esc(key)}">Pistenstand speichern</button>${f.manual ? `<button data-manx="${esc(key)}">Eintrag löschen</button>` : ''}</div>
  <div class="links">${site ? `<a href="${esc(site)}" target="_blank" rel="noopener noreferrer">Website des Gebiets</a>` : ''}${planLink(f)}<a href="https://www.google.com/search?q=${encodeURIComponent(f.name + ' Skigebiet Webcam')}" target="_blank" rel="noopener noreferrer">Webcams suchen</a></div>
  ${rep?.src?.length ? `<p class="mute">Quellen: ${[...rep.src, st.depths?.data[key]?.url || ''].filter(u => /^https?:/.test(u)).map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(new URL(u).hostname)}</a>`).join(', ')}</p>` : ''}`;
  if (f.manual) $('#mS').value = f.manual.status;
  if (!$('#dlg').open) $('#dlg').showModal();
  if (keep) $(`#dlg [data-dday="${st.day}"]`)?.focus({ preventScroll: true }); else $('#dlg').scrollTop = 0;
}
const allResorts = () => [...EXTRA.map(x => ({ ...x, country: 'de', extra: true, find: norm(x.name + ' ' + x.region + ' schwarzwald') })), ...(st.index || [])];
const NAMES = { 'de/feldberg': 'Feldberg', 'de/unterstmatt': 'Unterstmatt', 'de/todtnauberg': 'Todtnauberg', 'fr/la-bresse-hohneck': 'La Bresse', 'at/ski-arlberg': 'Ski Arlberg' };
function quick() {
  const q = QUICK.filter(k => !st.favs.some(f => f.key === k));
  return q.length ? `<div class="chips">${q.map(k => `<button data-add="${k}">+ ${NAMES[k] || EXTRA.find(x => x.key === k).name}</button>`).join('')}</div>` : '';
}
// Favoriten ohne hinterlegten oder eigenen Preis: fertiger Auftrag zum Kopieren, die Preise kommen danach in prices.js
const noPrice = () => st.favs.filter(f => !P.find(f) && !f.price);
const priceTask = () => `Skitag-App (Repo skitag): Bitte recherchiere die aktuellen Skipasspreise dieser Skigebiete auf den offiziellen Seiten (Tageskarte für Erwachsener, Kind 9 und Kind 6, wenn möglich je Tag) und trage sie in prices.js ein:\n${noPrice().map(f => `- ${f.name}${f.region ? ', ' + f.region : ''} (${f.key})`).join('\n')}`;
function priceBox() {
  const l = noPrice(); if (!l.length) return '';
  return `<div class="card"><h3>Skipasspreis fehlt</h3><p>${l.map(f => esc(f.name)).join(', ')}</p><p class="mute">Kopiere den Auftrag und füge ihn bei Claude ein. Oder trage den Preis unter „Ändern“ selbst ein.</p><button class="pri" data-act="pricetask">Auftrag kopieren</button><div id="pT" role="status"></div></div>`;
}
function viewFav() {
  return `<h1>Favoriten</h1>${st.err.map(e => `<p class="msg">${esc(e)}</p>`).join('')}
  <label class="f"><span>Skigebiet suchen</span><input id="q" type="search" autocomplete="off" placeholder="Name, Ort oder Region" value="${esc(st.q)}"></label><div id="hits"></div>
  ${st.q ? '' : quick()}<h2>Deine Skigebiete</h2>
  ${st.favs.length ? st.favs.map(f => `<div class="card row"><div class="grow"><h3>${esc(f.name)}</h3><small>${f.bottom}–${f.top} m${f.guess ? ' (Höhe geschätzt)' : ''}</small></div><button data-edit="${esc(f.key)}">Ändern</button><button data-del="${esc(f.key)}" aria-label="${esc(f.name)} entfernen">Entfernen</button></div>`).join('') : '<p class="mute">Noch keine. Suche oben oder tippe auf einen Vorschlag.</p>'}
  ${priceBox()}<button data-act="new">Eigenes Gebiet anlegen</button>${credits()}`;
}
function showHits() {
  const box = $('#hits'); if (!box) return;
  const q = norm(st.q.trim());
  if (q.length < 2) { box.innerHTML = ''; return; }
  const words = q.split(/\s+/);
  const hits = allResorts().filter(r => words.every(w => r.find.includes(w))).sort((a, b) => norm(b.name).startsWith(q) - norm(a.name).startsWith(q)).slice(0, 12);
  box.innerHTML = (st.index ? '' : '<p class="mute">Liste wird geladen …</p>') + hits.map(r => {
    const has = st.favs.some(f => f.key === r.key);
    return `<div class="card row"><div class="grow"><h3>${esc(r.name)}</h3><small>${esc(r.region || '')} (${esc(r.country.toUpperCase())})${r.totalKm ? ' · ' + S.fmt(r.totalKm) + ' km' : ''}${r.extra || r.status === 'no_report' ? ' · ohne Pistenmeldung' : ''}</small></div><button ${has ? 'disabled' : ''} data-add="${esc(r.key)}">${has ? 'Dabei' : 'Hinzufügen'}</button></div>`;
  }).join('') + (st.index && !hits.length ? '<p class="mute">Nichts gefunden. Du kannst das Gebiet unten selbst anlegen.</p>' : '');
}
async function addFav(key) {
  if (st.favs.some(f => f.key === key)) return;
  const x = EXTRA.find(e => e.key === key);
  try {
    if (x) st.favs.push({ ...x });
    else {
      await loadIndex();
      const r = st.index.find(i => i.key === key); if (!r) throw 0;
      let d = null; try { d = Verbund.details(await Promise.all(Verbund.keys(key).map(k => getJson(LR + 'json/' + k + '.details.json')))); } catch { /* Höhen fehlen */ }
      const b = d?.bottom?.elevation_m, t = d?.top?.elevation_m, ok = b != null && t != null && t > b;
      let e = null;
      if (!ok) { try { e = (await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${r.lat}&longitude=${r.lon}`)).elevation[0]; } catch { e = 1200; } }
      if (st.favs.some(f => f.key === key)) return;
      st.favs.push({ key, name: r.name, region: r.region, lat: r.lat, lon: r.lon, bottom: Math.round(ok ? b : e), top: Math.round(ok ? t : e + 200), totalKm: r.totalKm, guess: !ok || undefined });
    }
    saveFavs(); refresh();
  } catch { st.err = ['Das Gebiet konnte nicht hinzugefügt werden. Prüfe die Verbindung und versuche es noch einmal.']; render(); }
}
function saveFavs() { if (!store.set('favs', st.favs)) st.err = ['Die Favoriten konnten auf diesem Gerät nicht gespeichert werden.']; }
function openEdit(key) {
  const f = key ? st.favs.find(x => x.key === key) : { name: '', lat: '', lon: '', bottom: '', top: '', totalKm: '' };
  const n = (id, l, v, step) => `<label>${l}<input id="${id}" type="number" inputmode="decimal" step="${step}" value="${v ?? ''}"></label>`;
  $('#dlg').innerHTML = `<div class="top"><h1>${key ? esc(f.name) : 'Eigenes Gebiet'}</h1><button data-act="close">Schließen</button></div>
  <label class="f"><span>Name</span><input id="eN" value="${esc(f.name)}"></label>${key ? '' : '<button data-act="geo">Lage zum Namen suchen</button>'}<p id="eM" class="mute" role="status"></p>
  <div class="two">${n('eLa', 'Breitengrad', f.lat, 'any')}${n('eLo', 'Längengrad', f.lon, 'any')}${n('eB', 'Tal (m)', f.bottom, 1)}${n('eT', 'Berg (m)', f.top, 1)}${n('eK', 'Pisten gesamt (km)', f.totalKm, 0.1)}</div>
  ${key ? `<h2>Eigene Skipasspreise (${P.curOf(f)})</h2><p class="mute">Leer lassen, um den hinterlegten Preis zu nutzen. 0 bedeutet frei.</p><div class="two">${n('pA', 'Erwachsener', f.price?.a, 0.5)}${n('p9', 'Kind 9', f.price?.k9, 0.5)}${n('p6', 'Kind 6', f.price?.k6, 0.5)}</div>` : ''}
  <div class="chips"><button class="pri" data-save="${esc(key || '')}">Speichern</button></div>`;
  $('#dlg').showModal();
}
function saveEdit(key) {
  const v = id => { const s = $(id).value.trim(); return s === '' ? null : Number(s.replace(',', '.')); };
  const o = { name: $('#eN').value.trim().slice(0, 60), lat: v('#eLa'), lon: v('#eLo'), bottom: v('#eB'), top: v('#eT'), totalKm: v('#eK') };
  if (!o.name || o.lat == null || o.lon == null || o.bottom == null || !(o.top > o.bottom) || Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) { $('#eM').textContent = 'Bitte Name, Lage und Höhen ausfüllen. Der Berg muss höher liegen als das Tal.'; return; }
  if (key) { const f = st.favs.find(x => x.key === key); if (f.bottom !== o.bottom || f.top !== o.top) { delete f.pist; f.own = true; } if (f.lat !== o.lat || f.lon !== o.lon) f.road = null; Object.assign(f, o); delete f.guess;
    const pr = { a: v('#pA'), k9: v('#p9'), k6: v('#p6') }; for (const k in pr) if (pr[k] == null || !(pr[k] >= 0)) delete pr[k];
    if (Object.keys(pr).length) f.price = pr; else delete f.price; } else st.favs.push({ key: 'x/' + Date.now(), ...o });
  saveFavs(); $('#dlg').close(); refresh();
}
const LEVELS = ['Egal', 'Etwas', 'Wichtig', 'Sehr wichtig'];
function setLevel(k, v) {
  const w = { ...st.cfg.weights, [k]: v }, sum = Object.values(w).reduce((a, b) => a + b, 0);
  $('#wM').textContent = sum ? '' : 'Mindestens ein Kriterium muss zählen.';
  if (!sum) return;
  st.cfg.weights = w; store.set('cfg', st.cfg);
  document.querySelectorAll('[data-lev]').forEach(b => b.setAttribute('aria-pressed', w[b.dataset.k] === +b.dataset.lev));
  for (const x in CRIT) $('#w-' + x).textContent = Math.round(w[x] / sum * 100) + ' %';
}
function viewSet() {
  const c = st.cfg, sum = Object.values(c.weights).reduce((a, b) => a + b, 0);
  const num = (p, l, v, min, max, step = 1) => `<label>${l}<input type="number" inputmode="decimal" data-cfg="${p}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`;
  return `<h1>Einstellungen</h1><p class="mute">Änderungen gelten sofort für das Ranking.</p><button data-go="krit">So wird bewertet: alle Kriterien</button>
  <h2>Startort für die Fahrzeit</h2><div class="card">${st.start ? `<div class="row"><div class="grow"><h3>${esc(st.start.name)}</h3><small>${esc(st.start.region)}</small></div><button data-act="startdel">Entfernen</button></div>`
    : `<label class="f"><span>Ort</span><input id="sO" type="search" autocomplete="off" placeholder="Nur der Ort, keine Straße"></label><button data-act="start">Ort suchen</button><p id="sM" class="mute" role="status"></p>${(st.hits || []).map((h, i) => `<button class="card" data-start="${i}"><h3>${esc(h.name)}</h3><small>${esc(h.region)}</small></button>`).join('')}`}
    <small>Der Ort bleibt auf diesem Gerät. Zur Berechnung geht nur seine ungefähre Lage an den Routendienst OSRM.</small></div>
  <h2>Gewichtung</h2><div class="card">${Object.keys(CRIT).map(k => `<div class="lev" role="group" aria-label="${CRIT[k]}"><span>${CRIT[k]}<small id="w-${k}">${sum ? Math.round(c.weights[k] / sum * 100) : 0} %</small></span><div>${LEVELS.map((l, i) => `<button data-lev="${i}" data-k="${k}" aria-pressed="${c.weights[k] === i}">${l}</button>`).join('')}</div></div>`).join('')}<p id="wM" class="mute" role="status"></p><small>Die Prozente zeigen, wie stark ein Kriterium im Vergleich zählt. Ein schwacher Wert zieht die Gesamtwertung stark nach unten, gute Werte gleichen ihn nicht aus.</small></div>
  <h2>Skitag</h2><div class="card two">${num('skiFrom', 'Von (Uhr)', c.skiFrom, 6, 14)}${num('skiTo', 'Bis (Uhr)', c.skiTo, 10, 22)}</div>
  <button data-act="reset">Standardwerte wiederherstellen</button>${credits()}`;
}
function setCfg(el) {
  const path = el.dataset.cfg.split('.'); let o = st.cfg;
  while (path.length > 1) o = o[path.shift()];
  let v = el.type === 'checkbox' ? el.checked : Number(el.value);
  if (el.type === 'number') {
    if (el.value === '' || !isFinite(v)) { el.value = o[path[0]]; return; }
    v = Math.max(+el.min, Math.min(+el.max, v)); el.value = v;
  }
  o[path[0]] = v;
  if (st.cfg.skiTo <= st.cfg.skiFrom) { st.cfg.skiTo = st.cfg.skiFrom + 1; const t = $('[data-cfg=skiTo]'); if (t) t.value = st.cfg.skiTo; }
  store.set('cfg', st.cfg);
}
const credits = () => `<p class="mute">Daten: <a href="https://liftradar.eu" target="_blank" rel="noopener noreferrer">LiftRadar</a> (CC BY 4.0), <a href="https://open-meteo.com" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0), Fahrzeit: <a href="https://project-osrm.org" target="_blank" rel="noopener noreferrer">OSRM</a>, Höhen: OpenSkiData, © OpenStreetMap-Mitwirkende (ODbL). Ohne Gewähr, vor der Abfahrt beim Skigebiet prüfen.</p>`;

/* ---------- Bedienung ---------- */
function go(tab) { st.tab = tab; render(); scrollTo(0, 0); if (tab === 'fav') loadIndex().then(showHits, () => { const b = $('#hits'); if (b) b.innerHTML = '<p class="msg">Die Gebietsliste ist gerade nicht erreichbar.</p>'; }); }
document.addEventListener('click', async ev => {
  if (ev.target === $('#dlg')) return $('#dlg').close();
  const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.tab) go(d.tab);
  else if (d.go) { if ($('#dlg').open) $('#dlg').close(); go(d.go); }
  else if (d.lev) setLevel(d.k, +d.lev);
  else if (d.day) { st.day = +d.day; render(); }
  else if (d.maxh) { st.maxH = +d.maxh; store.set('maxH', st.maxH); render(); $(`[data-maxh="${d.maxh}"]`)?.focus({ preventScroll: true }); }
  else if (d.tog) { st.open = st.open === d.tog ? null : d.tog; render(); [...document.querySelectorAll('[data-tog]')].find(x => x.dataset.tog === d.tog)?.focus({ preventScroll: true }); }
  else if (d.dday) { st.day = +d.dday; render(); openDetail(d.key, true); }
  else if (d.open) openDetail(d.open);
  else if (d.add) { b.disabled = true; b.textContent = 'Wird hinzugefügt …'; addFav(d.add); }
  else if (d.del) { if (b.dataset.sure) { st.favs = st.favs.filter(f => f.key !== d.del); delete st.reports[d.del]; saveFavs(); store.set('reports', st.reports); render(); } else { b.dataset.sure = 1; b.textContent = 'Wirklich?'; } }
  else if (d.edit) openEdit(d.edit);
  else if ('save' in d) saveEdit(d.save);
  else if (d.man) {
    const s = $('#mS').value, k = $('#mK').value, f = st.favs.find(x => x.key === d.man);
    if (s === 'open' && (k === '' || !f.totalKm)) { $('#mK').focus(); $('#mK').placeholder = f.totalKm ? 'Bitte eintragen' : 'Erst Pisten gesamt angeben'; return; }
    f.manual = { at: Date.now(), status: s, openKm: s === 'open' ? Math.max(0, Math.min(+k, f.totalKm)) : null };
    saveFavs(); render(); openDetail(d.man);
  }
  else if (d.manx) { delete st.favs.find(x => x.key === d.manx).manual; saveFavs(); render(); openDetail(d.manx); }
  else if (d.act === 'reload') refresh(true);
  else if (d.act === 'close') $('#dlg').close();
  else if (d.act === 'pricetask') {
    try { await navigator.clipboard.writeText(priceTask()); $('#pT').textContent = 'Kopiert. Jetzt bei Claude einfügen.'; }
    catch { $('#pT').innerHTML = `<p>Kopieren hat nicht geklappt. Bitte den Text markieren:</p><textarea readonly rows="6">${esc(priceTask())}</textarea>`; }
  }
  else if (d.act === 'new') openEdit(null);
  else if (d.act === 'reset') { st.cfg = clone(S.DEFAULTS); store.set('cfg', st.cfg); render(); }
  else if (d.start) { st.start = st.hits[+d.start]; st.hits = null; store.set('start', st.start); render(); refresh(); }
  else if (d.act === 'startdel') { st.start = st.drive = null; store.set('start', null); store.set('drive', null); render(); }
  else if (d.act === 'start') {
    const n = $('#sO').value.trim(); if (!n) return $('#sO').focus();
    $('#sM').textContent = 'Suche läuft …';
    try {
      const l = (await getJson('https://geocoding-api.open-meteo.com/v1/search?count=5&language=de&name=' + encodeURIComponent(n))).results || [];
      st.hits = l.map(x => ({ name: x.name, region: [x.admin3, x.admin1, x.country].filter(Boolean).join(', '), lat: +x.latitude.toFixed(3), lon: +x.longitude.toFixed(3) }));
      render(); $('#sO').value = n; $('#sM').textContent = l.length ? 'Tippe auf deinen Ort:' : 'Nicht gefunden. Versuche den nächsten größeren Ort.';
    } catch { $('#sM').textContent = 'Die Suche ist gerade nicht erreichbar.'; }
  }
  else if (d.act === 'geo') {
    const n = $('#eN').value.trim(); if (!n) return $('#eN').focus();
    $('#eM').textContent = 'Suche läuft …';
    try {
      const r = (await getJson('https://geocoding-api.open-meteo.com/v1/search?count=1&language=de&name=' + encodeURIComponent(n))).results?.[0];
      if (!r) { $('#eM').textContent = 'Nicht gefunden. Versuche den nächsten Ort.'; return; }
      $('#eLa').value = r.latitude; $('#eLo').value = r.longitude; $('#eM').textContent = `Gefunden: ${r.name}, ${r.admin1 || r.country || ''}. Bitte die Höhen ergänzen.`;
    } catch { $('#eM').textContent = 'Die Suche ist gerade nicht erreichbar.'; }
  }
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'q') { st.q = ev.target.value; showHits(); }
  else if (ev.target.type === 'range' && ev.target.dataset.cfg) setCfg(ev.target);
});
document.addEventListener('change', ev => { if (ev.target.dataset.cfg && ev.target.type !== 'range') setCfg(ev.target); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#dlg').open && st.tab === 'rang') refresh(); });
calcDays(); render(); refresh();
