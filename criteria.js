/* Seite „Kriterien“: erklärt die Bewertung. Beispiele rechnet dieselbe Logik wie das Ranking (score.js).
   Werden dort Grenzen geändert, die Tabellen hier anpassen; test.js prüft beides gegeneinander. */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' ? require('./score.js') : root.Score;

  // [Sterne, Text, Prüfwert]
  const PISTE = [[5, 'ab 80 % offen', 0.8], [4, '60 bis 79 %', 0.6], [3, '40 bis 59 %', 0.4], [2, '20 bis 39 %', 0.2], [1, 'unter 20 %', 0.19]];
  const WIND = [[5, 'bis 40 km/h', 40], [4, 'über 40 bis 50 km/h', 50], [3, 'über 50 bis 60 km/h', 60], [2, 'über 60 bis 70 km/h', 70], [1, 'über 70 km/h', 71]];
  // Beispiele Sicht & Wetter: Sonnenanteil, Sicht in m, Regen mm, Schnee cm
  const WETTER = [['Ganzer Tag Sonne, klare Sicht', 1, 20000, 0, 0], ['Halber Tag Sonne, klare Sicht', 0.5, 20000, 0, 0], ['Bedeckt, klare Sicht', 0, 20000, 0, 0],
    ['Bedeckt, Sicht 1 km', 0, 1000, 0, 0], ['Schneefall 10 cm, Sicht 1 km', 0, 1000, 0, 10], ['Nebel, Sicht unter 200 m', 0, 200, 0, 0]];
  // Beispiele Schnee: letzte Tage als [°C Tag, °C Nacht, Regen/Schnee in mm, Wolken %, von Uhr, bis Uhr]
  const KALT = [-3, -6, 0, 20];
  const SCHNEE = [['Gut 15 cm Neuschnee bis Mitternacht, gewalzt', [[-5, -5, 16.5, 100, 16, 24], [-5, -5, 0, 80]]], ['Seit Tagen kalt und trocken', [KALT]],
    ['15 cm Neuschnee am Morgen, nicht gewalzt', [[-5, -5, 0, 100], [-5, -5, 16.5, 100, 4, 9]]], ['Tagsüber 2 °C, nachts Frost', [[2, -3, 0, 20]]], ['40 cm Neuschnee bis Mitternacht', [[-5, -5, 43, 100, 8, 24], [-5, -5, 0, 80]]], ['Zwei Tage 5 °C, nachts 2 °C', [[5, 2, 0, 20], [5, 2, 0, 20]]],
    ['Gestern 8 mm Regen, dann Frost: eisig', [[4, 3, 8, 100], [-4, -6, 0, 20]]], ['Gestern 8 mm Regen, weiter mild: nass', [[4, 3, 8, 100], [4, 2, 0, 50]]]];

  const weather = (sun, vis, rain, snow) => Math.max(0, Math.min(100, 100 * (0.5 * sun + 0.5 * Math.max(0, Math.min(1, Math.log(vis / 200) / Math.log(25)))) - rain * 10 - snow * 2));
  function snow(last) {
    const h = { time: [], temperature_2m: [], wet_bulb_temperature_2m: [], precipitation: [], sunshine_duration: [], cloud_cover: [] };
    [...Array(7 - last.length).fill(KALT), ...last].forEach(([day, night, p, c, a = 0, b = 24], d) => {
      for (let k = 0; k < 24; k++) {
        const on = k >= 9 && k < 17, t = on ? day : night;
        h.time.push(`2026-01-0${d + 1}T${String(k).padStart(2, '0')}:00`); h.temperature_2m.push(t); h.wet_bulb_temperature_2m.push(t - 2);
        h.precipitation.push(k >= a && k < b ? p / (b - a) : 0); h.sunshine_duration.push(on ? 36 * (100 - c) : 0); h.cloud_cover.push(c);
      }
    });
    const x = S.snowSeries(h).slice(153, 160); return x.reduce((s, v) => s + v.v, 0) / x.length;
  }

  function view(cfg, starHtml) {
    const w = cfg.weights, sum = Object.values(w).reduce((a, b) => a + b, 0), pc = k => (sum ? Math.round(w[k] / sum * 100) : 0) + ' %';
    const st = n => n + (n === 1 ? ' Stern' : ' Sterne'), K = cfg.ko;
    const line = (t, n, p) => `<li><span>${t}</span><span class="r">${p == null ? '' : `<b>${S.pts(p)}</b> `}${starHtml(n)}</span></li>`;
    const ex = (t, p) => line(t, S.stars(p), p);
    const ko = (k, t) => `<li><span>${t}</span><span class="r">${K[k].on ? 'höchstens ' + st(K[k].stars) : 'ausgeschaltet'}</span></li>`;
    const tot = (t, p, s, we, wi) => ex(t, S.total({ piste: p, schnee: s, wetter: we, wind: wi }, w) ?? 0);
    return `<button class="txt" data-go="set">‹ Einstellungen</button><h1>Kriterien</h1>
  <p class="mute">So entstehen die Sterne. Gewichte und Grenzwerte zeigen deine aktuellen Einstellungen. Bewertet wird von ${cfg.skiFrom} bis ${cfg.skiTo} Uhr.</p>
  <h2>Punkte und Sterne</h2><ul class="tab">${[[5, '80 bis 100 Punkte'], [4, '60 bis 79 Punkte'], [3, '40 bis 59 Punkte'], [2, '20 bis 39 Punkte'], [1, 'unter 20 Punkte']].map(x => line(x[1], x[0])).join('')}</ul>
  <h2>Pisten <small>${pc('piste')}</small></h2><p class="mute">Anteil der offenen Pisten am ganzen Gebiet. 1 % offen = 1 Punkt. Für kommende Tage wird der Anteil aus Meldung, Verlauf und Wetter geschätzt. Bei Sturm am Berg sinkt er: bei 80 km/h um etwa 30 %, ab 95 km/h um mindestens 80 %. Eine Sperrung wegen Sturm zählt nur am selben Tag, wegen viel Neuschnee oder ab Lawinenstufe 4 auch noch am Folgetag. Danach gilt wieder der Stand von davor. Nach Tauwetter oder ohne erkennbaren Grund öffnen Pisten langsamer. Sind mehr als 15 cm Neuschnee bis zum Morgen vorhergesagt, sinkt der Anteil: bei 30 cm um 20 %, ab 50 cm um 50 %.</p>
  <ul class="tab">${PISTE.map(x => line(x[1], x[0])).join('')}</ul>
  <h2>Schnee <small>${pc('schnee')}</small></h2><p class="mute">Aus dem Wetter der letzten 6 Tage bis zum Skitag, Stunde für Stunde. Es zählen der untere (25 %), mittlere (40 %) und obere Pistenbereich (35 %).</p>
  <ul class="tab"><li><span>Ausgangswert</span><span class="r">72</span></li><li><span>Neuschnee, solange er kalt und trocken bleibt</span><span class="r">bis +20</span></li><li><span>Ungewalzter Neuschnee, 1,5 je cm</span><span class="r">bis −35</span></li><li><span>Nässe durch Regen, Wärme und Sonne</span><span class="r">bis −70</span></li><li><span>Eis nach Tauen und Frost</span><span class="r">bis −42</span></li><li><span>Abgenutzte Piste</span><span class="r">bis −25</span></li><li><span>Unter 40 cm Schnee am Berg</span><span class="r">−8</span></li><li><span>Unter 20 cm Schnee am Berg</span><span class="r">−20</span></li></ul>
  <p class="mute">Neuschnee hilft nur, solange er gewalzt werden kann. Angenommen sind rund 20 cm pro Nacht bis 4 Uhr früh. Was darüber liegt oder später fällt, kostet Punkte.</p>
  <p class="mute">Trockene Luft bremst das Tauen, klare Nächte lassen den Schnee wieder fest werden. Sehr schlechter Schnee läuft bei etwa 10 Punkten aus. Meldet ein Gebiet selbst den Zustand, fließt das ein.</p>
  <h3>Beispiele</h3><ul class="tab">${SCHNEE.map(x => ex(x[0], snow(x[1]))).join('')}</ul>
  <h2>Sicht &amp; Wetter <small>${pc('wetter')}</small></h2><p class="mute">Je zur Hälfte Sonnenanteil und Sicht (volle Punkte ab 5 km, keine unter 200 m). Abzüge: 10 Punkte je mm Regen, 2 je cm Schneefall, 3 je Grad unter −12 °C.</p>
  <ul class="tab">${WETTER.map(x => ex(x[0], weather(...x.slice(1)))).join('')}</ul>
  <h2>Wind <small>${pc('wind')}</small></h2><p class="mute">Mittel der drei stärksten Böen-Stunden am Berg.</p>
  <ul class="tab">${WIND.map(x => line(x[1], x[0])).join('')}</ul>
  <h2>Gesamtwertung</h2><p class="mute">Der schwächste Wert bremst. Gute Werte gleichen einen schlechten nicht aus.</p>
  <ul class="tab">${tot('Alle vier Werte bei 80', 80, 80, 80, 80)}${tot('Schnee 40, alles andere 90', 90, 40, 90, 90)}${tot('Schnee 15, alles andere 90', 90, 15, 90, 90)}${tot('Pisten 40, alles andere 90', 40, 90, 90, 90)}</ul>
  <h2>Grenzwerte</h2><p class="mute">Trifft einer zu, ist die Gesamtwertung gedeckelt, auch wenn die Punkte höher wären.</p>
  <ul class="tab">${ko('regen', `Regen bis Pistenmitte ab ${S.fmt(K.regen.mm)} mm`)}${ko('wind', `Böen ab ${K.wind.kmh} km/h in mindestens ${K.wind.hours} Std.`)}${ko('orkan', `Böen ab ${K.orkan.kmh} km/h in mindestens ${K.wind.hours} Std.`)}${ko('betrieb', `Weniger als ${K.betrieb.pct} % offen`)}${ko('schnee', `Schnee unter ${K.schnee.min} Punkten`)}${ko('nebel', `Sicht unter ${K.nebel.sight} m in ${K.nebel.pct} % der Zeit`)}${ko('trueb', `Sicht &amp; Wetter bis ${K.trueb.max} Punkte`)}${ko('sonne', `Weniger als ${S.fmt(K.sonne.h)} h Sonne`)}${ko('offen', 'Pistenstand oder Schnee unbekannt')}</ul>
  <h2>Blaue Pisten</h2><p class="mute">Nur zur Information, zählt nicht zur Bewertung. Anteil der blauen an allen Pistenkilometern, ohne Skirouten.</p>
  <ul class="tab">${[[5, 'ab 50 %'], [4, '40 bis 49 %'], [3, '30 bis 39 %'], [2, '20 bis 29 %'], [1, 'unter 20 %']].map(x => line(x[1], x[0])).join('')}</ul>
  <h2>Fehlende Daten</h2><p class="mute">Lücken stehen beim Gebiet. Fehlen mindestens 2 Skistunden, wird das betroffene Kriterium nicht bewertet und die übrigen zählen entsprechend mehr. Beim Schnee gilt das auch ab 4 fehlenden Stunden einschließlich der 3 Tage davor. Pistenmeldungen gelten, wenn sie in den letzten 3 Tagen abgefragt wurden und sich in den letzten 14 Tagen etwas geändert hat.</p>
  <button class="pri" data-go="set">Gewichte und Grenzwerte ändern</button>`;
  }
  const api = { PISTE, WIND, WETTER, SCHNEE, weather, snow, view };
  if (typeof module !== 'undefined') module.exports = api; else root.Criteria = api;
})(typeof window !== 'undefined' ? window : globalThis);
