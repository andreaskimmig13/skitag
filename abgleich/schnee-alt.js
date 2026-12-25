/* Frühere Schneerechnung (bis 25.12.2026, Stunde für Stunde über 6 Tage). Nur noch für den täglichen Abgleich,
   um alte und neue Rechnung an gemeldeten Schneezuständen zu vergleichen. */
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), rainShare = wb => clamp(wb - 0.3, 0, 1);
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
module.exports = { snowSeries };
