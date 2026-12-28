/* Gebiete, die LiftRadar auf mehrere Einträge aufteilt. Die App rechnet sie zu einem Gebiet zusammen.
   Schlüssel = Haupteintrag (von ihm stammen Lage und Schneezustand), teile = Einträge, die dazugezählt werden.
   Adelboden-Lenk: Adelboden 56 km + Lenk 72 km (Metsch-Bühlberg und Betelberg), keine doppelten Pisten (geprüft 28.12.2026).
   Arosa Lenzerheide: Lenzerheide 163 km + Arosa 63 km = 226 km, 43 Anlagen; offiziell 225 km und 43 Anlagen (geprüft 28.12.2026). */
(function (root) {
  'use strict';
  const LIST = { 'ch/adelboden': { name: 'Adelboden-Lenk', alt: ['Adelboden', 'Lenk'], teile: ['ch/lenk'] },
    'ch/lenzerheide': { name: 'Arosa Lenzerheide', alt: ['Arosa', 'Lenzerheide'], teile: ['ch/arosa'] } };
  const keys = k => [k, ...(LIST[k]?.teile || [])];
  // Summe nur, wenn alle Teile einen Wert haben: lieber eine Lücke als eine halbe Zahl
  const sum = a => a.every(v => v != null) ? Math.round(a.reduce((x, y) => x + y, 0) * 10) / 10 : null;
  const early = a => a.filter(Boolean).sort((x, y) => new Date(x) - new Date(y))[0];
  // Geschlossener Teil: nichts offen
  const open = (r, v) => v ?? (r.status === 'closed' ? 0 : null);
  const status = l => ['open', 'no_report'].find(s => l.some(r => r.status === s)) || l[0].status;

  // Schneehöhe usw.: Haupteintrag, Lücken aus den Teilen. Der Schneezustand gilt nur für den Ort, der ihn meldet (siehe local)
  function snow(l) {
    const out = Object.assign({}, ...l.map(r => Object.fromEntries(Object.entries(r.snow || {}).filter(e => e[1] != null))).reverse());
    return { ...out, condition_type: l[0].snow?.condition_type ?? null, condition: l[0].snow?.condition ?? null };
  }
  // Meldungen je Ort: Schneezustand, letzter Schneefall, Zeit und Anteil an den Pistenkilometern
  function local(l) {
    const km = l.map(r => r.slopes?.total_km), all = sum(km);
    return l.map((r, i) => ({ name: l.length > 1 ? r.name : null, part: l.length === 1 ? 1 : all ? km[i] / all : 1 / l.length, type: r.snow?.condition_type ?? null, text: r.snow?.condition ?? null,
      snowed: r.snow?.last_snowfall ?? null, at: r.lifts_updated_at || r.status_from || r.fetched_at }));
  }
  function report(l) {
    if (l.length === 1) return l[0];
    const on = l.filter(r => r.status === 'open'), t = on.length ? on : l;
    return { ...l[0], status: status(l), snow: snow(l), local: local(l),
      slopes: { open_km: sum(l.map(r => open(r, r.slopes?.open_km))), total_km: sum(l.map(r => r.slopes?.total_km)), open: sum(l.map(r => open(r, r.slopes?.open))), total: sum(l.map(r => r.slopes?.total)),
        open_km_estimated: l.some(r => r.slopes?.open_km_estimated) },
      lifts: { open: sum(l.map(r => open(r, r.lifts?.open))), total: sum(l.map(r => r.lifts?.total)) },
      fetched_at: early(l.map(r => r.fetched_at)), lifts_updated_at: early(t.map(r => r.lifts_updated_at)), status_from: early(t.map(r => r.status_from)) };
  }
  function details(l) {
    if (l.length === 1) return l[0];
    if (!l.every(Boolean)) return null;
    const by = (k, f) => { const e = l.map(d => d[k]).filter(x => x?.elevation_m != null); return e.length ? e.reduce((a, b) => f(a.elevation_m, b.elevation_m) === a.elevation_m ? a : b) : undefined; };
    return { ...l[0], slopes: l.flatMap(d => d.slopes || []), bottom: by('bottom', Math.min), top: by('top', Math.max) };
  }
  // Verlauf: zu jedem Zeitpunkt der letzte bekannte Stand jedes Teils
  function history(l) {
    if (l.length === 1) return l[0];
    if (!l.every(h => h?.runs?.time)) return null;
    const F = ['slopes_open_km', 'slopes_open', 'slopes_total', 'lifts_open', 'lifts_total'], out = { time: [], status: [] }, last = [];
    F.forEach(k => { out[k] = []; });
    const ev = l.flatMap((h, n) => h.runs.time.map((t, i) => ({ t, n, i }))).sort((a, b) => new Date(a.t) - new Date(b.t));
    ev.forEach((e, x) => {
      last[e.n] = Object.fromEntries(['status', ...F].map(k => [k, l[e.n].runs[k]?.[e.i] ?? null]));
      if (ev[x + 1] && +new Date(ev[x + 1].t) === +new Date(e.t)) return;
      if (l.some((_, n) => !last[n])) return;
      out.time.push(e.t); out.status.push(status(last));
      F.forEach(k => out[k].push(sum(last.map(r => /_open/.test(k) ? open(r, r[k]) : r[k]))));
    });
    return { runs: out };
  }
  // Suchliste: Teile verschwinden, der Haupteintrag trägt Namen und Summe
  function index(l) {
    const part = new Set(Object.values(LIST).flatMap(x => x.teile));
    return l.filter(r => !part.has(r.key) || !l.some(x => keys(x.key).includes(r.key) && x.key !== r.key)).map(r => {
      if (!LIST[r.key]) return r;
      const p = keys(r.key).map(k => l.find(x => x.key === k));
      return { ...r, name: LIST[r.key].name, totalKm: p.every(Boolean) ? sum(p.map(x => x.totalKm)) : null, find: p.filter(Boolean).map(x => x.find).join(' ') };
    });
  }
  // Gespeicherte Favoriten: Teile auf den Haupteintrag umstellen, doppelte zusammenlegen. Eigene Namen und Preise bleiben
  function favs(l) {
    const main = k => Object.keys(LIST).find(m => LIST[m].teile.includes(k));
    return l.filter(f => !main(f.key) || !l.some(x => x.key === main(f.key))).map(f => {
      const key = main(f.key) || f.key, v = LIST[key];
      return v ? { ...f, key, name: v.alt.includes(f.name) ? v.name : f.name } : f;
    }).filter((f, i, a) => a.findIndex(x => x.key === f.key) === i);
  }
  // Meldung von vor Betriebsbeginn (9 Uhr): Was dann „in Vorbereitung“ war, gilt danach als voraussichtlich offen.
  // Nur wenn Einzelliste und Meldung zusammenpassen. share = zusätzlicher Anteil am Gebiet, from = ab wann er zählt
  const START = 9, clock = t => new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' });
  function prep(l, det) {
    const km = l.map(r => r.slopes?.total_km), all = sum(km), n = (a, s) => (a || []).filter(x => x.status === s).length, out = { lifts: 0, slopes: 0, share: 0, from: 0 };
    l.forEach((r, i) => {
      const t = r.lifts_updated_at, d = det?.[i], h = t ? clock(t) : ''; if (r.status !== 'open' || !d || !h || +h.slice(11, 13) >= START) return;
      const p = n(d.slopes, 'preparation'), a = n(d.lifts, 'preparation'), part = l.length === 1 ? 1 : all ? km[i] / all : 1 / l.length;
      const okS = r.slopes?.open != null && r.slopes.total && n(d.slopes, 'open') === r.slopes.open, okL = r.lifts?.open != null && r.lifts.total && n(d.lifts, 'open') === r.lifts.open;
      if (okL) out.lifts += a;
      if (okS) { out.slopes += p; out.share += p / r.slopes.total * part; } else if (okL && r.slopes?.open == null && r.slopes?.open_km == null) out.share += a / r.lifts.total * part;
      out.from = Math.max(out.from, +new Date(t) + ((START - h.slice(11, 13)) * 60 - h.slice(14, 16)) * 6e4);
    });
    return out.share ? out : null;
  }
  const api = { LIST, keys, prep, local, report, details, history, index, favs };
  if (typeof module !== 'undefined') module.exports = api; else root.Verbund = api;
})(typeof window !== 'undefined' ? window : globalThis);
