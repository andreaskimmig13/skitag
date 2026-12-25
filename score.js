/* Bewertungslogik – ohne Oberfläche, damit sie einzeln getestet werden kann. */
(function (root) {
  'use strict';

  const DEFAULTS = {
    weights: { piste: 30, schnee: 30, wetter: 20, wind: 10 },
    skiFrom: 9, skiTo: 16,
    fullKm: 40,
    ko: {
      regen:   { on: true, mm: 1, stars: 1 },
      wind:    { on: true, kmh: 70, hours: 3, stars: 2 },
      betrieb: { on: true, pct: 25, km: 15, stars: 2 },
      schnee:  { on: true, min: 20, stars: 2 },
      nebel:   { on: true, pct: 80, sight: 300, stars: 2 },
      offen:   { on: true, stars: 3 } // kein Pistenstand bekannt
    }
  };

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const stars = p => p == null ? 0 : clamp(Math.floor(p / 20) + 1, 1, 5);
  const capPoints = s => s * 20 - 1;
  function lerp(x, pts) {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
      const [a, b] = pts[i - 1], [c, d] = pts[i];
      return b + (d - b) * (x - a) / (c - a);
    }
    return pts[pts.length - 1][1];
  }

  // Niederschlag nach Temperatur auf Pistenmitte aufteilen: über 1,5 °C Regen, unter 0,5 °C Schnee
  const rainShare = t => clamp(t - 0.5, 0, 1);

  // Schneezustand Stunde für Stunde fortschreiben (Pistenmitte)
  const COND = { powder: 88, fresh: 88, packed: 75, artificial: 58, hard: 52, variable: 50,
    windblown: 50, spring: 45, wet: 38, crust: 35, no_snow: 10 };

  function snowSeries(h, opt) {
    let q = 60, ice = 0, wet = 0;
    const out = [];
    for (let i = 0; i < h.time.length; i++) {
      const t = h.temperature_2m[i], p = h.precipitation[i] || 0;
      const rain = p * rainShare(t), snow = (p - rain) * 0.7; // cm
      q += snow * 3 - rain * 4;
      if (t > 2) q -= (t - 2) * 0.4;
      if (t < -2 && q < 75) q += 0.15;
      if (rain > 0.1 || t > 1.5) wet = Math.min(10, wet + rain * 2 + Math.max(0, t - 1.5) * 0.3);
      if (t < -0.5 && wet > 1) { ice = Math.min(30, ice + wet * 3); wet = 0; }
      if (snow > 0) ice = Math.max(0, ice - snow * 4);
      if (+h.time[i].slice(11, 13) === 3) { // nächtliche Präparierung
        ice *= 0.65;
        if (q < 60) q += (60 - q) * 0.2; else q -= (q - 60) * 0.12;
      }
      q = clamp(q, 10, 100);
      // gemeldeter Zustand vor Ort korrigiert die Rechnung einmalig
      if (opt.condAt === i && COND[opt.cond] != null) { q = (q + COND[opt.cond]) / 2; if (COND[opt.cond] > 60) ice /= 2; }
      const slush = t > 3 ? (t - 3) * 4 : 0;
      out.push({ v: clamp(q - ice - slush, 0, 100), ice, slush, snow, rain });
    }
    return out;
  }

  /* resort: {status:'open'|'closed'|'unknown', openKm,totalKm, openShare, depthCm, cond}
     mid/top: stündliche Reihen; day: 'YYYY-MM-DD' */
  function scoreDay(resort, mid, top, day, cfg, series) {
    const idx = [];
    mid.time.forEach((t, i) => {
      const hr = +t.slice(11, 13);
      if (t.slice(0, 10) === day && hr >= cfg.skiFrom && hr < cfg.skiTo) idx.push(i);
    });
    if (!idx.length) return null;
    const start = idx[0];
    const range = (a, b) => { const r = []; for (let i = Math.max(0, a); i < b; i++) r.push(i); return r; };
    const sum = (ix, f) => ix.reduce((s, i) => s + f(i), 0);
    const c = {}, raw = {};

    // 1) Pisten & Betrieb
    const share = resort.openKm != null && resort.totalKm ? resort.openKm / resort.totalKm : resort.openShare;
    const km = resort.openKm != null ? resort.openKm : (share != null && resort.totalKm ? share * resort.totalKm : null);
    raw.share = share; raw.km = km;
    c.piste = resort.status === 'open' && share != null
      ? 50 * clamp(share, 0, 1) + 50 * clamp((km || 0) / cfg.fullKm, 0, 1) : null;

    // 2) Schnee
    raw.fresh24 = sum(range(start - 24, start), i => series[i].snow);
    raw.rain48 = sum(range(start - 48, start), i => series[i].rain);
    raw.ice = avg(idx.map(i => series[i].ice));
    raw.slush = avg(idx.map(i => series[i].slush));
    let s = avg(idx.map(i => series[i].v));
    if (resort.depthCm != null) s -= resort.depthCm < 20 ? 25 : resort.depthCm < 40 ? 12 : 0;
    c.schnee = clamp(s, 0, 100);

    // 3) Sicht & Wetter
    raw.sunH = sum(idx, i => (mid.sunshine_duration[i] || 0) / 3600);
    raw.temp = avg(idx.map(i => mid.temperature_2m[i]));
    raw.rainDay = sum(idx, i => series[i].rain);
    raw.snowDay = sum(idx, i => series[i].snow);
    const vis = idx.map(i => mid.visibility[i]).filter(v => v != null);
    raw.vis = vis.length ? [...vis].sort((a, b) => a - b)[Math.floor(vis.length / 2)] : null;
    const visScore = vis.length ? avg(vis.map(v => clamp(Math.log(Math.max(v, 200) / 200) / Math.log(25), 0, 1))) : 0.5;
    c.wetter = clamp(100 * (0.5 * raw.sunH / idx.length + 0.5 * visScore)
      - raw.rainDay * 10 - raw.snowDay * 2 - Math.max(0, -12 - raw.temp) * 3, 0, 100);

    // 4) Wind (Mittel der drei stärksten Stunden am Berg)
    const g = idx.map(i => top.wind_gusts_10m[i]).filter(v => v != null).sort((a, b) => b - a);
    raw.gust = g[0];
    c.wind = g.length ? lerp(avg(g.slice(0, 3)), [[30, 100], [50, 60], [70, 20], [85, 0]]) : null;

    // Gesamt: fehlende Kriterien werden herausgerechnet
    let w = 0, total = 0;
    for (const k of Object.keys(cfg.weights)) if (c[k] != null) { w += cfg.weights[k]; total += cfg.weights[k] * c[k]; }
    const rawTotal = w ? total / w : null;

    // Grenzwerte
    const ko = [];
    const K = cfg.ko;
    const hit = (k, text) => ko.push({ k, stars: K[k].stars, text });
    if (K.regen.on && raw.rainDay >= K.regen.mm) hit('regen', `Regen bis Pistenmitte (${fmt(raw.rainDay)} mm)`);
    if (K.wind.on && g.filter(v => v >= K.wind.kmh).length >= K.wind.hours) hit('wind', `Sturmböen bis ${Math.round(g[0])} km/h`);
    if (K.betrieb.on && c.piste != null && share * 100 < K.betrieb.pct && (km == null || km < K.betrieb.km))
      hit('betrieb', km != null ? `Nur ${fmt(km)} km offen` : `Nur ${Math.round(share * 100)} % offen`);
    if (K.schnee.on && c.schnee < K.schnee.min) hit('schnee', 'Schlechter Schnee');
    raw.fogShare = vis.length ? vis.filter(v => v < K.nebel.sight).length / vis.length : 0;
    if (K.nebel.on && vis.length && raw.fogShare * 100 >= K.nebel.pct) hit('nebel', 'Fast ganztags Nebel');
    if (K.offen.on && resort.status !== 'closed' && c.piste == null) hit('offen', 'Pistenstand unbekannt');

    let points = rawTotal;
    if (points != null) ko.forEach(x => { points = Math.min(points, capPoints(x.stars)); });
    const closed = resort.status === 'closed';
    return { day, c, raw, rawTotal, points, stars: closed ? 0 : stars(points), closed, ko };
  }

  function fmt(x) { return (Math.round(x * 10) / 10).toString().replace('.', ','); }

  // Geschlossene ans Ende, dann Punkte, bei Gleichstand der Wert ohne Grenzwert
  function rank(list) {
    return [...list].sort((a, b) => (!a.r - !b.r) || (a.r && b.r
      ? (a.r.closed - b.r.closed) || (Math.round(b.r.points) - Math.round(a.r.points)) || (b.r.rawTotal - a.r.rawTotal) : 0));
  }

  const api = { DEFAULTS, snowSeries, scoreDay, rank, stars, fmt };
  if (typeof module !== 'undefined') module.exports = api; else root.Score = api;
})(typeof window !== 'undefined' ? window : globalThis);
