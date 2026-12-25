/* Zusatzwerte für die Detailseite: Temperatur auf 2.000 m, Nullgradgrenze, letzter Schneefall.
   Reine Anzeige, fließt nicht in die Bewertung ein. */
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
  const api = { span, mean, lastSnow };
  if (typeof module !== 'undefined') module.exports = api; else root.Forecast = api;
})(typeof window !== 'undefined' ? window : globalThis);
