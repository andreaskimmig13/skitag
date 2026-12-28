/* Bewertungslogik – ohne Oberfläche, damit sie einzeln getestet werden kann. */
(function (root) {
  'use strict';

  const DEFAULTS = {
    weights: { piste: 2, schnee: 2, wetter: 3 }, // Stufen: 0 egal, 1 etwas, 2 wichtig, 3 sehr wichtig
    skiFrom: 9, skiTo: 16, v: 2
  };
  // Pistenpunkte nach offenem Anteil: bis 40 % wenig, dann immer steiler, ab 80 % volle Punkte (Vorgabe von Andreas, 27.12.2026)
  const SHARE_POINTS = [[0, 0], [0.4, 20], [0.6, 50], [0.8, 100]];
  // Abzug beim Schnee nach gemeldeter Schneehöhe am Berg in cm, gleitend (Vorgabe von Andreas, 27.12.2026; 60 cm sind eine Einschätzung)
  const DEPTH_CUT = [[20, -20], [40, -10], [60, 0]];
  const MAX_UNKNOWN = 3; // höchstens so viele Sterne, wenn Pistenstand, Schnee oder Wetter unbekannt ist

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const pts = p => Math.floor(p + 1e-9); // Punkte abrunden, damit Anzeige und Sterne zusammenpassen
  const stars = p => p == null ? 0 : clamp(Math.floor(pts(p) / 20) + 1, 1, 5);
  const capPoints = s => s * 20 - 1;
  const fmt = x => (Math.round(x * 10) / 10).toString().replace('.', ',');
  const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  function lerp(x, pts) {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
      const [a, b] = pts[i - 1], [c, d] = pts[i];
      return b + (d - b) * (x - a) / (c - a);
    }
    return pts[pts.length - 1][1];
  }

  // Regenanteil nach Feuchttemperatur: bis 0,3 °C Schnee, ab 1,3 °C Regen
  const rainShare = wb => clamp(wb - 0.3, 0, 1);

  // Niederschlag je Stunde in Regen (mm) und Schnee (cm) aufteilen
  function split(h) {
    let last = h.temperature_2m.find(v => v != null) ?? 0; // fehlende Stunde: letzter bekannter Wert
    return h.time.map((_, i) => {
      last = h.temperature_2m[i] ?? last;
      const wb = h.wet_bulb_temperature_2m?.[i] ?? last - 1, p = h.precipitation[i] || 0, rain = p * rainShare(wb);
      return { t: last, w: wb, rain, snow: (p - rain) * clamp(0.7 - wb * 0.04, 0.6, 1.1) };
    });
  }

  /* Schneewert für einen Skitag auf einer Höhe: Start 80, dazu Skitag und 3 Tage davor, jeder Tag zurück halb so viel.
     Regen −3,5 je mm, Wärme −8 je Grad über 0, Neuschnee +0,5 je cm (höchstens 7), ungewalzter Neuschnee −1 je cm.
     Wärme und Frost nach Feuchttemperatur (w): In trockener Luft kühlt Verdunstung den Schnee, er schmilzt kaum. Mit der Lufttemperatur
     war die Rechnung an trockenen, warmen Tagen viel zu streng (Abgleich mit Meldungen vom 25. und 26.12.2026).
     Regen, Wärme und Schneefall am Skitag zählen anteilig nach Stunden. Nach einer Frostnacht ist die Piste bis 12 Uhr fest. */
  function snowDay(x, o, from, to) { // x: split(h), o: Index von 0 Uhr am Skitag
    const sum = (a, b, f) => { let n = 0; for (let i = Math.max(0, a); i < Math.min(b, x.length); i++) n += f(x[i], i); return n; };
    const len = to - from, plus = v => Math.max(0, v), left = i => (to - (i - o)) / len; // Anteil des Skitags, der noch kommt
    const night = sum(o - 6, o + 8, v => v.w) / 14, frost = clamp(-night / 3, 0, 1); // 18 bis 8 Uhr: ab −3 °C volle Frostnacht
    let rain = sum(o, o + from, v => v.rain) + sum(o + from, o + to, (v, i) => v.rain * left(i));
    let warm = sum(o + from, o + to, (v, i) => plus(v.w) * (i - o < 12 ? 1 - frost : 1)) / len + 0.5 * plus(night);
    let fresh = sum(o, o + 4, v => v.snow);
    for (let k = 1, q = 0.5; k <= 3; k++, q /= 2) {
      const d = o - 24 * k;
      rain += q * Math.min(10, sum(d, d + 24, v => v.rain));
      warm += q * sum(d + from, d + to, v => plus(v.w)) / len;
      fresh += q * sum(d, d + 24, v => v.snow);
    }
    // Walzen schafft rund 20 cm zwischen 16 und 4 Uhr; was darüber liegt oder später fällt, bleibt liegen
    const loose = Math.max(0, sum(o - 8, o + 4, v => v.snow) - 20) + sum(o + 4, o + from, v => v.snow) + sum(o + from, o + to, (v, i) => v.snow * left(i));
    const p = { rain: -3.5 * Math.min(10, rain), warm: -8 * Math.min(8, warm), fresh: Math.min(7, 0.5 * fresh) * (1 - Math.min(1, warm / 2)), loose: -Math.min(30, loose) };
    const wet = -(p.rain + p.warm), day = sum(o + from, o + to, v => v.w) / len;
    p.zone = wet >= 15 ? (day <= 0 ? 'hart bis eisig' : wet >= 35 ? 'nass und sulzig' : 'weich und feucht')
      : p.loose <= -8 ? 'tief verschneit, nicht gewalzt' : p.fresh >= 2.5 ? 'frisch verschneit' : 'griffig';
    return p;
  }

  /* Vom Gebiet gemeldeter Schneezustand (Vorgabe von Andreas, 27.12.2026): Pulver hebt den Schneewert um höchstens 10 Punkte, aber nur bis 60
     und nur ab 60 cm am Berg. Hart oder nass kostet 20 Punkte, auch „überwiegend hart, teils Pulver“. „Überwiegend Pulver, teils hart“ und alles andere zählt nicht. */
  function snowReport(type, text) {
    const t = String(text || '').toLowerCase(), most = /mainly|überwiegend/.test(t) ? 'überwiegend ' : '';
    if (type === 'powder') return /hard|hart|wet|moist|nass|feucht|spring|sulz|ic[ey]|eis/.test(t) ? null : { good: true };
    if (type === 'hard' || type === 'wet') return { good: false, most, word: type === 'hard' ? 'hart' : /moist|feucht/.test(t) ? 'feucht' : 'nass' };
    return null;
  }
  function reportPoints(rep, base, depth) {
    if (!rep) return 0;
    if (!rep.good) return -20;
    return depth >= 60 && base < 60 ? Math.min(10, 60 - base) : 0;
  }

  /* Zusammengerechnete Gebiete: eine Meldung je Ort {…, name, part}, part = Anteil an den Pistenkilometern (Vorgabe von Andreas, 28.12.2026).
     Jede Meldung zählt nur mit diesem Anteil. Im Text steht die mit der größten Wirkung, ohne Ortsnamen, wenn sie für das ganze Gebiet gilt. */
  function reportSum(rep, base, depth) {
    const l = [].concat(rep || []).map(x => ({ x, n: reportPoints(x, base, depth) * (x.part ?? 1) })).filter(y => y.n), p = Math.round(l.reduce((a, y) => a + y.n, 0)) || 0;
    if (!p) return [0, null];
    const top = l.reduce((a, y) => Math.abs(y.n) > Math.abs(a.n) ? y : a).x, same = l.filter(y => y.x.good === top.good && y.x.word === top.word).map(y => y.x);
    return [p, !top.name ? top : { ...top, name: same.reduce((a, x) => a + x.part, 0) > 0.99 ? null : same.map(x => x.name).join(' und '), many: same.length > 1 }];
  }

  /* Wetterpunkte einer Skistunde: Sonne 100, bedeckt 20 bis 50 je nach Sicht (1 bis 10 km), dazwischen anteilig.
     Regen, Schneefall ab 0,5 cm und Nebel (Sicht unter 500 m) 0. */
  function hourPoints(sun, vis, rain, snow) {
    if (rain >= 0.2 || snow >= 0.5 || (vis < 500 && sun < 0.5)) return 0;
    return 100 * sun + (1 - sun) * (20 + 30 * clamp(Math.log10(Math.max(vis, 1) / 1000), 0, 1));
  }

  // Abzug auf die Wetterpunkte einer Skistunde: Böen am Berg (km/h) und Kälte auf Pistenmitte (°C)
  const windCut = g => lerp(g, [[40, 1], [55, 0.7], [70, 0.2], [80, 0]]);
  const coldCut = t => lerp(-t, [[10, 1], [20, 0.6]]);

  /* Datenlücken: Anzahl Stunden von a bis b, in denen in einer Höhenlage einer der Werte fehlt */
  function lost(hs, keys, a, b) {
    let n = 0;
    for (let i = Math.max(0, a); i < b; i++) if (hs.some(h => keys.some(k => h[k]?.[i] == null))) n++;
    return n;
  }
  const NAMES = { temperature_2m: 'Temperatur', precipitation: 'Niederschlag', sunshine_duration: 'Sonne', visibility: 'Sicht',
    wind_gusts_10m: 'Wind', wet_bulb_temperature_2m: 'Luftfeuchte' };

  /* ---------- Prognose der offenen Pisten ----------
     Anteil der gesperrten Pisten, der nach 1/2/3/4 Tagen wieder offen ist.
     Gemessen an 116 Rückgangstagen in 119 Alpengebieten, 27.11.–24.12.2026.
     Vorgabe von Andreas (statt der Messwerte): Sturm wirkt nur am selben Tag, Neuschnee höchstens noch am Folgetag. */
  const RECOVER = { sturm: [1, 1, 1, 1], schneefall: [0.65, 1, 1, 1], tauwetter: [0.15, 0.8, 1, 1], unklar: [0.2, 0.3, 0.6, 0.8],
    erholung: [0.4, 0.6, 0.8, 0.9] }; // öffnet nach dem Rückgang schon wieder (Annahme, nicht gemessen)

  // hist: [{day, share}] aufsteigend, letzter Eintrag = aktuelle Meldung; h: {mid, top}
  function analyseOpening(hist, h) {
    const cur = hist[hist.length - 1], prev = hist.slice(0, -1).filter(x => dayDiff(x.day, cur.day) <= 4);
    const best = prev.length ? Math.max(...prev.map(x => x.share)) : cur.share;
    const wk = hist.filter(x => dayDiff(x.day, cur.day) <= 7);
    const rise = wk.length > 2 ? (cur.share - wk[0].share) / Math.max(1, dayDiff(wk[0].day, cur.day)) : 0;
    const a = { cur: cur.share, day: cur.day, best, rise, drop: best - cur.share >= 0.1, cause: null, week: Math.max(...hist.map(x => x.share)) };
    if (!a.drop) { a.cause = rise * 7 >= 0.05 ? 'aufbau' : 'dauerhaft'; return a; }
    // Tag mit dem stärksten Rückgang
    const list = [...prev, cur]; let fall = 0; a.fallDay = cur.day;
    for (let i = 1; i < list.length; i++) if (list[i - 1].share - list[i].share > fall) { fall = list[i - 1].share - list[i].share; a.fallDay = list[i].day; }
    const low = Math.min(...list.filter(x => x.day >= a.fallDay).map(x => x.share));
    a.back = cur.share - low >= 0.1; // öffnet bereits wieder
    const at = h ? h.mid.time.indexOf(a.fallDay + 'T08:00') : -1;
    if (at < 24) { a.cause = a.back ? 'erholung' : 'unklar'; return a; }
    const g = h.top.wind_gusts_10m.slice(at, at + 8).filter(v => v != null).sort((x, y) => y - x).slice(0, 3);
    // Ohne vollständiges Wetter keine Ursache raten
    if (g.length < 3 || lost([h.mid], ['temperature_2m', 'precipitation'], at - 24, at + 8) > 3) { a.cause = a.back ? 'erholung' : 'unklar'; return a; }
    let snow = 0, rain = 0, temp = 0;
    for (let i = at - 24; i < at + 8; i++) {
      const wb = h.mid.wet_bulb_temperature_2m?.[i] ?? (h.mid.temperature_2m[i] ?? 0) - 1, p = h.mid.precipitation[i] || 0;
      rain += p * rainShare(wb); snow += p * (1 - rainShare(wb)) * 0.8; temp += (h.mid.temperature_2m[i] ?? 0) / 32;
    }
    a.gust = avg(g); a.snow = snow; a.rain = rain;
    a.cause = a.gust >= 55 ? 'sturm' : snow >= 12 || (snow >= 8 && a.gust >= 48) ? 'schneefall' : rain > 3 || temp > 1 ? 'tauwetter' : a.back ? 'erholung' : 'unklar';
    return a;
  }
  // Sturm mit viel Neuschnee oder hoher Lawinenstufe wirkt wie Neuschnee
  const causeOf = a => a.cause === 'sturm' && (a.snow >= 12 || a.aval >= 4) ? 'schneefall' : a.cause;
  // aval: Lawinenstufe zum Zeitpunkt der Meldung; ab 4 öffnet am Folgetag nur halb so viel wieder (Annahme)
  // fresh: vorhergesagter Neuschnee (cm) in den 24 Stunden vor dem Skitag
  function forecastShare(a, day, gust, fresh) {
    const n = dayDiff(a.day, day), cause = causeOf(a);
    if (n <= 0) return a.cur;
    let s = a.cur;
    if (a.drop) { s += (a.best - a.cur) * RECOVER[cause][Math.min(n, 4) - 1] * (n === 1 && a.aval >= 4 ? 0.5 : 1); }
    // unter 75 % öffnen Gebiete im Schnitt gut 1 Prozentpunkt pro Tag dazu, halb nach eigenem Trend
    if (s < 0.75) s = Math.min(0.75, s + n * (0.006 + 0.5 * clamp(a.rise, 0, 0.03)));
    // Sturm schließt Lifte. Schätzung, angelehnt an Sölden am 25.12.2026: rund 94 km/h, 1 statt 92 % offen
    if (gust != null) s *= lerp(gust, [[75, 1], [80, 0.7], [95, 0.2], [110, 0.1]]);
    // Viel Neuschnee seit dem Vortag (Schätzung). Steckt er schon in der Sperrung von heute, nicht doppelt abziehen
    if (fresh != null && !(n === 1 && a.drop && cause === 'schneefall')) s *= lerp(fresh, [[15, 1], [30, 0.8], [50, 0.5]]);
    return clamp(s, 0, 1);
  }

  // Gesamt: gewichtetes harmonisches Mittel – der schwächste Wert bremst, gute Werte gleichen ihn nicht aus.
  // Fehlende Kriterien werden herausgerechnet, unter 5 Punkten zählt ein Wert als 5.
  function total(c, weights) {
    let w = 0, inv = 0;
    for (const k of Object.keys(c)) if (c[k] != null) { w += weights[k]; inv += weights[k] / Math.max(5, c[k]); }
    return w ? w / inv : null;
  }

  /* rs: {status, totalKm, share, opening, depthCm}; h: {low, mid, high, top}; series: {low, mid, high} */
  function scoreDay(rs, h, day, cfg, series) {
    const mid = h.mid, top = h.top, idx = [];
    mid.time.forEach((t, i) => { const hr = +t.slice(11, 13); if (t.slice(0, 10) === day && hr >= cfg.skiFrom && hr < cfg.skiTo) idx.push(i); });
    if (!idx.length) return null;
    const start = idx[0], c = {}, raw = {};
    const range = (a, b) => { const r = []; for (let i = Math.max(0, a); i < b; i++) r.push(i); return r; };
    const sum = (ix, f) => ix.reduce((s, i) => s + f(i), 0);
    const g = idx.map(i => top.wind_gusts_10m[i]).filter(v => v != null).sort((a, b) => b - a);
    const g3 = g.length ? avg(g.slice(0, 3)) : null;

    // Lücken in den Wetterdaten: Skistunden und für den Schnee die 72 Stunden davor
    const end = idx[idx.length - 1] + 1, zones = [h.low, h.mid, h.high], gaps = {};
    const note = (hs, keys, a) => keys.forEach(k => { const n = lost(hs, [k], a, end); if (n) gaps[k] = n; });
    note(zones, ['temperature_2m', 'precipitation', 'wet_bulb_temperature_2m', 'sunshine_duration'], start - 72);
    note([mid], ['visibility'], start); note([top], ['wind_gusts_10m'], start);
    raw.gaps = Object.keys(gaps).map(k => `${NAMES[k]} (${gaps[k]} Std.)`);
    const snowKeys = ['temperature_2m', 'precipitation'];
    const noSnow = lost(zones, snowKeys, start - 72, end) > 3 || lost(zones, snowKeys, start, end) > 1;
    const noWind = lost([top], ['wind_gusts_10m'], start, end) > 1;
    const noWeather = noWind || lost([mid], [...snowKeys, 'sunshine_duration', 'visibility'], start, end) > 1;

    // 1) Pisten: immer relativ zum ganzen Gebiet, ab 80 % offen volle Punkte
    raw.fresh24 = sum(range(start - 24, start), i => series.mid[i].snow);
    raw.share = rs.status !== 'open' ? null : rs.opening ? forecastShare(rs.opening, day, g3, noSnow ? null : raw.fresh24) : rs.share;
    raw.km = raw.share != null && rs.totalKm ? raw.share * rs.totalKm : null;
    const o = rs.opening, ahead = o ? dayDiff(o.day, day) : 0;
    raw.unsure = !!o?.drop && ahead === 1 && causeOf(o) !== 'sturm'; // Wiederöffnung am Tag nach der Sperrung ist nur geschätzt
    // Schon vor der Sperrung wenig offen: dann fehlt eher Schnee oder die Saison beginnt erst
    raw.early = !!o?.drop && ahead > 0 && !raw.unsure && o.cause !== 'unklar' && (o.week ?? o.best) < 0.5 && raw.share >= o.best - 0.05;
    raw.isForecast = !!rs.opening && dayDiff(rs.opening.day, day) > 0;
    c.piste = raw.share != null ? lerp(raw.share, SHARE_POINTS) : null;

    // 2) Schnee: unterer, mittlerer und oberer Pistenbereich
    const W = { low: 0.25, mid: 0.4, high: 0.35 }, o0 = start - +mid.time[start].slice(11, 13);
    const part = { rain: 0, warm: 0, fresh: 0, loose: 0 }; raw.zone = {};
    for (const z in W) { const p = snowDay(series[z], o0, cfg.skiFrom, cfg.skiTo); raw.zone[z] = p.zone; for (const k in part) part[k] += W[z] * p[k]; }
    for (const k in part) part[k] = Math.round(part[k]) || 0; // ganze Punkte, damit die Rechnung in den Details aufgeht
    part.depth = rs.depthCm != null ? Math.round(lerp(rs.depthCm, DEPTH_CUT)) || 0 : 0;
    [part.report, raw.report] = reportSum(rs.report, 80 + Object.values(part).reduce((a, b) => a + b, 0), rs.depthCm);
    raw.snowPart = part;
    raw.rain48 = sum(range(start - 48, start), i => series.mid[i].rain);
    c.schnee = noSnow ? null : clamp(80 + Object.values(part).reduce((a, b) => a + b, 0), 10, 100);

    // 3) Sicht & Wetter, einschließlich Wind und Kälte
    raw.hours = idx.length;
    raw.sunH = sum(idx, i => (mid.sunshine_duration[i] || 0) / 3600);
    raw.temp = avg(idx.map(i => mid.temperature_2m[i]).filter(v => v != null));
    raw.rainDay = sum(idx, i => series.mid[i].rain);
    raw.snowDay = sum(idx, i => series.mid[i].snow);
    const vis = idx.map(i => mid.visibility[i]).filter(v => v != null);
    raw.vis = vis.length ? [...vis].sort((a, b) => a - b)[Math.floor(vis.length / 2)] : null;
    // jede Skistunde einzeln, der Tag ist der Durchschnitt
    const hours = idx.map(i => ({ hr: +mid.time[i].slice(11, 13), rain: series.mid[i].rain, snow: series.mid[i].snow, gust: top.wind_gusts_10m[i] ?? g3 ?? 0, t: series.mid[i].t, vis: mid.visibility[i] ?? raw.vis ?? 10000, sun: Math.min(1, (mid.sunshine_duration[i] || 0) / 3600) }));
    const wet = hours.filter(x => x.rain >= 0.2);
    raw.rainH = wet.length; raw.rainFrom = wet[0]?.hr ?? null;
    raw.snowH = hours.filter(x => x.rain < 0.2 && x.snow >= 0.5).length;
    raw.fogH = hours.filter(x => x.rain < 0.2 && x.snow < 0.5 && x.vis < 500 && x.sun < 0.5).length;
    // Sicht nur aus den trockenen, wolkigen Stunden ohne Nebel: In der Sonne sagt der Wert wenig und stammt aus einem anderen Modell als die Sonne
    const grey = hours.filter(x => x.sun < 0.5 && x.rain < 0.2 && x.snow < 0.5 && x.vis >= 500).map(x => x.vis).sort((a, b) => a - b);
    raw.greyVis = vis.length && grey.length ? grey[Math.floor(grey.length / 2)] : null;
    raw.gust = noWind ? null : g[0]; raw.gust3 = noWind ? null : g3;
    const base = hours.map(x => hourPoints(x.sun, x.vis, x.rain, x.snow)), windy = hours.map((x, i) => base[i] * windCut(x.gust));
    c.wetter = noWeather ? null : avg(hours.map((x, i) => windy[i] * coldCut(x.t)));
    raw.windLoss = avg(base) - avg(windy); raw.coldLoss = noWeather ? 0 : avg(windy) - c.wetter; // abgezogene Punkte, für die Erklärung

    const rawTotal = total(c, cfg.weights);

    // Einzige Obergrenze: ohne Pistenstand, Schnee- oder Wetterwert ist die Wertung zu unsicher für mehr
    const ko = [], hit = text => ko.push({ k: 'offen', stars: MAX_UNKNOWN, text });
    if (rs.status !== 'closed' && c.piste == null) hit('Pistenstand unbekannt');
    if (c.schnee == null) hit('Schnee nicht bewertbar');
    if (c.wetter == null) hit('Wetter nicht bewertbar');

    let points = rawTotal;
    if (points != null) ko.forEach(x => { points = Math.min(points, capPoints(x.stars)); });
    const closed = rs.status === 'closed';
    return { day, c, raw, rawTotal, points, stars: closed ? 0 : stars(points), closed, ko };
  }

  // Geschlossene ans Ende, dann Punkte, bei Gleichstand der Wert ohne Obergrenze
  function rank(list) {
    return [...list].sort((a, b) => (!a.r - !b.r) || (a.r && b.r
      ? (a.r.closed - b.r.closed) || (pts(b.r.points) - pts(a.r.points)) || (b.r.rawTotal - a.r.rawTotal) : 0));
  }

  const api = { DEFAULTS, SHARE_POINTS, MAX_UNKNOWN, total, split, snowDay, snowReport, hourPoints, windCut, coldCut, scoreDay, analyseOpening, forecastShare, rank, stars, pts, fmt, addDays, dayDiff };
  if (typeof module !== 'undefined') module.exports = api; else root.Score = api;
})(typeof window !== 'undefined' ? window : globalThis);
