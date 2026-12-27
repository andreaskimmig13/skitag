/* Skipasspreise (Tageskarte, Kasse), Talstationen und offizielle Pistenpläne (plan = Liste aus Adresse und Beschriftung). Jede Saison von Hand prüfen und erneuern.
   ms = Ort und Postleitzahl der Lokalprognose von MeteoSchweiz (nur Schweiz)
   a = Erwachsener, k9 = Kind 9 Jahre (Jahrgang 2017), k6 = Kind 6 Jahre (Jahrgang 2019/2020), 0 = frei, null = nicht bekannt
   daily = Online-Preise je Tag ab daily.from (Stand CHECKED), kid = Kinderpreis als Anteil davon, auf 0,50 gerundet
   checked = Prüfdatum, falls abweichend von CHECKED
   ab = schwankender Preis, das ist der niedrigste; ca = abgeleiteter Wert, nicht direkt belegt */
(function (root) {
  'use strict';
  const CHECKED = '25.12.2026';
  const HOLIDAYS = ['2026-12-25', '2026-12-26', '2027-01-01', '2027-03-26', '2027-03-29']; // St. Gallen
  const free = 'Kind 6 fährt nur frei, wenn ein Erwachsener gleichzeitig einen Skipass für denselben Zeitraum kauft (ein Kind je Erwachsenem).';
  const LIST = [
    { cc: 'at', re: /solden/, plan: [['https://www.soelden.com/de/aktivitaeten/winter/skifahren-snowboarden/skigebietsinformationen/skigebietsplan-lifte-pisten', 'Pistenplan (interaktiv, mit Download)']], place: 'Sölden', lat: 46.9655, lon: 11.0075, cur: '€', url: 'https://www.soelden.com/winter/ski-area/soelden-skipass-price-list.html', note: 'Online oft günstiger.', p: [
      ['2026-12-05', '2026-12-18', 84.5, 46.5, 2, ['k9']], ['2026-12-19', '2027-01-06', 86.5, 47.5, 2], ['2027-01-07', '2027-01-29', 84.5, 46.5, 2, ['k9']],
      ['2027-01-30', '2027-02-26', 86.5, 47.5, 2], ['2027-02-27', '2027-04-18', 84.5, 46.5, 2, ['k9']]] },
    { cc: 'at', re: /serfaus/, place: 'Serfaus', lat: 47.039, lon: 10.607, cur: '€', url: 'https://www.serfaus-fiss-ladis.at/en/winter-holiday/ski-pass-prices/without-sfl-guest-card-rate', note: 'Preis ohne Gästekarte.', p: [
      ['2026-12-04', '2026-12-18', 73.5, 42, 42], ['2026-12-19', '2027-04-04', 80.5, 52, 52]] },
    { cc: 'ch', re: /grindelwald|jungfrau/, plan: [['https://maps.jungfrau.ch/winter/grindelwald-wengen', 'Pistenplan (interaktiv)']], ms: 'grindelwald/3818', place: 'Grindelwald Terminal', lat: 46.6249, lon: 8.019, cur: 'CHF', url: 'https://www.jungfrau.ch/de-ch/jungfrau-ski-region/skipass-kaufen/', sat: true, p: [
      ['2026-11-21', '2026-12-18', 79, 38, 38], ['2026-12-19', '2027-01-03', 83, 38, 38], ['2027-01-04', '2027-01-29', 79, 38, 38], ['2027-01-30', '2027-02-28', 83, 38, 38], ['2027-03-01', '2027-04-25', 79, 38, 38]] },
    { cc: 'ch', re: /\blaax\b/, plan: [['https://www.laax.com/map?season=winter', 'Pistenplan (interaktiv)']], ms: 'laax-gr/7032', place: 'Laax Murschetg', lat: 46.8206, lon: 9.2655, cur: 'CHF', ab: true, url: 'https://www.laax.com/tickets', p: [['2026-11-28', '2027-04-15', 57, 20, 20]], daily: { from: '2026-12-25', kid: 0.35, a: [92, 111.5, 104, 111.5, 110.5, 109.5, 110,
      104, 95.5, 90, 90.5, 86, 85, 81.5, 79.5, 81, 70.5, 64.5, 64, 64.5, 66, 72.5, 99.5, 76.5, 66, 67, 64.5, 67, 71.5, 83.5, 80.5, 71, 71, 70, 73, 78.5, 87, 83] } },
    // Tagespreise aus dem offiziellen Shop, übernommen über preisalp.ch; null = dort nicht aufgeführt
    { cc: 'ch', re: /\barosa\b|lenzerheide/, plan: [['https://arosalenzerheide.swiss/de/Skigebiet/Skifahren-Snowboarden/Pistenplan', 'Pistenplan (interaktiv, mit Download)']], ms: 'lenzerheide-lai/7078', place: 'Lenzerheide', lat: 46.729, lon: 9.557, cur: 'CHF', ab: true, checked: '26.12.2026', url: 'https://arosalenzerheide.swiss/de/Skigebiet/Bergbahnen/Tickets-Tarife-Winter',
      note: 'An der Kasse kostet die Tageskarte 89 CHF, für Kinder von 6 bis 12 Jahren 29 CHF.', p: [['2026-11-28', '2027-04-11', 35, 11.5, 11.5, ['k9', 'k6']]], daily: { from: '2026-12-26', kid: 29 / 89, kidCa: true, a: [89, 73, 75, 75, 69, 69,
      71, 71, 69, 67, 65, 65, 55, 67, null, null, 58, 54, 55, 61, 68, 69, null, 62, 54, 52, 59, 65, null, 63, 60, null, 58, 56, 64, null, 67, 67] } },
    { cc: 'ch', re: /flumserberg/, plan: [['https://www.flumserberg.ch/de/Winter-erleben/Pistenplan', 'Pistenplan (interaktiv)'], ['https://www.flumserberg.ch/download_2818?locale=de', 'Pistenplan 2026/27 (PDF)']], ms: 'flumserberg-tannenbodenalp/8898', place: 'Flumserberg Tannenboden', lat: 47.0945, lon: 9.29, cur: 'CHF', url: 'https://www.flumserberg.ch/en/information/Tickets-rates/Day-and-multi-day-ski-tickets', p: [['2026-12-01', '2027-04-30', 72, 36, 36]], we: [76, 38, 38], note: 'Montag bis Freitag günstiger als am Wochenende und an Feiertagen.' },
    { cc: 'at', re: /damuls|damuels/, plan: [['https://www.damuels-mellau.at/de/skigebiet-im-herzen-des-bregenzerwaldes.html', 'Pistenplan (Seite)'], ['https://www.damuels-mellau.at/media/Pistenplan-DamuelsMellau-Wi2627-DEUTSCH.pdf', 'Pistenplan 2026/27 (PDF)']], place: 'Damüls', lat: 47.28, lon: 9.891, cur: '€', url: 'https://www.damuels-mellau.at/de/skipass-bis-2-5-tage.html', note: 'Gilt für Damüls-Mellau ohne Faschina.', p: [['2026-12-01', '2027-04-30', 75.5, 42.5, 42.5]] },
    { cc: 'at', re: /montafon/, plan: [['https://winter.intermaps.com/silvretta_montafon?lang=de', 'Pistenplan (interaktiv)']], place: 'Schruns', lat: 47.079, lon: 9.923, cur: '€', ab: true, url: 'https://www.silvretta-montafon.at/en/tickets-prices/winter/day-multi-day-tickets', p: [['2026-11-27', '2027-04-11', 51, 29.5, 29.5]], daily: { from: '2026-12-25', kid: 0.575, kidCa: true, a: [81.5, 82, 82.5, 84.5, 83, 81, 79.5,
      79.5, 77, 76, 76.5, 76, 74.5, 74.5, 74.5, 72.5, 70.5, 68.5, 67.5, 67.5, 70, 74, null, 74.5, 69, 68, 67, 68, 69, 71, 70.5, 68, 68, 68, 69, 69.5, 71.5, 71, 69.5, 69, 70, 69.5, 70.5, 71.5, 71] } },
    { cc: 'at', re: /ischgl/, place: 'Ischgl', lat: 47.0125, lon: 10.2925, cur: '€', url: 'https://www.ischgl.com/en/winter/operating-times-prices/skipass-prices-silvretta', note: 'Kinder unter 8 fahren nur in Begleitung eines Elternteils frei.', p: [['2026-11-26', '2027-05-02', 83, 51, 0]] },
    { cc: 'it', re: /kronplatz|plan de corones/, plan: [['https://winter.intermaps.com/kronplatz?lang=de', 'Pistenplan (interaktiv)'], ['https://www.kronplatz.com/kronplatz/skirama/allgemein/pistenplan/Winterpreisliste_2026-27.pdf', 'Pistenplan 2026/27 (PDF)']], place: 'Reischach', lat: 46.7735, lon: 11.942, cur: '€', url: 'https://www.kronplatz.com/preisewinter', note: free, p: [
      ['2026-11-28', '2026-12-19', 75, 53, 0], ['2026-12-20', '2027-01-09', 83, 58, 0], ['2027-01-10', '2027-01-30', 75, 53, 0], ['2027-01-31', '2027-03-13', 83, 58, 0], ['2027-03-14', '2027-04-11', 75, 53, 0]] },
    { cc: 'it', re: /seiser alm|alpe di siusi|groden|val gardena/, plan: [['https://www.seiseralm.it/de/aktiv/winter/skifahren/skipisten.html', 'Pisten (Seite)'], ['https://www.seiseralm.it/media/4cebba85-7498-45a7-b834-5db9218738b1/20261104120852/sam-skicard2026-low.pdf', 'Pistenplan 2026 (PDF)']], place: 'Seis (Seiser Alm Bahn)', lat: 46.542, lon: 11.562, cur: '€', url: 'https://www.seiseralm.it/de/aktiv/winter/skifahren/skipaesse.html', note: free, p: [
      ['2026-12-04', '2026-12-19', 75, 53, 0], ['2026-12-20', '2027-01-09', 83, 58, 0], ['2027-01-10', '2027-01-30', 75, 53, 0], ['2027-01-31', '2027-03-20', 83, 58, 0], ['2027-03-21', '2027-04-04', 75, 53, 0]] }
  ];
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const find = f => LIST.find(x => x.re.test(norm(f.name)) && (f.key.startsWith('x/') || f.key.startsWith(x.cc + '/'))) || null;
  const curOf = f => find(f)?.cur || (f.key.startsWith('ch/') ? 'CHF' : '€');

  // Preise eines Gebiets an einem Tag; eigene Einträge (f.price) gehen vor
  function price(f, day) {
    const x = find(f), own = f.price || {}, wd = new Date(day + 'T12:00:00Z').getUTCDay(), notes = [];
    const r = { a: null, k9: null, k6: null, ca: [], cur: curOf(f), ab: false, live: false, notes, url: null, own: false, checked: (x && x.checked) || CHECKED };
    const s = x && x.p.find(q => day >= q[0] && day <= q[1]);
    if (s) {
      [r.a, r.k9, r.k6] = x.we && (wd === 0 || wd === 6 || HOLIDAYS.includes(day)) ? x.we : s.slice(2, 5);
      r.ca = s[5] || []; r.ab = !!x.ab;
      const v = x.daily && x.daily.a[Math.round((Date.parse(day) - Date.parse(x.daily.from)) / 864e5)];
      if (v != null) { r.a = v; r.k9 = r.k6 = Math.round(v * x.daily.kid * 2) / 2; r.ab = false; r.live = true; if (x.daily.kidCa) r.ca = ['k9', 'k6']; notes.push(`Online-Preis für diesen Tag, Stand ${r.checked}. Er ändert sich laufend und steigt meist, je näher der Skitag rückt.`); }
      else if (x.daily) notes.push('Der Preis schwankt je nach Tag und Buchung. Für diesen Tag ist nur der niedrigste Preis hinterlegt.');
      if (x.sat && wd === 6) { r.k9 = r.k6 = 0; notes.push('Samstags fahren bis zu drei Kinder (6–15) frei, wenn ein Erwachsener die Tageskarte zum Listenpreis kauft.'); }
      if (x.note) notes.push(x.note);
    }
    if (x) r.url = x.url;
    for (const k of ['a', 'k9', 'k6']) if (own[k] != null) { r[k] = own[k]; r.own = true; r.ca = r.ca.filter(c => c !== k); }
    if (r.own) r.ab = r.live = false;
    r.known = r.a != null || r.k9 != null || r.k6 != null;
    return r;
  }
  const api = { find, price, curOf, CHECKED };
  if (typeof module !== 'undefined') module.exports = api; else root.Prices = api;
})(typeof window !== 'undefined' ? window : globalThis);
