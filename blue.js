/* Zusatzinfo „Blaue Pisten“: reine Anzeige, zählt nicht zur Bewertung. */
(function (root) {
  'use strict';
  // Mittlere Breite blauer Pisten in m, gemessen an den Pistenflächen in OpenStreetMap (25.12.2026).
  // Nur Gebiete, in denen rund die Hälfte der blauen Kilometer als Fläche erfasst ist.
  const WIDTH = { 'at/ischgl-silvretta-arena': 36, 'at/serfaus-fiss-ladis': 31, 'ch/laax': 34, 'ch/flumserberg': 30, 'ch/grindelwald-wengen': 18 };
  const KINDS = ['easy', 'intermediate', 'difficult']; // Skirouten zählen nicht als Piste

  // d: Pistenliste von LiftRadar, r: Bericht. Ergebnis: Anteil in %, km (falls bekannt), nach Länge oder Anzahl
  function share(d, r) {
    const l = (d?.slopes || []).filter(x => KINDS.includes(x.difficulty)), len = x => x.length_m || x.map_length_m || 0;
    const sum = a => a.reduce((n, x) => n + len(x), 0), easy = l.filter(x => x.difficulty === 'easy');
    if (l.length && l.filter(len).length >= l.length * 0.8) return { pct: 100 * sum(easy) / sum(l), km: sum(easy) / 1000, by: 'km' };
    if (l.length) return { pct: 100 * easy.length / l.length, km: null, by: 'n' };
    const s = r?.slopes_by_difficulty, n = k => s?.[k]?.total || 0, all = KINDS.reduce((a, k) => a + n(k), 0);
    return all ? { pct: 100 * n('easy') / all, km: null, by: 'n' } : null;
  }
  const stars = p => p >= 50 ? 5 : p >= 40 ? 4 : p >= 30 ? 3 : p >= 20 ? 2 : 1;
  const api = { WIDTH, share, stars };
  if (typeof module !== 'undefined') module.exports = api; else root.Blue = api;
})(typeof window !== 'undefined' ? window : globalThis);
