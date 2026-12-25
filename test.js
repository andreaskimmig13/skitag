const S = require('./score.js'), A = require('assert');
function wx(f = () => ({})) { const h = { time: [], temperature_2m: [], wet_bulb_temperature_2m: [], precipitation: [], wind_gusts_10m: [], visibility: [], sunshine_duration: [], cloud_cover: [] };
  for (let i = 0; i < 14 * 24; i++) { const d = new Date(Date.UTC(2026, 11, 19, i)).toISOString().slice(0, 16), day = +d.slice(11, 13) >= 8 && +d.slice(11, 13) < 16;
    const x = { t: -5, p: 0, g: 20, v: 20000, s: day ? 3600 : 0, c: 0, ...(f ? f(d) : {}) };
    h.time.push(d); h.temperature_2m.push(x.t); h.wet_bulb_temperature_2m.push(x.t - 1); h.precipitation.push(x.p); h.wind_gusts_10m.push(x.g); h.visibility.push(x.v); h.sunshine_duration.push(x.s); h.cloud_cover.push(x.c); } return h; }
const cfg = S.DEFAULTS, D = '2026-12-28', full = { status: 'open', share: 0.95, totalKm: 100 };
const run = (rs, f, c = cfg, day = D) => { const w = wx(f), s = S.snowSeries(w); return S.scoreDay(rs, { low: w, mid: w, high: w, top: w }, day, c, { low: s, mid: s, high: s }); };
const on = o => d => d.startsWith(D) ? o : {}, has = (r, k) => r.ko.some(x => x.k === k);
let r = run(full); A(r.stars === 5 && !r.ko.length, 'Traumtag');
r = run(full, on({ t: 4, p: 1 })); A.equal(r.stars, 1); A(has(r, 'regen'));
r = run(full, on({ t: -4, p: 1 })); A(!has(r, 'regen'));
r = run(full, on({ g: 80 })); A.equal(r.stars, 2); A(has(r, 'wind'));
r = run(full, d => d === D + 'T10:00' ? { g: 90 } : {}); A(!r.ko.length);
r = run(full, on({ v: 100, s: 0 })); A(has(r, 'nebel'));
// rein relativ: gleiche Quote = gleiche Punkte, egal wie groß
A.equal(run({ status: 'open', share: 0.4, totalKm: 300 }).c.piste, run({ status: 'open', share: 0.4, totalKm: 3 }).c.piste);
A(has(run({ status: 'open', share: 0.2, totalKm: 300 }), 'betrieb'));
r = run({ status: 'unknown' }); A.equal(r.stars, 3);
A(run({ status: 'closed' }).closed);
const c = JSON.parse(JSON.stringify(cfg)); c.ko.regen.mm = 20; A(!has(run(full, on({ t: 4, p: 1 }), c), 'regen'));
c.weights = { piste: 0, schnee: 0, wetter: 0, wind: 0 }; A.equal(run(full, null, c).stars, 0);
// Trübes Wetter: ohne Sonne höchstens 3 Sterne
r = run(full, on({ s: 0 })); A(r.c.wetter === 50 && r.stars === 3 && has(r, 'trueb'), JSON.stringify(r.c)); r = run(full, on({ s: 720 })); A(S.pts(r.c.wetter) === 60 && r.stars >= 4 && !has(r, 'trueb'));
r = run(full, on({ v: 100, s: 0 })); A(has(r, 'nebel') && !has(r, 'trueb'));
// Wenig Sonne: unter 4 h höchstens 4 Sterne, nur wenn es sonst mehr wären
r = run(full, on({ s: 1980 })); A(has(r, 'sonne') && r.stars === 4 && S.pts(r.points) === 79, JSON.stringify([r.rawTotal, r.ko])); r = run(full, on({ s: 2100 })); A(!has(r, 'sonne') && r.stars === 5);
A(Math.abs(S.total({ piste: 81, schnee: 81, wetter: 70, wind: 100 }, cfg.weights) - S.total({ piste: 81, schnee: 81, wetter: 70, wind: 100 }, { piste: 30, schnee: 30, wetter: 20, wind: 10 })) < 1e-9, 'Stufen = alte Gewichte');
// Schwächster Wert bremst: nasser Schnee lässt sich nicht durch Sonne ausgleichen
r = run(full, on({ t: 6 })); A(r.c.schnee < 40 && r.c.wetter > 90 && r.rawTotal < 60, 'nasser Schnee ' + r.rawTotal);
r = run(full); { const v = Object.values(r.c); A(r.rawTotal >= Math.min(...v) && r.rawTotal <= Math.max(...v)); }
// Schnee
const q = f => run(full, f).c.schnee, y = '2026-12-27';
const Q = { kalt: q(), pulver: q(d => d.startsWith(y) ? { p: 1 } : {}), warm: q(on({ t: 6 })), regenFrost: q(d => d.startsWith(y) ? { t: 4, p: 1 } : {}), tauwoche: q(d => d >= '2026-12-25' ? { t: 6, p: .3 } : {}) };
A(Q.pulver > Q.kalt && Q.kalt > Q.warm && Q.warm > Q.tauwoche && Q.kalt > Q.regenFrost, JSON.stringify(Q));
// Text passt zur Nässe: aufgeweicht = höchstens 3 Sterne, durchnässt = höchstens 2
r = run(full, on({ t: 3 })); A.equal(r.raw.zone.mid, 'weich und feucht'); A(S.stars(r.c.schnee) <= 3, 'weich ' + r.c.schnee);
r = run(full, d => d >= y ? { t: 3 } : {}); A.equal(r.raw.zone.mid, 'nass und sulzig'); A(S.stars(r.c.schnee) <= 2, 'nass ' + r.c.schnee);
// Tagelanges Tauwetter: 10–15 Punkte statt 0, Grenzwert greift weiter, schlimmer bleibt schlechter
r = run(full, d => d >= y ? { t: 8 } : {}); A(r.c.schnee >= 10 && r.c.schnee <= 15 && has(r, 'schnee') && r.stars <= 2, 'Tauwetter ' + r.c.schnee);
A(run(full, d => d >= '2026-12-24' ? { t: 8, p: .3 } : {}).c.schnee < r.c.schnee);
// Datenlücken: nennen und nicht bewerten statt Ersatzwerte raten
A.equal(run(full).raw.gaps.length, 0);
r = run(full, on({ p: null })); A(r.c.schnee === null && r.c.wetter === null && r.c.wind != null && r.stars <= 3 && r.raw.gaps[0].startsWith('Niederschlag'), JSON.stringify(r.raw.gaps));
r = run(full, on({ v: null })); A(r.c.wetter === null && r.c.schnee != null && !has(r, 'nebel') && r.raw.gaps.join() === 'Sicht (7 Std.)');
r = run(full, on({ g: null })); A(r.c.wind === null && r.c.wetter != null);
r = run(full, on({ t: null })); A(r.c.schnee === null && !has(r, 'schnee') && Number.isFinite(r.points));
r = run(full, d => d === D + 'T10:00' ? { t: null, p: null } : {}); A(r.c.schnee != null && r.c.wetter != null && r.raw.gaps.length); // eine Stunde: überbrückt, aber genannt
r = run(full, d => d.startsWith(y) ? { p: null } : {}); A(r.c.schnee === null && r.c.wetter != null);
r = run(full, on({ t: null, p: null, g: null, v: null, s: null, c: null })); A(r.points <= 59 && Number.isFinite(r.points));
// Trockene Luft bremst das Tauen
{ const w = wx(d => d >= D ? { t: 5 } : {}), dry = { ...w, wet_bulb_temperature_2m: w.temperature_2m.map(t => t > 0 ? 0 : t - 1) };
  const at = w.time.indexOf(D + 'T12:00'), a = S.snowSeries(w)[at], b = S.snowSeries(dry)[at]; A(b.W < a.W && b.v > a.v, 'trocken ' + b.v + ' / feucht ' + a.v); }
// Neuschnee: bis etwa 20 cm über Nacht gut, viel oder nach dem Walzen schlechter; Kälte allein bringt nichts
{ const f = (von, bis, cm) => run(full, d => d >= von && d < bis ? { p: cm / 0.94 / ((Date.parse(bis + ':00Z') - Date.parse(von + ':00Z')) / 36e5) } : {}).c.schnee, n0 = y + 'T12:00', n4 = D + 'T04:00', n9 = D + 'T09:00';
  const v = { kein: q(), n10: f(n0, n4, 10), n20: f(n0, n4, 20), n40: f(n0, n4, 40), frueh10: f(n4, n9, 10), frueh20: f(n4, n9, 20) };
  A(v.n10 > v.kein && v.n20 > v.kein && v.n40 < v.kein && v.frueh10 < v.n10 && v.frueh20 < v.frueh10, JSON.stringify(v)); console.log(v);
  A(Math.abs(run(full, () => ({ t: -2 })).c.schnee - run(full, () => ({ t: -10 })).c.schnee) < 5); }
// Sturm: ab 90 km/h höchstens 1 Stern, Prognose der offenen Pisten bricht ein
r = run(full, on({ g: 95 })); A.equal(r.stars, 1); A(has(r, 'orkan') && !has(r, 'wind'));
{ const o = S.analyseOpening([{ day: '2026-12-26', share: .9 }, { day: '2026-12-27', share: .9 }]), f = g => S.forecastShare(o, D, g); A(f(70) === .9 && f(80) < .7 && f(95) < .2 && f(120) > 0); }
// Prognose der Öffnung
const H = v => v.map((share, i) => ({ day: S.addDays('2026-12-24', i + 1 - v.length), share })), an = (v, f) => { const w = wx(f); return S.analyseOpening(H(v), { mid: w, top: w }); };
let a = an([.86, .86, .86, .86, .42], d => d.startsWith('2026-12-24') ? { p: 1.2 } : {}); A.equal(a.cause, 'schneefall');
let f = [0, 1, 2, 3, 4].map(n => S.forecastShare(a, S.addDays('2026-12-24', n), 20)); A(f[0] === .42 && f[1] > .65 && f[2] > f[1] && f[4] <= .87, f.join());
A.equal(an([.86, .86, .4], d => d.startsWith('2026-12-24') ? { g: 75 } : {}).cause, 'sturm');
A.equal(an([.86, .86, .4], d => d >= '2026-12-23' ? { t: 5 } : {}).cause, 'tauwetter');
A.equal(an([.86, .86, .4]).cause, 'unklar');
A.equal(an([.86, .86, .42, .65]).cause, 'erholung');
A.equal(an([.86, .86, .42], d => d.startsWith('2026-12-24') ? { p: .8, g: 50 } : {}).cause, 'schneefall');
a = an([.4, .4, .4, .4, .4]); A.equal(a.cause, 'dauerhaft'); A(S.forecastShare(a, '2026-12-28', 20) < .45);
a = an([.3, .33, .36, .4, .45]); A.equal(a.cause, 'aufbau'); A(S.forecastShare(a, '2026-12-26', 20) > .47);
A.equal(S.forecastShare(an([.9, .9]), '2026-12-28', 20), .9);
A.deepEqual(S.rank([{ n: 1, r: { closed: true, points: 99, rawTotal: 99 } }, { n: 2, r: { closed: false, points: 20, rawTotal: 20 } }]).map(x => x.n), [2, 1]);
// Seite „Kriterien“ stimmt mit der echten Bewertung überein
const Kr = require('./criteria.js');
for (const [n, t, x] of Kr.PISTE) A.equal(S.stars(run({ status: 'open', share: x, totalKm: 100 }).c.piste + 1e-9), n, t);
for (const [n, t, x] of Kr.WIND) A.equal(S.stars(run(full, on({ g: x })).c.wind + 1e-9), n, t);
for (const [t, s, v, p, sn] of Kr.WETTER) if (!sn) A(Math.abs(run(full, on({ t: -4, s: s * 3600, v, p })).c.wetter - Kr.weather(s, v, p, sn)) < 1e-6, t);
{ const p = Kr.SCHNEE.map(x => Kr.snow(x[1])); A(p.every((v, i) => !i || v < p[i - 1] + 1), p.join()); console.log('Schnee-Beispiele', p.map(Math.round).join(' ')); }
A(!/undefined|NaN/.test(Kr.view(cfg, n => '*'.repeat(n))));
// Sperrung: Sturm nur am selben Tag, Neuschnee und Lawinenstufe 4 auch am Folgetag, danach der Stand davor
{ const o = { cur: .01, best: .92, day: '2026-12-25', drop: true, cause: 'sturm', rise: 0 }, f = (n, x, fresh) => S.forecastShare({ ...o, ...x }, S.addDays(o.day, n), 20, fresh);
  const N = { cause: 'schneefall' }; A.equal(f(0), .01); A.equal(f(1), .92); A(f(1, N) > .55 && f(1, N) < .65); A.equal(f(2, N), .92); A.equal(f(5, { ...N, aval: 4 }), .92);
  A(f(1, { aval: 4 }) < .4 && f(2, { aval: 4 }) === .92 && f(1, { snow: 30 }) < .65 && f(2, { cause: 'unklar' }) < .4);
  A(f(3, {}, 30) < .75 && f(3, {}, 10) === .92 && f(1, N, 40) === f(1, N)); // vorhergesagter Neuschnee, nicht doppelt
  const z = (d, x) => run({ status: 'open', share: .01, totalKm: 100, opening: { ...o, ...x } }, null, cfg, d).raw;
  A(z('2026-12-26', N).unsure && !z('2026-12-26').unsure && !z('2026-12-27', N).unsure && !z('2026-12-25', N).unsure && !run(full).raw.unsure);
  const L = { ...N, best: .35, week: .35 }, C = require('./comment.js'), l = run({ status: 'open', share: .01, totalKm: 100, opening: { ...o, ...L } }, null, cfg, '2026-12-30');
  A(l.raw.early && !z('2026-12-25', L).early && !z('2026-12-30', { ...L, week: .9 }).early); A(!/Sperrung/.test(C.short(l, {}) + C.long(l, {}))); console.log(C.short(l, {}), '|', C.long(l, {})); }
// Angezeigte Punkte passen immer zu den Sternen
for (let p = 0; p <= 100; p += 0.1) A.equal(S.stars(p), Math.min(5, Math.floor(S.pts(p) / 20) + 1)); A.equal(S.pts(0.29 * 100), 29);
// Kommentare
const N = require('./comment.js'), rsF = { totalKm: 100 }, sat = o => { const x = run(...o); return [N.short(x, rsF), N.long(x, rsF)]; };
for (const o of [[full], [full, on({ g: 95 })], [full, on({ t: 4, p: 1 })], [{ status: 'unknown' }], [{ status: 'closed' }], [full, on({ v: 300, s: 0 })], [full, d => d >= '2026-12-26' ? { t: 8 } : {}], [full, on({ t: null, p: null, g: null, v: null, s: null })], [{ status: 'open', share: 0.3, totalKm: 100 }, on({ s: 0 })]]) {
  const [k, l] = sat(o); A(k && k.length <= 90 && !/undefined|NaN|null/.test(k + l), k + l); const n = l.split(/\. (?=[A-ZÄÖÜ])/).length; A(n >= 2 && n <= 3, l); console.log('-', k, '|', l); }
// Skipasspreise
const P = require('./prices.js'), pr = (key, name, d, price) => { const x = P.price({ key, name, price }, d); return [x.a, x.k9, x.k6]; };
A.deepEqual(pr('at/x', 'Sölden', '2026-12-26'), [86.5, 47.5, 2]); A.deepEqual(pr('at/x', 'Sölden', '2027-01-07'), [84.5, 46.5, 2]);
A.deepEqual(pr('ch/x', 'Grindelwald - Wengen', '2026-12-26'), [83, 0, 0]); A.deepEqual(pr('ch/x', 'Grindelwald - Wengen', '2027-01-04'), [79, 38, 38]);
A.deepEqual(pr('ch/x', 'Flumserberg', '2026-12-28'), [72, 36, 36]); A.deepEqual(pr('ch/x', 'Flumserberg', '2027-01-01'), [76, 38, 38]);
A.deepEqual(pr('it/x', 'Kronplatz', '2027-01-10'), [75, 53, 0]); A.deepEqual(pr('it/x', 'Seiser Alm', '2027-01-15'), [75, 53, 0]);
A.deepEqual(pr('at/x', 'Ischgl - Silvretta Arena', '2026-12-28'), [83, 51, 0]); A.deepEqual(pr('at/x', 'Silvretta Montafon', '2026-12-28'), [84.5, 48.5, 48.5]);
A.deepEqual(pr('ch/x', 'Laax', '2026-12-26'), [111.5, 39, 39]); A.deepEqual(pr('ch/x', 'Laax', '2027-01-10'), [70.5, 24.5, 24.5]); A.deepEqual(pr('ch/x', 'Laax', '2027-01-31'), [83, 29, 29]);
A.deepEqual(pr('at/x', 'Silvretta Montafon', '2027-02-07'), [71, 41, 41]); A(P.price({ key: 'ch/x', name: 'Laax' }, '2027-02-10').ab);
A.deepEqual(pr('at/x', 'Damüls - Mellau', '2026-12-27', { a: 70 }), [70, 42.5, 42.5]); A.equal(P.price({ key: 'fr/x', name: 'La Bresse' }, '2026-12-27').known, false);
// Wettervorhersage in den Details
{ const Fc = require('./forecast.js'), v = Array(22 * 24).fill(0), put = (n, cm) => { v[n * 24 + 12] = cm; }; put(13, 5); put(14, 18); put(17, 4); v[16 * 24 + 22] = 6;
  const x = { start: '2026-12-11', v }, l = d => Fc.lastSnow(x, d, 16);
  A.deepEqual(l('2026-12-26'), { start: '2026-12-24', end: '2026-12-25', cm: 23 }); A.equal(l('2026-12-27').end, '2026-12-25', 'Schnee nach Liftschluss zählt erst am Folgetag');
  A.deepEqual(l('2026-12-28'), { start: '2026-12-27', end: '2026-12-28', cm: 10 }); A.equal(l('2026-12-20'), null);
  A.deepEqual(Fc.span({ start: '2026-12-25', v: v.map((_, i) => i % 24) }, '2026-12-26', 9, 16), [9, 15]); A.equal(Fc.span({ start: '2026-12-25', v: [] }, '2026-12-26', 9, 16), null); }
// Blaue Pisten
{ const Bl = require('./blue.js'), x = (difficulty, length_m) => ({ difficulty, length_m });
  let b = Bl.share({ slopes: [x('easy', 3000), x('intermediate', 2000), x('difficult', 1000), x('ski_route', 9000)] }); A(b.pct === 50 && b.km === 3 && b.by === 'km' && Bl.stars(b.pct) === 5);
  b = Bl.share({ slopes: [x('easy'), x('easy'), x('difficult')] }); A(b.by === 'n' && Math.round(b.pct) === 67 && b.km === null);
  b = Bl.share(null, { slopes_by_difficulty: { easy: { total: 1 }, intermediate: { total: 3 } } }); A(b.pct === 25 && Bl.stars(b.pct) === 2);
  A.equal(Bl.share(null, {}), null); A.equal(Bl.share({ slopes: null }, null), null); A.equal(Bl.stars(19), 1); }
console.log('Alle Prüfungen bestanden', Q);
