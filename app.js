'use strict';
const S = window.Score, $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LR = 'https://liftradar.eu/', HOUR = 3600e3;
const CRIT = { piste: 'Pisten', schnee: 'Schnee', wetter: 'Sicht & Wetter', wind: 'Wind' };

/* ---------- Speicher (nur auf diesem Gerät) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('skitag.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('skitag.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};
const clone = o => JSON.parse(JSON.stringify(o));
function mergeCfg(saved) {
  const c = clone(S.DEFAULTS);
  if (!saved) return c;
  Object.assign(c.weights, saved.weights);
  for (const k of ['skiFrom', 'skiTo', 'fullKm']) if (saved[k] != null) c[k] = saved[k];
  for (const k in c.ko) Object.assign(c.ko[k], saved.ko && saved.ko[k]);
  return c;
}

/* Gebiete, die LiftRadar nicht führt (Höhen und km: Richtwerte aus Skigebiets-Verzeichnissen) */
const EXTRA = [
  { key: 'x/seibelseckle', name: 'Seibelseckle', region: 'Baden-Württemberg', lat: 48.594, lon: 8.222, bottom: 950, top: 1060, totalKm: 0.5 },
  { key: 'x/mehliskopf', name: 'Mehliskopf', region: 'Baden-Württemberg', lat: 48.6486, lon: 8.2409, bottom: 825, top: 1008, totalKm: 1.5 },
  { key: 'x/ruhestein', name: 'Ruhestein', region: 'Baden-Württemberg', lat: 48.5623, lon: 8.2234, bottom: 915, top: 1014, totalKm: 1 }
];
const QUICK = ['de/feldberg', 'x/seibelseckle', 'x/mehliskopf', 'de/unterstmatt', 'de/todtnauberg', 'fr/la-bresse-hohneck', 'at/ski-arlberg'];

const st = { tab: 'rang', day: 0, favs: store.get('favs', []), cfg: mergeCfg(store.get('cfg')), index: null, indexAt: null,
  reports: store.get('reports', {}), wx: store.get('wx', null), err: [], busy: false, q: '' };
let days = [];

/* ---------- Datum: immer mitteleuropäische Zeit ---------- */
const ymd = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
const hourNow = () => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
function calcDays() {
  const [y, m, d] = ymd(new Date()).split('-').map(Number);
  days = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d + 1 + i)).toISOString().slice(0, 10));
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
    st.index = j.resorts.map(r => ({ key: r.country + '/' + r.id, name: r.name, region: r.region, country: r.country,
      lat: r.location?.lat, lon: r.location?.lon, status: r.status, totalKm: r.slopes?.total_km,
      find: norm([r.name, r.region, ...(r.aliases || [])].join(' ')) })).filter(r => r.lat != null);
    st.indexAt = Date.now();
  }).finally(() => { indexJob = null; });
}
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

async function loadReport(f) {
  const old = st.reports[f.key];
  if (f.key.startsWith('x/') || (old && Date.now() - old.at < HOUR)) return;
  const r = await getJson(LR + 'json/' + f.key + '.json');
  st.reports[f.key] = { at: Date.now(), status: r.status, seen: r.lifts_updated_at || r.status_from || r.fetched_at, website: r.website,
    openKm: r.slopes?.open_km, totalKm: r.slopes?.total_km, est: r.slopes?.open_km_estimated,
    sOpen: r.slopes?.open, sTotal: r.slopes?.total, lOpen: r.lifts?.open, lTotal: r.lifts?.total,
    depth: r.snow?.mountain_cm, valley: r.snow?.valley_cm, cond: r.snow?.condition_type, condText: r.snow?.condition, aval: r.avalanche?.danger_level,
    src: (r.source_details?.conditions || []).filter(x => x.attribution_required !== false).map(x => x.url) };
}
async function loadWeather(force) {
  const sig = st.favs.map(f => [f.key, f.lat, f.lon, f.bottom, f.top].join()).join('|');
  if (!force && st.wx && st.wx.sig === sig && Date.now() - st.wx.at < HOUR) return;
  const pts = st.favs.flatMap(f => [{ ...f, e: Math.round((f.bottom + f.top) / 2) }, { ...f, e: f.top }]);
  const data = {};
  for (let i = 0; i < pts.length; i += 40) {
    const p = pts.slice(i, i + 40);
    const j = await getJson('https://api.open-meteo.com/v1/forecast?latitude=' + p.map(x => x.lat) + '&longitude=' + p.map(x => x.lon) +
      '&elevation=' + p.map(x => x.e) + '&hourly=temperature_2m,precipitation,wind_gusts_10m,visibility,sunshine_duration&past_days=3&forecast_days=8&timezone=Europe%2FBerlin');
    p.forEach((x, n) => { (data[x.key] ||= []).push(j[n].hourly); });
  }
  st.wx = { sig, at: Date.now(), data };
  store.set('wx', st.wx);
}
let again = false;
async function refresh(force) {
  if (st.busy) { again = true; return; }
  calcDays();
  if (!st.favs.length) return render();
  st.busy = true; st.err = []; render();
  if (force) for (const k in st.reports) st.reports[k].at = 0;
  const res = await Promise.allSettled([loadWeather(force), ...st.favs.map(loadReport)]);
  if (res[0].status === 'rejected') st.err.push('Das Wetter konnte nicht geladen werden' + (st.wx ? `. Du siehst den Stand von ${when(st.wx.at)}.` : '. Prüfe die Verbindung und tippe auf „Aktualisieren“.'));
  const bad = st.favs.filter((f, i) => res[i + 1]?.status === 'rejected').map(f => f.name);
  if (bad.length) st.err.push('Pistenstand nicht aktualisiert: ' + bad.join(', '));
  store.set('reports', st.reports);
  st.busy = false; render();
  if (again) { again = false; refresh(); }
}

/* ---------- Bewertung ---------- */
function resortState(f) {
  const r = st.reports[f.key], m = f.manual;
  if (m && Date.now() - m.at < 48 * HOUR) return { status: m.status, openKm: m.status === 'open' ? m.openKm : null, totalKm: f.totalKm,
    openShare: null, depthCm: r?.depth, cond: r?.cond, from: `von dir eingetragen, ${when(m.at)}` };
  // Meldungen, die älter als 3 Tage sind, zählen nicht mehr
  if (!r || r.status === 'no_report' || Date.now() - new Date(r.seen) > 72 * HOUR) return { status: 'unknown', from: 'keine aktuelle Meldung' };
  const share = r.sTotal && r.sOpen != null ? r.sOpen / r.sTotal : r.lTotal ? r.lOpen / r.lTotal : null;
  return { status: r.status, openKm: r.openKm, totalKm: r.totalKm ?? f.totalKm, openShare: share, depthCm: r.depth, cond: r.cond, est: r.est,
    from: `Meldung vom ${when(r.seen)}` };
}
function evaluate(f) {
  const h = st.wx?.data[f.key];
  if (!h) return { f, days: days.map(() => null) };
  const rs = resortState(f), nowKey = ymd(new Date()) + 'T' + String(hourNow()).padStart(2, '0') + ':00';
  const series = S.snowSeries(h[0], { cond: rs.cond, condAt: h[0].time.indexOf(nowKey) });
  return { f, rs, days: days.map(d => S.scoreDay(rs, h[0], h[1], d, st.cfg, series)) };
}

/* ---------- Bausteine ---------- */
const starHtml = n => `<span class="stars" role="img" aria-label="${n} von 5 Sternen">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;
const trust = i => i < 2 ? 'Verlässlichkeit hoch' : i < 4 ? 'Verlässlichkeit mittel' : 'Nur eine Tendenz';
function ridge(best) {
  const y = p => 90 - (p == null ? 0 : p) * 0.8, X = i => 50 + i * 100;
  let d = `M0 ${y((best[0] ?? 0) * .45)}`, back = 'M0 80';
  best.forEach((p, i) => {
    d += `L${X(i)} ${y(p)}`;
    const nx = best[i + 1];
    d += `L${X(i) + 50} ${nx === undefined ? y((p ?? 0) * .45) : y(Math.min(p ?? 0, nx ?? 0) * .55)}`;
    back += `L${X(i) - 18} ${y((p ?? 0) * .7) - 6}L${X(i) + 34} ${y((p ?? 0) * .35) - 4}`;
  });
  return `<svg viewBox="0 0 700 168" preserveAspectRatio="none" aria-hidden="true"><path d="${back}L700 98H0Z" fill="var(--ridge2)" opacity=".45"/><path d="${d}L700 98H0Z" fill="var(--ridge)"/></svg>`;
}

/* ---------- Ansichten ---------- */
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.dataset.tab === st.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('#app').innerHTML = st.tab === 'rang' ? viewRank() : st.tab === 'fav' ? viewFav() : viewSet();
  if (st.tab === 'fav') showHits();
}
function viewRank() {
  if (!st.favs.length) return `<h1>Wohin zum Skifahren?</h1><p>Wähle deine Skigebiete. Danach siehst du hier für die nächsten 7 Tage, wo es sich lohnt.</p>${quick()}<button class="pri" data-go="fav">Skigebiet suchen</button>`;
  const ev = st.favs.map(evaluate);
  const best = days.map((_, i) => { const v = ev.map(e => e.days[i]).filter(r => r && !r.closed).map(r => r.points); return v.length ? Math.max(...v) : null; });
  const list = S.rank(ev.map(e => ({ ...e, r: e.days[st.day] })));
  const top = list[0]?.r && !list[0].r.closed ? list[0] : null;
  const head = !st.wx ? (st.busy ? 'Daten werden geladen …' : 'Noch keine Daten') : !top ? 'Alle Favoriten geschlossen'
    : top.r.stars >= 4 ? `${esc(top.f.name)} lohnt sich` : top.r.stars === 3 ? `${esc(top.f.name)} ist in Ordnung` : 'Lohnt sich eher nicht';
  const bi = best.reduce((b, v, i) => v != null && (b < 0 || Math.round(v) > Math.round(best[b])) ? i : b, -1);
  return `<div class="top"><div><h1>${head}</h1><p class="mute">${wd(days[st.day], { weekday: 'long', day: 'numeric', month: 'long' })} · ${trust(st.day)}</p></div>
    <button data-act="reload" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Lädt …' : 'Aktualisieren'}</button></div>
  ${st.err.map(e => `<p class="msg">${esc(e)}</p>`).join('')}
  <div class="week">${ridge(best)}<div class="days">${days.map((d, i) => `<button data-day="${i}" aria-pressed="${i === st.day}" aria-label="${wd(d, { weekday: 'long', day: 'numeric', month: 'long' })}, bester Wert ${best[i] == null ? 'keiner' : S.stars(best[i]) + ' Sterne'}"><span class="st">${best[i] == null ? '–' : S.stars(best[i]) + '★'}</span><b>${wd(d, { weekday: 'short' })}</b>${wd(d, { day: 'numeric', month: 'numeric' })}</button>`).join('')}</div></div>
  ${bi >= 0 ? `<p class="mute">Bester Tag der Woche: ${wd(days[bi], { weekday: 'long' })}</p>` : ''}
  ${list.map((e, i) => card(e, i)).join('')}
  <p class="mute">Der zuletzt gemeldete Pistenstand wird für die Folgetage fortgeschrieben.${st.wx ? ` Wetter von ${when(st.wx.at)}.` : ''}</p>${credits()}`;
}
function card({ f, r, rs }, i) {
  if (!r) return `<div class="card"><h3>${esc(f.name)}</h3><small>${st.busy ? 'Wird geladen …' : 'Keine Wetterdaten'}</small></div>`;
  const km = r.raw.km != null && rs.status === 'open' ? `${rs.est ? 'ca. ' : ''}${S.fmt(r.raw.km)}${rs.totalKm ? ' von ' + S.fmt(rs.totalKm) : ''} km offen` : rs.status === 'closed' ? 'Geschlossen' : rs.status === 'open' ? 'Geöffnet, Kilometer unbekannt' : 'Keine Meldung';
  return `<button class="card ${r.closed ? 'closed' : ''}" data-open="${esc(f.key)}"><span class="row"><span class="pole">${r.closed ? '–' : i + 1}</span><span class="grow"><h3>${esc(f.name)}</h3><small>${km}</small></span>
    <span>${r.closed ? '' : `<div class="pts">${Math.round(r.points)}</div>${starHtml(r.stars)}`}</span></span>
    ${r.closed ? '' : `<div class="crit">${Object.keys(CRIT).map(k => `<div><span>${k === 'wetter' ? 'Wetter' : CRIT[k]}</span>${r.c[k] == null ? '<span class="mute">unbekannt</span>' : starHtml(S.stars(r.c[k]))}</div>`).join('')}</div>${r.ko.map(k => `<div class="ko">${esc(k.text)} – höchstens ${k.stars} ${k.stars === 1 ? 'Stern' : 'Sterne'}</div>`).join('')}`}</button>`;
}
function reasons(r, rs) {
  const w = r.raw, km = x => S.fmt(x);
  const vis = w.vis == null ? 'unbekannt' : w.vis >= 1000 ? km(w.vis / 1000) + ' km' : Math.round(w.vis / 10) * 10 + ' m';
  return {
    piste: r.c.piste == null ? `Nicht bewertet: ${rs.from}.` : `${w.km != null ? km(w.km) + ' km offen, ' : ''}${Math.round(w.share * 100)} % des Gebiets. ${rs.from}.`,
    schnee: [w.fresh24 >= .5 ? `${km(w.fresh24)} cm Neuschnee in 24 h` : 'Kein Neuschnee', w.rain48 >= .5 && `${km(w.rain48)} mm Regen in den 48 h davor`, w.ice > 8 && 'nach Tauwetter gefroren, eisig', w.slush > 4 && 'tagsüber sulzig', rs.depthCm != null && `Schneehöhe Berg ${rs.depthCm} cm`].filter(Boolean).join(', ') + '.',
    wetter: `${km(w.sunH)} h Sonne, Sicht ${vis}, ${Math.round(w.temp)} °C auf Pistenmitte${w.rainDay >= .1 ? `, ${km(w.rainDay)} mm Regen` : ''}${w.snowDay >= .5 ? `, ${km(w.snowDay)} cm Schneefall` : ''}.`,
    wind: w.gust == null ? 'Keine Daten.' : `Böen bis ${Math.round(w.gust)} km/h am Berg.`
  };
}
function openDetail(key) {
  const f = st.favs.find(x => x.key === key); if (!f) return;
  const e = evaluate(f), r = e.days[st.day], rep = st.reports[key]; if (!r) return;
  const why = reasons(r, e.rs), sumW = Object.keys(CRIT).reduce((s, k) => s + (r.c[k] == null ? 0 : st.cfg.weights[k]), 0);
  const site = /^https?:\/\//.test(rep?.website || '') ? rep.website : null;
  $('#dlg').innerHTML = `<div class="top"><div><h1>${esc(f.name)}</h1><p class="mute">${wd(days[st.day], { weekday: 'long', day: 'numeric', month: 'long' })} · ${f.bottom}–${f.top} m</p></div><button data-act="close">Schließen</button></div>
  <div class="mini">${e.days.map((x, i) => `<div class="${i === st.day ? 'on' : ''}">${wd(days[i], { weekday: 'short' })}<b>${!x || x.closed ? '–' : x.stars + '★'}</b></div>`).join('')}</div>
  ${r.closed ? `<p class="msg">Heute geschlossen (${esc(e.rs.from)}). Die Werte unten zeigen nur, wie die Bedingungen wären.</p>` : `<div class="row"><div class="pts">${Math.round(r.points)}</div>${starHtml(r.stars)}${r.ko.length && r.rawTotal > r.points + .5 ? `<small>ohne Grenzwert ${Math.round(r.rawTotal)}</small>` : ''}</div>${r.ko.map(k => `<div class="ko">${esc(k.text)} – höchstens ${k.stars} ${k.stars === 1 ? 'Stern' : 'Sterne'}</div>`).join('')}`}
  <div style="margin-top:12px">${Object.keys(CRIT).map(k => `<div class="det"><div class="row"><h3>${CRIT[k]} <small>${r.c[k] == null || !sumW ? '' : Math.round(st.cfg.weights[k] / sumW * 100) + ' %'}</small></h3>${r.c[k] == null ? '' : `<span><b>${Math.round(r.c[k])}</b> ${starHtml(S.stars(r.c[k]))}</span>`}</div>${r.c[k] == null ? '' : `<div class="bar"><b style="width:${Math.round(r.c[k])}%"></b></div>`}<p class="mute">${esc(why[k])}</p></div>`).join('')}</div>
  ${rep?.aval ? `<p>Lawinenwarnstufe abseits der Piste: <b>${Number(rep.aval)}</b> von 5</p>` : ''}
  <h2>Pistenstand selbst eintragen</h2><p class="mute">Gilt 48 Stunden und ersetzt die Meldung.</p>
  <div class="two"><label>Betrieb<select id="mS"><option value="open">Geöffnet</option><option value="closed">Geschlossen</option></select></label><label>Offene km<input id="mK" type="number" inputmode="decimal" min="0" step="0.1" value="${f.manual?.openKm ?? ''}"></label></div>
  <div class="chips"><button class="pri" data-man="${esc(key)}">Pistenstand speichern</button>${f.manual ? `<button data-manx="${esc(key)}">Eintrag löschen</button>` : ''}</div>
  <div class="links">${site ? `<a href="${esc(site)}" target="_blank" rel="noopener noreferrer">Website des Gebiets</a>` : ''}<a href="https://www.google.com/search?q=${encodeURIComponent(f.name + ' Skigebiet Webcam')}" target="_blank" rel="noopener noreferrer">Webcams suchen</a></div>
  ${rep?.src?.length ? `<p class="mute">Quellen: ${rep.src.filter(u => /^https?:/.test(u)).map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(new URL(u).hostname)}</a>`).join(', ')}</p>` : ''}`;
  if (f.manual) $('#mS').value = f.manual.status;
  if (!$('#dlg').open) $('#dlg').showModal();
  $('#dlg').scrollTop = 0;
}
const allResorts = () => [...EXTRA.map(x => ({ ...x, country: 'de', extra: true, find: norm(x.name + ' ' + x.region + ' schwarzwald') })), ...(st.index || [])];
const NAMES = { 'de/feldberg': 'Feldberg', 'de/unterstmatt': 'Unterstmatt', 'de/todtnauberg': 'Todtnauberg', 'fr/la-bresse-hohneck': 'La Bresse', 'at/ski-arlberg': 'Ski Arlberg' };
function quick() {
  const q = QUICK.filter(k => !st.favs.some(f => f.key === k));
  return q.length ? `<div class="chips">${q.map(k => `<button data-add="${k}">+ ${NAMES[k] || EXTRA.find(x => x.key === k).name}</button>`).join('')}</div>` : '';
}
function viewFav() {
  return `<h1>Favoriten</h1>${st.err.map(e => `<p class="msg">${esc(e)}</p>`).join('')}
  <label class="f"><span>Skigebiet suchen</span><input id="q" type="search" autocomplete="off" placeholder="Name, Ort oder Region" value="${esc(st.q)}"></label><div id="hits"></div>
  ${st.q ? '' : quick()}<h2>Deine Skigebiete</h2>
  ${st.favs.length ? st.favs.map(f => `<div class="card row"><div class="grow"><h3>${esc(f.name)}</h3><small>${f.bottom}–${f.top} m${f.guess ? ' (Höhe geschätzt)' : ''}</small></div><button data-edit="${esc(f.key)}">Ändern</button><button data-del="${esc(f.key)}" aria-label="${esc(f.name)} entfernen">Entfernen</button></div>`).join('') : '<p class="mute">Noch keine. Suche oben oder tippe auf einen Vorschlag.</p>'}
  <button data-act="new">Eigenes Gebiet anlegen</button>${credits()}`;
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
      let d = null; try { d = await getJson(LR + 'json/' + key + '.details.json'); } catch { /* Höhen fehlen */ }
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
  <div class="chips"><button class="pri" data-save="${esc(key || '')}">Speichern</button></div>`;
  $('#dlg').showModal();
}
function saveEdit(key) {
  const v = id => { const s = $(id).value.trim(); return s === '' ? null : Number(s.replace(',', '.')); };
  const o = { name: $('#eN').value.trim().slice(0, 60), lat: v('#eLa'), lon: v('#eLo'), bottom: v('#eB'), top: v('#eT'), totalKm: v('#eK') };
  if (!o.name || o.lat == null || o.lon == null || o.bottom == null || !(o.top > o.bottom) || Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) { $('#eM').textContent = 'Bitte Name, Lage und Höhen ausfüllen. Der Berg muss höher liegen als das Tal.'; return; }
  if (key) { const f = st.favs.find(x => x.key === key); Object.assign(f, o); delete f.guess; } else st.favs.push({ key: 'x/' + Date.now(), ...o });
  saveFavs(); $('#dlg').close(); refresh();
}
function viewSet() {
  const c = st.cfg, sum = Object.values(c.weights).reduce((a, b) => a + b, 0);
  const num = (p, l, v, min, max, step = 1) => `<label>${l}<input type="number" inputmode="decimal" data-cfg="${p}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`;
  const cap = k => `<label>Höchstens<select data-cfg="ko.${k}.stars">${[1, 2, 3, 4].map(s => `<option value="${s}" ${c.ko[k].stars === s ? 'selected' : ''}>${s} ${s === 1 ? 'Stern' : 'Sterne'}</option>`).join('')}</select></label>`;
  const box = (k, t, inner) => `<div class="card"><label class="row"><input type="checkbox" data-cfg="ko.${k}.on" ${c.ko[k].on ? 'checked' : ''}><h3>${t}</h3></label><div class="two" style="margin-top:8px">${inner}${cap(k)}</div></div>`;
  return `<h1>Einstellungen</h1><p class="mute">Änderungen gelten sofort für das Ranking.</p>
  <h2>Gewichtung</h2><div class="card">${Object.keys(CRIT).map(k => `<label class="f"><span>${CRIT[k]}<b id="w-${k}">${sum ? Math.round(c.weights[k] / sum * 100) : 0} %</b></span><input type="range" min="0" max="100" step="5" data-cfg="weights.${k}" value="${c.weights[k]}"></label>`).join('')}<small>Die Anteile werden automatisch auf 100 % umgerechnet.</small></div>
  <h2>Grenzwerte</h2><p class="mute">Trifft einer zu, wird die Gesamtwertung begrenzt.</p>
  ${box('regen', 'Regen bis Pistenmitte', num('ko.regen.mm', 'Ab mm pro Skitag', c.ko.regen.mm, 0.1, 50, 0.1))}
  ${box('wind', 'Sturm am Berg', num('ko.wind.kmh', 'Böen ab km/h', c.ko.wind.kmh, 20, 200) + num('ko.wind.hours', 'Mindestens Stunden', c.ko.wind.hours, 1, 12))}
  ${box('betrieb', 'Wenig Pisten offen', num('ko.betrieb.pct', 'Unter Prozent', c.ko.betrieb.pct, 0, 100) + num('ko.betrieb.km', 'und unter km', c.ko.betrieb.km, 0, 300))}
  ${box('schnee', 'Schlechter Schnee', num('ko.schnee.min', 'Unter Punkten', c.ko.schnee.min, 1, 100))}
  ${box('nebel', 'Nebel', num('ko.nebel.sight', 'Sicht unter m', c.ko.nebel.sight, 50, 5000, 50) + num('ko.nebel.pct', 'Ab Prozent des Tages', c.ko.nebel.pct, 10, 100))}
  ${box('offen', 'Pistenstand unbekannt', '')}
  <h2>Skitag</h2><div class="card two">${num('skiFrom', 'Von (Uhr)', c.skiFrom, 6, 14)}${num('skiTo', 'Bis (Uhr)', c.skiTo, 10, 22)}${num('fullKm', 'Volle Punkte ab km', c.fullKm, 1, 600)}</div>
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
  const sum = Object.values(st.cfg.weights).reduce((a, b) => a + b, 0);
  for (const k in CRIT) { const b = $('#w-' + k); if (b) b.textContent = (sum ? Math.round(st.cfg.weights[k] / sum * 100) : 0) + ' %'; }
}
const credits = () => `<p class="mute">Daten: <a href="https://liftradar.eu" target="_blank" rel="noopener noreferrer">LiftRadar</a> (CC BY 4.0), <a href="https://open-meteo.com" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0), Höhen: OpenSkiData, © OpenStreetMap-Mitwirkende (ODbL). Ohne Gewähr, vor der Abfahrt beim Skigebiet prüfen.</p>`;

/* ---------- Bedienung ---------- */
function go(tab) { st.tab = tab; render(); scrollTo(0, 0); if (tab === 'fav') loadIndex().then(showHits, () => { const b = $('#hits'); if (b) b.innerHTML = '<p class="msg">Die Gebietsliste ist gerade nicht erreichbar.</p>'; }); }
document.addEventListener('click', async ev => {
  if (ev.target === $('#dlg')) return $('#dlg').close();
  const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.tab) go(d.tab);
  else if (d.go) go(d.go);
  else if (d.day) { st.day = +d.day; render(); }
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
  else if (d.act === 'new') openEdit(null);
  else if (d.act === 'reset') { st.cfg = clone(S.DEFAULTS); store.set('cfg', st.cfg); render(); }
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
