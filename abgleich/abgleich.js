/* Täglicher Abgleich: gemeldeter Schneezustand (LiftRadar) gegen die Rechnung der App (score.js).
   „punkte“ ist die frühere, „neu“ die jetzige Schneerechnung.
   Hängt je Gebiet eine Zeile an abgleich/daten.csv an. Gespeichert wird die Rechnung für heute 8 Uhr
   und die Prognose für 8 Uhr in 1 und 3 Tagen, damit sich auch die Vorhersage prüfen lässt. */
const fs = require('fs'), path = require('path'), S = require('../score.js'), Alt = require('./schnee-alt.js');
const LR = 'https://liftradar.eu/json/', FILE = path.join(__dirname, 'daten.csv'), W = { low: 0.25, mid: 0.4, high: 0.35 };
const HEAD = 'datum,gebiet,hoehe_mitte,meldung,gemeldet_um,schnee_berg_cm,' + ['heute', 'plus1', 'plus3'].flatMap(x => ['naesse', 'eis', 'neuschnee', 'punkte'].map(k => k + '_' + x)).join(',') + ',neu_heute,neu_plus1,neu_plus3';
const LAND = ['at', 'ch', 'it', 'de'], FAV = ['Sölden', 'Grindelwald', 'Laax', 'Flumserberg', 'Damüls', 'Montafon', 'Kronplatz', 'Seiser Alm'];
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

async function get(u) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'skitag-abgleich' } });
      if (!r.ok) throw new Error(r.status + ' ' + u.slice(0, 80));
      return await r.json();
    } catch (e) { if (i >= 2) throw e; await new Promise(z => setTimeout(z, 3000 * (i + 1))); }
  }
}
async function all(list, f) {
  const q = [...list], out = [];
  await Promise.all([1, 2, 3, 4].map(async () => { while (q.length) { const x = q.shift(); try { out.push(await f(x)); } catch (e) { console.warn('Übersprungen:', e.message); } } }));
  return out;
}
// wie slopeHeights und heights in app.js
function heights(d) {
  const e = (d.slopes || []).filter(x => x.map_bottom_m != null && x.map_top_m != null)
    .flatMap(x => { const l = (x.length_m || x.map_length_m || 500) / 2; return [[x.map_bottom_m, l], [x.map_top_m, l]]; }).sort((x, y) => x[0] - y[0]);
  const sum = e.reduce((n, x) => n + x[1], 0);
  if (e.length >= 10) return [0.2, 0.5, 0.8].map(q => { let c = 0; for (const x of e) { c += x[1]; if (c >= sum * q) return Math.round(x[0]); } });
  const b = d.bottom?.elevation_m, t = d.top?.elevation_m;
  return b != null && t > b ? [0.4, 0.67, 0.9].map(q => Math.round(b + (t - b) * q)) : null;
}
function row(r, h, wx, day = today) {
  const s = Object.keys(W).map((z, i) => [W[z], wx[i], Alt.snowSeries(wx[i]), S.split(wx[i])]), out = [], neu = [];
  for (const n of [0, 1, 3]) {
    const at = wx[1].time.indexOf(S.addDays(day, n) + 'T08:00');
    const gap = at < 72 || s.some(([, x]) => { for (let i = at - 72; i <= at; i++) if (x.temperature_2m[i] == null || x.precipitation[i] == null) return true; return false; });
    const v = gap ? null : s.map(([w, , , y]) => { const p = S.snowDay(y, at - 8, 9, 16); return w * (p.rain + p.warm + p.fresh + p.loose); }).reduce((a, b) => a + b, 80);
    neu.push(v == null ? '' : Math.round(Math.max(10, Math.min(100, v))));
    for (const k of ['W', 'I', 'F', 'v']) out.push(gap ? '' : s.reduce((a, [w, , x]) => a + w * x[at][k], 0).toFixed(k === 'v' ? 0 : 2));
  }
  return [day, r.country + '/' + r.id, h[1], r.snow?.condition_type ?? '', r.lifts_updated_at || r.fetched_at || '', r.snow?.mountain_cm ?? '', ...out, ...neu].join(',');
}
async function main() {
  const old = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8').replace(/^datum,.*/, HEAD) : HEAD + '\n'; // ältere Zeilen haben die neuen Spalten nicht
  if (old.includes('\n' + today + ',')) return console.log('Heute schon erledigt.');
  const idx = (await get(LR + 'index.json')).resorts.filter(r => r.status === 'open' && LAND.includes(r.country) && r.location?.lat != null);
  const reps = (await all(idx, r => get(`${LR}${r.country}/${r.id}.json`))).filter(r => r.location && (r.snow?.condition_type || FAV.some(f => r.name.includes(f))));
  const list = (await all(reps, async r => ({ r, h: heights(await get(`${LR}${r.country}/${r.id}.details.json`)) }))).filter(x => x.h);
  if (!list.length) throw new Error('Keine Meldungen erhalten');
  const rows = [];
  for (let i = 0; i < list.length; i += 13) {
    const p = list.slice(i, i + 13).flatMap(x => x.h.map(e => ({ ...x, e })));
    const j = await get('https://api.open-meteo.com/v1/forecast?latitude=' + p.map(x => x.r.location.lat) + '&longitude=' + p.map(x => x.r.location.lon) + '&elevation=' + p.map(x => x.e) +
      '&hourly=temperature_2m,wet_bulb_temperature_2m,precipitation,sunshine_duration,cloud_cover&past_days=6&forecast_days=4&timezone=Europe%2FBerlin');
    for (let n = 0; n < p.length; n += 3) rows.push(row(p[n].r, p[n].h, [0, 1, 2].map(k => j[n + k].hourly)));
  }
  fs.writeFileSync(FILE, old + rows.sort().join('\n') + '\n');
  console.log(`${rows.length} Gebiete gespeichert, davon ${list.filter(x => x.r.snow?.condition_type).length} mit gemeldetem Schneezustand.`);
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { heights, row, HEAD, main };
