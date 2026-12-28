/* Zusatzwerte für die Detailseite: Temperatur auf 2.000 m, Nullgradgrenze, letzter Schneefall (reine Anzeige).
   leastSun geht in die Bewertung ein. */
(function (root) {
  'use strict';
  const MIN = 1; // cm pro Tag, ab denen es als Schneefall zählt
  const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

  // Kleinster und größter Wert zur Skizeit; x: {start: 'YYYY-MM-DD', v: stündlich ab 0 Uhr}
  function span(x, day, from, to) {
    const n = Math.round((Date.parse(day) - Date.parse(x.start)) / 864e5) * 24;
    const v = n < 0 ? [] : x.v.slice(n + from, n + to).filter(y => y != null);
    return v.length ? [Math.min(...v), Math.max(...v)] : null;
  }
  // Mittelwert zur Skizeit
  function mean(x, day, from, to) {
    const n = Math.round((Date.parse(day) - Date.parse(x.start)) / 864e5) * 24;
    const v = n < 0 ? [] : x.v.slice(n + from, n + to).filter(y => y != null);
    return v.length ? v.reduce((s, y) => s + y, 0) / v.length : null;
  }
  // Letzter zusammenhängender Schneefall bis zum Ende des gewählten Skitags
  function lastSnow(x, day, to) {
    const sum = d => {
      const n = Math.round((Date.parse(d) - Date.parse(x.start)) / 864e5) * 24;
      return n < 0 ? null : x.v.slice(n, n + (d === day ? to : 24)).reduce((s, y) => s + (y || 0), 0);
    };
    let d = day, s;
    while ((s = sum(d)) != null && s < MIN) d = add(d, -1);
    if (s == null) return null;
    const end = d; let cm = 0, start = d;
    while ((s = sum(d)) != null && s >= MIN) { cm += s; start = d; d = add(d, -1); }
    return { start, end, cm };
  }
  // Berechneter Neuschnee eines ganzen Tages in cm, null außerhalb der Daten
  function daySnow(x, day) {
    const n = Math.round((Date.parse(day) - Date.parse(x.start)) / 864e5) * 24;
    return n < 0 || n + 24 > x.v.length ? null : x.v.slice(n, n + 24).reduce((s, y) => s + (y || 0), 0);
  }
  // Sonnenstunden je Wettermodell zur Skizeit. Nur bei großer Uneinigkeit [kleinster, größter] Wert, sonst null
  // x: {start, m: [Minuten Sonne je Stunde, eine Liste pro Modell]}, own: Wert, mit dem die App rechnet
  function sunRange(x, day, from, to, own) {
    const n = Math.round((Date.parse(day) - Date.parse(x.start)) / 864e5) * 24, v = own == null ? [] : [own];
    if (n >= 0) for (const m of x.m) { const h = m.slice(n + from, n + to); if (h.length === to - from && h.every(y => y != null)) v.push(h.reduce((a, b) => a + b, 0) / 60); }
    const lo = Math.min(...v), hi = Math.max(...v);
    return v.length > 1 && hi - lo >= 0.35 * (to - from) ? [lo, hi] : null;
  }
  // Sonne je Stunde (Sekunden) nach dem Modell mit der wenigsten Sonne; h: Wetter des Standardmodells, x wie bei sunRange
  function leastSun(h, x) {
    const o = h.time.indexOf(x.start + 'T00:00');
    return h.sunshine_duration.map((own, i) => {
      const v = o < 0 || i < o ? [] : x.m.map(m => m[i - o]).filter(y => y != null);
      return v.length ? Math.min(...v) * 60 : own;
    });
  }
  const api = { MIN, span, mean, lastSnow, daySnow, sunRange, leastSun };
  if (typeof module !== 'undefined') module.exports = api; else root.Forecast = api;
})(typeof window !== 'undefined' ? window : globalThis);
