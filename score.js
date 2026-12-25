/* Bewertungslogik – ohne Oberfläche, damit sie einzeln getestet werden kann. */
(function (root) {
  'use strict';

  const DEFAULTS = {
    weights: { piste: 3, schnee: 3, wetter: 2, wind: 1 }, // Stufen: 0 egal, 1 etwas, 2 wichtig, 3 sehr wichtig
    skiFrom: 9, skiTo: 16,
    ko: {
      regen:   { on: true, mm: 1, stars: 1 },
      wind:    { on: true, kmh: 70, hours: 3, stars: 2 },
      orkan:   { on: true, kmh: 90, stars: 1 }, // gleiche Stundenzahl wie wind
      betrieb: { on: true, pct: 25, stars: 2 },
      schnee:  { on: true, min: 20, stars: 2 },
      nebel:   { on: true, pct: 80, sight: 300, stars: 2 },
      trueb:   { on: true, max: 55, stars: 3 }, // Punkte bei Sicht & Wetter, einschließlich
      sonne:   { on: true, h: 4, stars: 4 }, // unter so vielen Sonnenstunden zur Skizeit
      offen:   { on: true, stars: 3 } // kein Pistenstand bekannt
    }
  };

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

  // Unter 20 Punkten sanft auslaufen (Richtung 10) statt bei 0 abschneiden: sehr nasse Gebiete bleiben vergleichbar
  const softLow = v => v >= 20 ? v : 10 + 10 * Math.exp((v - 20) / 20);

  /* Schneezustand Stunde für Stunde auf einer Höhe.
     F lockerer Neuschnee (cm), U davon ungewalzt auf der Piste (cm), W Nässe 0–1, I Vereisung 0–1, D Abnutzung 0–25 */
  function snowSeries(h, opt = {}) {
    let F = 0, U = 0, W = 0, I = 0, D = 4;
    const out = [];
    let last = h.temperature_2m.find(v => v != null) ?? 0; // fehlende Stunde: letzter bekannter Wert
    for (let i = 0; i < h.time.length; i++) {
      const t = last = h.temperature_2m[i] ?? last, wb = h.wet_bulb_temperature_2m?.[i] ?? t - 1, p = h.precipitation[i] || 0;
      const m = (t + wb) / 2; // trockene Luft bremst das Tauen: Mittel aus Luft- und Feuchttemperatur
      const cc = (h.cloud_cover?.[i] ?? 50) / 100, sun = (h.sunshine_duration[i] || 0) / 3600, hr = +h.time[i].slice(11, 13);
      const rain = p * rainShare(wb), snow = (p - rain) * clamp(0.7 - wb * 0.04, 0.6, 1.1);
      const night = hr < 7 || hr > 17, surface = m - (night ? 3 * (1 - cc) : 0); // klare Nacht kühlt den Schnee aus
      W = clamp(W + rain * 0.05 + Math.max(0, m) * 0.012 + (t > -2 ? sun * 0.012 : 0), 0, 1);
      F = Math.max(0, (F + snow) * (1 - 0.012 - (t > 0 ? 0.03 : 0)) - rain * 2);
      U = Math.max(0, U + snow - rain * 2);
      D = clamp(D + rain * 0.4 + Math.max(0, m - 1) * 0.08 - snow * 0.8, 0, 25);
      if (surface < -0.5 && W > 0) { const z = Math.min(W, 0.04 * -surface); W -= z; I = clamp(I + z * 0.8, 0, 1); }
      if (m > 0.5) I = clamp(I - m * 0.03, 0, 1);
      if (hr === 4) { I *= 0.65; W *= 0.85; D *= 0.93; U = Math.max(0, U - 20); } // Präparierung schafft rund 20 cm (Schätzung)
      if (opt.condAt === i) { // Meldung des Gebiets, zum Zeitpunkt der Meldung
        const c = opt.cond;
        if (c === 'hard' || c === 'crust' || c === 'windblown') I = Math.max(I, 0.35);
        else if (c === 'wet' || c === 'spring') W = Math.max(W, 0.35);
        else if (c === 'packed') { W *= 0.6; I *= 0.6; }
        else if (c === 'powder' || c === 'fresh') F = Math.max(F, 4);
        else if (c === 'no_snow') D = 25;
      }
      const ice = I * Math.exp(-F / 8), dry = clamp(1 - Math.max(0, m) / 2, 0, 1);
      out.push({ v: Math.min(100, softLow(72 + 20 * (1 - Math.exp(-F / 7)) * dry * (1 - W) - 70 * W - 42 * ice - D - Math.min(35, 1.5 * U))),
        F, U, W, I: ice, D, snow, rain });
    }
    return out;
  }

  /* Datenlücken: Anzahl Stunden von a bis b, in denen in einer Höhenlage einer der Werte fehlt */
  function lost(hs, keys, a, b) {
    let n = 0;
    for (let i = Math.max(0, a); i < b; i++) if (hs.some(h => keys.some(k => h[k]?.[i] == null))) n++;
    return n;
  }
  const NAMES = { temperature_2m: 'Temperatur', precipitation: 'Niederschlag', sunshine_duration: 'Sonne', visibility: 'Sicht',
    wind_gusts_10m: 'Wind', wet_bulb_temperature_2m: 'Luftfeuchte', cloud_cover: 'Bewölkung' };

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
    note(zones, ['temperature_2m', 'precipitation', 'wet_bulb_temperature_2m', 'cloud_cover', 'sunshine_duration'], start - 72);
    note([mid], ['visibility'], start); note([top], ['wind_gusts_10m'], start);
    raw.gaps = Object.keys(gaps).map(k => `${NAMES[k]} (${gaps[k]} Std.)`);
    const snowKeys = ['temperature_2m', 'precipitation', 'sunshine_duration'];
    const noSnow = lost(zones, snowKeys, start - 72, end) > 3 || lost(zones, snowKeys, start, end) > 1;
    const noWeather = lost([mid], [...snowKeys, 'visibility'], start, end) > 1;
    const noWind = lost([top], ['wind_gusts_10m'], start, end) > 1;

    // 1) Pisten: immer relativ zum ganzen Gebiet
    raw.fresh24 = sum(range(start - 24, start), i => series.mid[i].snow);
    raw.share = rs.status !== 'open' ? null : rs.opening ? forecastShare(rs.opening, day, g3, noSnow ? null : raw.fresh24) : rs.share;
    raw.km = raw.share != null && rs.totalKm ? raw.share * rs.totalKm : null;
    const o = rs.opening, ahead = o ? dayDiff(o.day, day) : 0;
    raw.unsure = !!o?.drop && ahead === 1 && causeOf(o) !== 'sturm'; // Wiederöffnung am Tag nach der Sperrung ist nur geschätzt
    // Schon vor der Sperrung wenig offen: dann fehlt eher Schnee oder die Saison beginnt erst
    raw.early = !!o?.drop && ahead > 0 && !raw.unsure && o.cause !== 'unklar' && (o.week ?? o.best) < 0.5 && raw.share >= o.best - 0.05;
    raw.isForecast = !!rs.opening && dayDiff(rs.opening.day, day) > 0;
    c.piste = raw.share != null ? 100 * clamp(raw.share, 0, 1) : null;

    // 2) Schnee: unterer, mittlerer und oberer Pistenbereich
    const W = { low: 0.25, mid: 0.4, high: 0.35 };
    let s = 0; raw.zone = {};
    for (const z in W) {
      const q = k => avg(idx.map(i => series[z][i][k])), v = q('v'); s += W[z] * v;
      raw.zone[z] = q('W') > 0.6 ? 'nass und sulzig' : q('W') > 0.3 ? 'weich und feucht' : q('I') > 0.22 ? 'hart bis eisig' : q('U') >= 8 ? 'tief verschneit, nicht gewalzt' : q('F') >= 5 ? 'frisch verschneit' : 'griffig';
    }
    raw.rain48 = sum(range(start - 48, start), i => series.mid[i].rain);
    if (rs.depthCm != null) s -= rs.depthCm < 20 ? 20 : rs.depthCm < 40 ? 8 : 0;
    c.schnee = noSnow ? null : clamp(s, 0, 100);

    // 3) Sicht & Wetter
    raw.hours = idx.length;
    raw.sunH = sum(idx, i => (mid.sunshine_duration[i] || 0) / 3600);
    raw.temp = avg(idx.map(i => mid.temperature_2m[i]).filter(v => v != null));
    raw.rainDay = sum(idx, i => series.mid[i].rain);
    raw.snowDay = sum(idx, i => series.mid[i].snow);
    const vis = idx.map(i => mid.visibility[i]).filter(v => v != null);
    raw.vis = vis.length ? [...vis].sort((a, b) => a - b)[Math.floor(vis.length / 2)] : null;
    const visScore = vis.length ? avg(vis.map(v => clamp(Math.log(Math.max(v, 200) / 200) / Math.log(25), 0, 1))) : 0.5;
    c.wetter = noWeather ? null : clamp(100 * (0.5 * raw.sunH / idx.length + 0.5 * visScore)
      - raw.rainDay * 10 - raw.snowDay * 2 - Math.max(0, -12 - raw.temp) * 3, 0, 100);

    // 4) Wind (Mittel der drei stärksten Stunden am Berg)
    raw.gust = g[0];
    c.wind = g3 != null && !noWind ? lerp(g3, [[30, 100], [50, 60], [70, 20], [85, 0]]) : null;

    const rawTotal = total(c, cfg.weights);

    // Grenzwerte
    const ko = [], K = cfg.ko;
    const hit = (k, text) => ko.push({ k, stars: K[k].stars, text });
    if (K.regen.on && raw.rainDay >= K.regen.mm) hit('regen', `Regen bis Pistenmitte (${fmt(raw.rainDay)} mm)`);
    const orkan = K.orkan.on && g.filter(v => v >= K.orkan.kmh).length >= K.wind.hours;
    if (orkan) hit('orkan', `Schwerer Sturm bis ${Math.round(g[0])} km/h`);
    else if (K.wind.on && g.filter(v => v >= K.wind.kmh).length >= K.wind.hours) hit('wind', `Sturmböen bis ${Math.round(g[0])} km/h`);
    if (K.betrieb.on && raw.share != null && raw.share * 100 < K.betrieb.pct) hit('betrieb', `Nur ${pts(raw.share * 100)} % der Pisten offen`);
    if (K.schnee.on && c.schnee != null && c.schnee < K.schnee.min) hit('schnee', 'Schlechter Schnee');
    raw.fogShare = vis.length ? vis.filter(v => v < K.nebel.sight).length / vis.length : 0;
    if (K.nebel.on && vis.length && raw.fogShare * 100 >= K.nebel.pct) hit('nebel', 'Fast ganztags Nebel');
    if (K.offen.on && rs.status !== 'closed' && c.piste == null) hit('offen', 'Pistenstand unbekannt');
    if (K.offen.on && c.schnee == null) hit('offen', 'Schnee nicht bewertbar');

    // nur melden, wenn nicht schon ein strengerer Grenzwert greift
    if (K.trueb.on && c.wetter != null && pts(c.wetter) <= K.trueb.max && !ko.some(x => x.stars <= K.trueb.stars)) hit('trueb', `Trübes Wetter (${pts(c.wetter)} Punkte)`);

    // wenig Sonne: nur melden, wenn die Wertung sonst höher wäre
    if (K.sonne.on && c.wetter != null && Math.round(raw.sunH * 10) / 10 < K.sonne.h && rawTotal != null && stars(rawTotal) > K.sonne.stars && !ko.some(x => x.stars <= K.sonne.stars)) hit('sonne', `Nur ${fmt(raw.sunH)} h Sonne`);

    let points = rawTotal;
    if (points != null) ko.forEach(x => { points = Math.min(points, capPoints(x.stars)); });
    const closed = rs.status === 'closed';
    return { day, c, raw, rawTotal, points, stars: closed ? 0 : stars(points), closed, ko };
  }

  // Geschlossene ans Ende, dann Punkte, bei Gleichstand der Wert ohne Grenzwert
  function rank(list) {
    return [...list].sort((a, b) => (!a.r - !b.r) || (a.r && b.r
      ? (a.r.closed - b.r.closed) || (pts(b.r.points) - pts(a.r.points)) || (b.r.rawTotal - a.r.rawTotal) : 0));
  }

  const api = { DEFAULTS, total, snowSeries, scoreDay, analyseOpening, forecastShare, rank, stars, pts, fmt, addDays, dayDiff };
  if (typeof module !== 'undefined') module.exports = api; else root.Score = api;
})(typeof window !== 'undefined' ? window : globalThis);
