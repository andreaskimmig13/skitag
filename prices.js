/* Skipasspreise (Tageskarte, Kasse) und Talstationen. Jede Saison von Hand prüfen und erneuern.
   a = Erwachsener, k9 = Kind 9 Jahre (Jahrgang 2017), k6 = Kind 6 Jahre (Jahrgang 2019/2020), 0 = frei, null = nicht bekannt
   ab = schwankender Preis, das ist der niedrigste; ca = abgeleiteter Wert, nicht direkt belegt */
(function (root) {
  'use strict';
  const CHECKED = '25.12.2026';
  const HOLIDAYS = ['2026-12-25', '2026-12-26', '2027-01-01', '2027-03-26', '2027-03-29']; // St. Gallen
  const free = 'Kind 6 fährt nur frei, wenn ein Erwachsener gleichzeitig einen Skipass für denselben Zeitraum kauft (ein Kind je Erwachsenem).';
  const LIST = [
    { cc: 'at', re: /solden/, place: 'Sölden', lat: 46.9655, lon: 11.0075, cur: '€', url: 'https://www.soelden.com/winter/ski-area/soelden-skipass-price-list.html', note: 'Online oft günstiger.', p: [
      ['2026-12-05', '2026-12-18', 84.5, 46.5, 2, ['k9']], ['2026-12-19', '2027-01-06', 86.5, 47.5, 2], ['2027-01-07', '2027-01-29', 84.5, 46.5, 2, ['k9']],
      ['2027-01-30', '2027-02-26', 86.5, 47.5, 2], ['2027-02-27', '2027-04-18', 84.5, 46.5, 2, ['k9']]] },
    { cc: 'at', re: /serfaus/, place: 'Serfaus', lat: 47.039, lon: 10.607, cur: '€', url: 'https://www.serfaus-fiss-ladis.at/en/winter-holiday/ski-pass-prices/without-sfl-guest-card-rate', note: 'Preis ohne Gästekarte.', p: [
      ['2026-12-04', '2026-12-18', 73.5, 42, 42], ['2026-12-19', '2027-04-04', 80.5, 52, 52]] },
    { cc: 'ch', re: /grindelwald|jungfrau/, place: 'Grindelwald Terminal', lat: 46.6249, lon: 8.019, cur: 'CHF', url: 'https://www.jungfrau.ch/de-ch/jungfrau-ski-region/skipass-kaufen/', sat: true, p: [
      ['2026-11-21', '2026-12-18', 79, 38, 38], ['2026-12-19', '2027-01-03', 83, 38, 38], ['2027-01-04', '2027-01-29', 79, 38, 38], ['2027-01-30', '2027-02-28', 83, 38, 38], ['2027-03-01', '2027-04-25', 79, 38, 38]] },
    { cc: 'ch', re: /\blaax\b/, place: 'Laax Murschetg', lat: 46.8206, lon: 9.2655, cur: 'CHF', ab: true, url: 'https://www.laax.com/tickets', note: 'Der Preis schwankt je nach Tag und Buchung, an Ferientagen ist er meist deutlich höher.', p: [['2026-11-28', '2027-04-15', 59, 20.5, 20.5]] },
    { cc: 'ch', re: /flumserberg/, place: 'Flumserberg Tannenboden', lat: 47.0945, lon: 9.29, cur: 'CHF', url: 'https://www.flumserberg.ch/en/information/Tickets-rates/Day-and-multi-day-ski-tickets', p: [['2026-12-01', '2027-04-30', 72, 36, 36]], we: [76, 38, 38], note: 'Montag bis Freitag günstiger als am Wochenende und an Feiertagen.' },
    { cc: 'at', re: /damuls|damuels/, place: 'Damüls', lat: 47.28, lon: 9.891, cur: '€', url: 'https://www.damuels-mellau.at/de/skipass-bis-2-5-tage.html', note: 'Gilt für Damüls-Mellau ohne Faschina.', p: [['2026-12-01', '2027-04-30', 75.5, 42.5, 42.5]] },
    { cc: 'at', re: /montafon/, place: 'Schruns', lat: 47.079, lon: 9.923, cur: '€', ab: true, url: 'https://www.silvretta-montafon.at/en/tickets-prices/winter/day-multi-day-tickets', note: 'Der Preis schwankt je nach Tag und Buchung, an Ferientagen ist er meist deutlich höher.', p: [['2026-11-27', '2027-04-11', 51, 29.5, 29.5]] },
    { cc: 'it', re: /kronplatz|plan de corones/, place: 'Reischach', lat: 46.7735, lon: 11.942, cur: '€', url: 'https://www.kronplatz.com/preisewinter', note: free, p: [
      ['2026-11-28', '2026-12-19', 75, 53, 0], ['2026-12-20', '2027-01-09', 83, 58, 0], ['2027-01-10', '2027-01-30', 75, 53, 0], ['2027-01-31', '2027-03-13', 83, 58, 0], ['2027-03-14', '2027-04-11', 75, 53, 0]] },
    { cc: 'it', re: /seiser alm|alpe di siusi|groden|val gardena/, place: 'Seis (Seiser Alm Bahn)', lat: 46.542, lon: 11.562, cur: '€', url: 'https://www.seiseralm.it/de/aktiv/winter/skifahren/skipaesse.html', note: free, p: [
      ['2026-12-20', '2027-01-09', 83, 58, 0, ['k9']], ['2027-01-31', '2027-03-20', 83, 58, 0, ['k9']]] }
  ];
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const find = f => LIST.find(x => x.re.test(norm(f.name)) && (f.key.startsWith('x/') || f.key.startsWith(x.cc + '/'))) || null;
  const curOf = f => find(f)?.cur || (f.key.startsWith('ch/') ? 'CHF' : '€');

  // Preise eines Gebiets an einem Tag; eigene Einträge (f.price) gehen vor
  function price(f, day) {
    const x = find(f), own = f.price || {}, wd = new Date(day + 'T12:00:00Z').getUTCDay(), notes = [];
    const r = { a: null, k9: null, k6: null, ca: [], cur: curOf(f), ab: false, notes, url: null, own: false };
    const s = x && x.p.find(q => day >= q[0] && day <= q[1]);
    if (s) {
      [r.a, r.k9, r.k6] = x.we && (wd === 0 || wd === 6 || HOLIDAYS.includes(day)) ? x.we : s.slice(2, 5);
      r.ca = s[5] || []; r.ab = !!x.ab;
      if (x.sat && wd === 6) { r.k9 = r.k6 = 0; notes.push('Samstags fahren bis zu drei Kinder (6–15) frei, wenn ein Erwachsener die Tageskarte zum Listenpreis kauft.'); }
      if (x.note) notes.push(x.note);
    }
    if (x) r.url = x.url;
    for (const k of ['a', 'k9', 'k6']) if (own[k] != null) { r[k] = own[k]; r.own = true; r.ca = r.ca.filter(c => c !== k); }
    if (r.own) r.ab = false;
    r.known = r.a != null || r.k9 != null || r.k6 != null;
    return r;
  }
  const api = { find, price, curOf, CHECKED };
  if (typeof module !== 'undefined') module.exports = api; else root.Prices = api;
})(typeof window !== 'undefined' ? window : globalThis);
