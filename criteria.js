/* Seite „Kriterien“: erklärt die Bewertung. Beispiele rechnet dieselbe Logik wie das Ranking (score.js).
   Werden dort Regeln geändert, die Tabellen hier anpassen; test.js prüft beides gegeneinander. */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' ? require('./score.js') : root.Score;

  // [Sterne, Text, Prüfwert]
  const PISTE = [[5, 'ab 72 % offen', 0.72], [4, '64 bis 71 %', 0.64], [3, '54 bis 63 %', 0.54], [2, '40 bis 53 %', 0.4], [1, 'unter 40 %', 0.39]];
  // Beispiele Sicht & Wetter: je Skistunde [Sonnenanteil, Sicht in m, Regen mm, Schnee cm, Böen km/h, °C]
  const SUN = [1, 20000, 0, 0], BLOW = [1, 20000, 0, 0, 55], ICY = [1, 20000, 0, 0, 0, -20], STORM = [1, 20000, 0, 0, 70], GREY = [0, 20000, 0, 0], DIM = [0, 1000, 0, 0], RAIN = [0, 5000, 1, 0], day = (n, a, b) => [...Array(7)].map((_, i) => i < n ? a : b);
  const WETTER = [['Ganzer Tag Sonne', day(7, SUN)], ['Bis 15 Uhr Sonne, dann Regen', day(6, SUN, RAIN)], ['Vier Stunden Sonne, dann bedeckt bei klarer Sicht', day(4, SUN, GREY)], ['Sonne, aber Böen um 55 km/h', day(7, BLOW)], ['Sonne, aber −20 °C', day(7, ICY)], ['Bedeckt, hervorragende Sicht', day(7, GREY)],
    ['Bedeckt, schlechte Sicht (1 km)', day(7, DIM)], ['Sonne, aber Böen um 70 km/h', day(7, STORM)], ['Ganzer Tag Regen, Schneefall oder Nebel', day(7, RAIN)]];
  // Beispiele Schnee: Skitag und Vortage als [°C Tag, °C Nacht, Niederschlag in mm]; der letzte Eintrag ist der Skitag
  const KALT = [-3, -6, 0];
  const SCHNEE = [['Gestern 15 cm Neuschnee, kalt', [[-5, -6, 17], [-5, -6, 0]]], ['Seit Tagen kalt und trocken', [KALT]], ['Vor 3 Tagen 8 mm Regen bei 4 °C, seither kalt', [[4, 3, 8], KALT, KALT, KALT]],
    ['Nachts Frost, ab Mittag 4 °C', [[-3, -5, 0], [4, -5, 0]]], ['Gestern 8 mm Regen bei 4 °C, heute Frost', [[4, 3, 8], [-3, -5, 0]]], ['Zwei Tage 4 °C, nachts 1 °C', [[4, 1, 0], [4, 1, 0]]], ['Gestern 8 mm Regen, weiter 4 °C', [[4, 3, 8], [4, 3, 0]]]];

  const weather = d => d.reduce((n, x) => n + S.hourPoints(...x) * S.windCut(x[4] ?? 0) * S.coldCut(x[5] ?? 0), 0) / d.length;
  function snow(last) {
    const h = { time: [], temperature_2m: [], wet_bulb_temperature_2m: [], precipitation: [] }, all = [...Array(5 - last.length).fill(KALT), ...last];
    all.forEach(([d, , p], n) => { for (let k = 0; k < 24; k++) {
      const t = k >= 9 && k < 18 ? d : k < 9 ? all[n][1] : (all[n + 1] || all[n])[1];
      h.time.push(''); h.temperature_2m.push(t); h.wet_bulb_temperature_2m.push(t - 0.5); h.precipitation.push(p / 24);
    } });
    const p = S.snowDay(S.split(h), 96, 9, 16); return Math.max(10, Math.min(100, 80 + p.rain + p.warm + p.fresh + p.loose));
  }

  function view(cfg, starHtml) {
    const w = cfg.weights, sum = Object.values(w).reduce((a, b) => a + b, 0), pc = k => (sum ? Math.round(w[k] / sum * 100) : 0) + ' %';
    const st = n => n + (n === 1 ? ' Stern' : ' Sterne');
    const line = (t, n, p) => `<li><span>${t}</span><span class="r">${p == null ? '' : `<b>${S.pts(p)}</b> `}${starHtml(n)}</span></li>`;
    const ex = (t, p) => line(t, S.stars(p), p);
    const tot = (t, p, s, we) => ex(t, S.total({ piste: p, schnee: s, wetter: we }, w) ?? 0);
    return `<button class="txt" data-go="set">‹ Einstellungen</button><h1>Kriterien</h1>
  <p class="mute">So entstehen die Sterne. Die Prozente zeigen deine aktuelle Gewichtung. Bewertet wird von ${cfg.skiFrom} bis ${cfg.skiTo} Uhr.</p>
  <h2>Punkte und Sterne</h2><ul class="tab">${[[5, '80 bis 100 Punkte'], [4, '60 bis 79 Punkte'], [3, '40 bis 59 Punkte'], [2, '20 bis 39 Punkte'], [1, 'unter 20 Punkte']].map(x => line(x[1], x[0])).join('')}</ul>
  <h2>Pisten <small>${pc('piste')}</small></h2><p class="mute">Anteil der offenen Pisten am ganzen Gebiet. Ab 80 % offen gibt es 100 Punkte, darunter deutlich weniger: 70 % offen = 75 Punkte, 60 % = 50, 40 % = 20. Stammt die Meldung von vor 9 Uhr, zählen Pisten „in Vorbereitung“ danach als voraussichtlich offen. Für kommende Tage wird der Anteil aus Meldung, Verlauf und Wetter geschätzt. Bei Sturm am Berg sinkt er: bei 80 km/h um etwa 30 %, ab 95 km/h um mindestens 80 %. Eine Sperrung wegen Sturm zählt nur am selben Tag, wegen viel Neuschnee oder ab Lawinenstufe 4 auch noch am Folgetag. Danach gilt wieder der Stand von davor. Nach Tauwetter oder ohne erkennbaren Grund öffnen Pisten langsamer. Sind mehr als 15 cm Neuschnee bis zum Morgen vorhergesagt, sinkt der Anteil: bei 30 cm um 20 %, ab 50 cm um 50 %.</p>
  <ul class="tab">${PISTE.map(x => line(x[1], x[0])).join('')}</ul>
  <h2>Schnee <small>${pc('schnee')}</small></h2><p class="mute">Start bei 80 Punkten. Es zählen der Skitag und die 3 Tage davor, jeder Tag zurück nur noch halb so viel. Gerechnet wird für den unteren (25 %), mittleren (40 %) und oberen Pistenbereich (35 %).</p>
  <ul class="tab"><li><span>Regen, je mm</span><span class="r">−3,5</span></li><li><span>Wärme, je Grad Feuchttemperatur über 0 °C</span><span class="r">−8</span></li><li><span>Neuschnee, je cm (solange es kalt bleibt)</span><span class="r">+0,5, bis +7</span></li><li><span>Neuschnee, der nicht mehr gewalzt wird, je cm</span><span class="r">−1</span></li><li><span>Wenig Schnee am Berg: 50 cm</span><span class="r">−5</span></li><li><span>40 cm</span><span class="r">−10</span></li><li><span>20 cm und weniger</span><span class="r">−20</span></li><li><span>Gebiet meldet (überwiegend) harten oder nassen Schnee</span><span class="r">−20</span></li><li><span>Gebiet meldet Pulver, ab 60 cm am Berg</span><span class="r">bis +10</span></li></ul>
  <p class="mute"><b>Meldung des Gebiets:</b> Sie zählt nur für heute und morgen und nur, wenn sie von heute oder gestern ist. Pulver hebt den Wert höchstens auf 60 Punkte. Bei gemischten Meldungen zählt „überwiegend hart“ oder „überwiegend nass“ als Abzug. „Überwiegend Pulver, teils hart“ und andere Angaben ändern nichts. Bei zusammengerechneten Gebieten wie Arosa Lenzerheide zählt die Meldung eines Orts nur mit seinem Anteil an den Pistenkilometern. Viele Gebiete melden keinen Schneezustand.</p>
  <p class="mute"><b>Feuchttemperatur:</b> Das ist die Lufttemperatur abzüglich der Kühlung durch Verdunstung. Bei trockener Luft liegt sie oft mehrere Grad tiefer, der Schnee schmilzt dann kaum. Bei feuchter Luft oder Regen ist sie fast gleich.</p>
  <p class="mute"><b>Die Nacht zählt mit:</b> Nach einer Frostnacht (Feuchttemperatur ab −3 °C im Mittel) ist die Piste bis 12 Uhr fest. Wärme am Skitag zählt dann erst ab Mittag. Bleibt es nachts über 0 °C, gibt es zusätzlich Abzug.</p>
  <p class="mute"><b>Nur anteilig:</b> Sulz, Regen oder Schneefall am Nachmittag kosten nur so viel, wie vom Skitag noch übrig ist. Walzen schafft etwa 20 cm Neuschnee bis 4 Uhr früh.</p>
  <h3>Beispiele bei feuchter Luft</h3><ul class="tab">${SCHNEE.map(x => ex(x[0], snow(x[1]))).join('')}</ul>
  <h2>Sicht &amp; Wetter <small>${pc('wetter')}</small></h2><p class="mute">Jede Skistunde bekommt Punkte, der Tag ist der Durchschnitt.</p>
  <ul class="tab"><li><span>Sonne</span><span class="r">100</span></li><li><span>Bedeckt, Sicht 10 km und mehr</span><span class="r">50</span></li><li><span>Bedeckt, Sicht 1 km und weniger</span><span class="r">20</span></li><li><span>Nebel (Sicht unter 500 m)</span><span class="r">0</span></li><li><span>Schneefall ab 0,5 cm oder Regen ab 0,2 mm</span><span class="r">0</span></li></ul>
  <p class="mute"><b>Wind und Kälte:</b> Starke Böen am Berg und große Kälte senken die Punkte der jeweiligen Stunde.</p>
  <ul class="tab">${[['Böen bis 40 km/h', S.windCut(40)], ['Böen um 55 km/h', S.windCut(55)], ['Böen um 70 km/h', S.windCut(70)], ['Böen ab 80 km/h', S.windCut(80)], ['Bis −10 °C auf Pistenmitte', S.coldCut(-10)], ['Ab −20 °C', S.coldCut(-20)]].map(x => `<li><span>${x[0]}</span><span class="r">${x[1] === 1 ? 'kein Abzug' : '−' + Math.round(100 - x[1] * 100) + ' %'}</span></li>`).join('')}</ul>
  <p class="mute"><b>Sonne:</b> Die App vergleicht drei Wettermodelle (Deutschland, Europa, Schweiz) und rechnet je Stunde mit dem niedrigsten Wert. In den Bergen sagen alle drei eher zu viel Sonne voraus. Das Schweizer Modell reicht nur 5 Tage und nur für den Alpenraum.</p>
  <h3>Beispiele</h3><ul class="tab">${WETTER.map(x => ex(x[0], weather(x[1]))).join('')}</ul>
  <h2>Gesamtwertung</h2><p class="mute">Der schwächste Wert bremst. Gute Werte gleichen einen schlechten nicht aus.</p>
  <ul class="tab">${tot('Alle drei Werte bei 80', 80, 80, 80)}${tot('Schnee 40, alles andere 90', 90, 40, 90)}${tot('Schnee 15, alles andere 90', 90, 15, 90)}${tot('Pisten 40, alles andere 90', 40, 90, 90)}</ul>
  <p class="mute">Einzige Obergrenze: Ist der Pistenstand, der Schnee oder das Wetter nicht bekannt, gibt es höchstens ${S.MAX_UNKNOWN} Sterne.</p>
  <h2>Blaue Pisten</h2><p class="mute">Nur zur Information, zählt nicht zur Bewertung. Anteil der blauen an allen Pistenkilometern, ohne Skirouten.</p>
  <ul class="tab">${[[5, 'ab 50 %'], [4, '40 bis 49 %'], [3, '30 bis 39 %'], [2, '20 bis 29 %'], [1, 'unter 20 %']].map(x => line(x[1], x[0])).join('')}</ul>
  <h2>Fehlende Daten</h2><p class="mute">Lücken stehen beim Gebiet. Fehlen mindestens 2 Skistunden, wird das betroffene Kriterium nicht bewertet und die übrigen zählen entsprechend mehr. Beim Schnee gilt das auch ab 4 fehlenden Stunden einschließlich der 3 Tage davor. Pistenmeldungen gelten, wenn sie in den letzten 3 Tagen abgefragt wurden und sich in den letzten 14 Tagen etwas geändert hat.</p>
  <button class="pri" data-go="set">Gewichtung ändern</button>`;
  }
  const api = { PISTE, WETTER, SCHNEE, weather, snow, view };
  if (typeof module !== 'undefined') module.exports = api; else root.Criteria = api;
})(typeof window !== 'undefined' ? window : globalThis);
