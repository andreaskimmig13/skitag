const S = require('./score.js'), A = require('assert');
function wx(f = () => ({})) { const h = { time: [], temperature_2m: [], wet_bulb_temperature_2m: [], precipitation: [], wind_gusts_10m: [], visibility: [], sunshine_duration: [], cloud_cover: [] };
  for (let i = 0; i < 14 * 24; i++) { const d = new Date(Date.UTC(2026, 11, 19, i)).toISOString().slice(0, 16), day = +d.slice(11, 13) >= 8 && +d.slice(11, 13) < 16;
    const x = { t: -5, p: 0, g: 20, v: 20000, s: day ? 3600 : 0, c: 0, ...(f ? f(d) : {}) };
    h.time.push(d); h.temperature_2m.push(x.t); h.wet_bulb_temperature_2m.push(x.w ?? x.t - 1); h.precipitation.push(x.p); h.wind_gusts_10m.push(x.g); h.visibility.push(x.v); h.sunshine_duration.push(x.s); h.cloud_cover.push(x.c); } return h; }
const cfg = S.DEFAULTS, D = '2026-12-28', full = { status: 'open', share: 0.95, totalKm: 100 };
const run = (rs, f, c = cfg, day = D) => { const w = wx(f), s = S.split(w); return S.scoreDay(rs, { low: w, mid: w, high: w, top: w }, day, c, { low: s, mid: s, high: s }); };
const on = o => d => d.startsWith(D) ? o : {}, has = (r, k) => r.ko.some(x => x.k === k);
let r = run(full); A(r.stars === 5 && !r.ko.length, 'Traumtag');
r = run(full, on({ t: 4, p: 1 })); A.equal(r.c.wetter, 0); A.equal(r.stars, 1);
r = run(full, on({ g: 72 })); A(r.stars <= 2, 'Sturm ' + r.points); r = run(full, d => d === D + 'T10:00' ? { g: 90 } : {}); A(r.stars >= 4, 'eine Sturmstunde ' + r.points);
A.deepEqual(run(full, on({ t: 4, p: 1 })).ko, []); A(!('ko' in cfg), 'keine Grenzwerte mehr');
// rein relativ: gleiche Quote = gleiche Punkte, egal wie groß
A.equal(run({ status: 'open', share: 0.4, totalKm: 300 }).c.piste, run({ status: 'open', share: 0.4, totalKm: 3 }).c.piste);
A(run({ status: 'open', share: 0.1, totalKm: 300 }).stars <= 2);
for (const [x, p] of [[1, 100], [.8, 100], [.7, 75], [.6, 50], [.5, 35], [.4, 20], [.2, 10], [0, 0]]) A(Math.abs(run({ status: 'open', share: x, totalKm: 100 }).c.piste - p) < 1e-6, 'Pisten ' + x);
r = run({ status: 'unknown' }); A.equal(r.stars, 3); A(has(r, 'offen'));
A(run({ status: 'closed' }).closed);
const c = JSON.parse(JSON.stringify(cfg));
c.weights = { piste: 0, schnee: 0, wetter: 0 }; A.equal(run(full, null, c).stars, 0);
// Wetter je Stunde: bedeckt 20 bis 50 je nach Sicht, Regen, Schneefall und Nebel 0
const we = f => run(full, f).c.wetter, h15 = o => d => d === D + 'T15:00' ? o : {}, near = (a, b) => A(Math.abs(a - b) < 0.6, a + ' statt ' + b);
near(we(), 100); near(we(on({ s: 0 })), 50); near(we(on({ s: 0, v: 1000 })), 20); near(we(on({ s: 0, v: 3162 })), 35); near(we(on({ s: 1800 })), 75);
near(we(on({ s: 0, v: 300 })), 0); near(we(on({ t: -4, p: 1 })), 0); near(we(on({ t: 4, p: 1 })), 0);
near(we(h15({ t: 4, p: 3, s: 0 })), 600 / 7); r = run(full, h15({ t: 4, p: 3, s: 0 })); A(r.stars >= 4 && r.raw.rainH === 1 && r.raw.rainFrom === 15, 'Regen ab 15 Uhr ' + r.points);
// Wind und Kälte senken die Wetterpunkte je Stunde
near(we(on({ g: 40, t: -10 })), 100); near(we(on({ g: 55 })), 70); near(we(on({ g: 70 })), 20); near(we(on({ g: 90 })), 0); near(we(on({ t: -20 })), 60); near(we(on({ g: 55, s: 0 })), 35); near(we(h15({ g: 90 })), 600 / 7);
r = run(full, on({ g: 55, t: -20 })); near(r.c.wetter, 42); near(r.raw.windLoss, 30); near(r.raw.coldLoss, 28); A.deepEqual(Object.keys(r.c), ['piste', 'schnee', 'wetter']); r = run(full, on({ g: 66 })); A(r.stars <= 3, 'sehr windig ' + r.points);
A(S.stars(S.total({ piste: 100, schnee: 100, wetter: 50 }, cfg.weights)) < 5, 'trüb nie 5 Sterne');
// Schwächster Wert bremst: nasser Schnee lässt sich nicht durch Sonne ausgleichen
r = run(full, d => d >= '2026-12-27' ? { t: 6 } : {}); A(r.c.schnee < 40 && r.c.wetter > 90 && r.rawTotal < 60, 'nasser Schnee ' + r.rawTotal);
r = run(full); { const v = Object.values(r.c); A(r.rawTotal >= Math.min(...v) && r.rawTotal <= Math.max(...v)); }
// Schnee
const q = f => run(full, f).c.schnee, y = '2026-12-27';
const Q = { kalt: q(), pulver: q(d => d.startsWith(y) ? { p: 1 } : {}), warm: q(on({ t: 6 })), regenFrost: q(d => d.startsWith(y) ? { t: 4, p: 1 } : {}), tauwoche: q(d => d >= '2026-12-25' ? { t: 6, p: .3 } : {}) };
A(Q.pulver > Q.kalt && Q.kalt > Q.warm && Q.warm > Q.tauwoche && Q.kalt > Q.regenFrost, JSON.stringify(Q)); A.equal(Q.kalt, 80); A.equal(Q.tauwoche, 10);
{ const hr = d => +d.slice(11, 13), ab = (n, o) => d => d.startsWith(D) && hr(d) >= n ? o : {};
  const v = { sulzAb14: q(ab(14, { t: 5 })), sulzAb9: q(ab(9, { t: 5 })), warmeNacht: q(d => d >= y + 'T18:00' ? { t: 5 } : {}), regenAb15: q(ab(15, { t: 3, p: 3 })) };
  A(v.sulzAb14 >= 65 && v.sulzAb14 > v.sulzAb9 && v.sulzAb9 > v.warmeNacht + 15 && v.regenAb15 >= 70, JSON.stringify(v)); console.log(v); }
// Jeder Tag zurück zählt halb so viel, nach 3 Tagen nichts mehr; Teile ergeben zusammen die Punkte
{ const reg = n => q(d => d.startsWith(S.addDays(D, -n)) ? { t: 2, p: .5 } : {}), v = [1, 2, 3, 4].map(reg); A(v[0] < v[1] && v[1] < v[2] && v[2] < v[3] && v[3] === 80, v.join()); }
r = run({ ...full, depthCm: 30 }, d => d.startsWith(y) ? { t: 2, p: .3 } : {}); A.equal(r.c.schnee, 80 + Object.values(r.raw.snowPart).reduce((a, b) => a + b, 0)); A.equal(r.raw.snowPart.depth, -15);
r = run(full, d => d >= y ? { t: 4 } : {}); A.equal(r.raw.zone.mid, 'nass und sulzig'); r = run(full, d => d.startsWith(y) ? { t: 4, p: .5 } : {}); A.equal(r.raw.zone.mid, 'hart bis eisig'); A(S.stars(r.c.schnee) <= 3);
// Datenlücken: nennen und nicht bewerten statt Ersatzwerte raten
A.equal(run(full).raw.gaps.length, 0);
r = run(full, on({ p: null })); A(r.c.schnee === null && r.c.wetter === null && r.raw.gust != null && r.stars <= 3 && r.raw.gaps[0].startsWith('Niederschlag'), JSON.stringify(r.raw.gaps));
r = run(full, on({ v: null })); A(r.c.wetter === null && r.c.schnee != null && r.raw.gaps.join() === 'Sicht (7 Std.)');
r = run(full, on({ g: null })); A(r.c.wetter === null && r.raw.gust === null && r.stars <= 3 && r.raw.gaps.join() === 'Wind (7 Std.)');
r = run(full, d => d === D + 'T10:00' ? { g: null } : {}); A(r.c.wetter > 99 && r.raw.gust === 20); // eine Stunde ohne Wind: überbrückt
r = run(full, on({ t: null })); A(r.c.schnee === null && Number.isFinite(r.points));
r = run(full, d => d === D + 'T10:00' ? { t: null, p: null } : {}); A(r.c.schnee != null && r.c.wetter != null && r.raw.gaps.length); // eine Stunde: überbrückt, aber genannt
r = run(full, d => d.startsWith(y) ? { p: null } : {}); A(r.c.schnee === null && r.c.wetter != null);
r = run(full, on({ t: null, p: null, g: null, v: null, s: null, c: null })); A(r.points <= 59 && Number.isFinite(r.points));
// Neuschnee: bis etwa 20 cm über Nacht gut, viel oder nach dem Walzen schlechter; Kälte allein bringt nichts
{ const f = (von, bis, cm) => run(full, d => d >= von && d < bis ? { p: cm / 0.94 / ((Date.parse(bis + ':00Z') - Date.parse(von + ':00Z')) / 36e5) } : {}).c.schnee, n0 = y + 'T12:00', n4 = D + 'T04:00', n9 = D + 'T09:00';
  const v = { kein: q(), n10: f(n0, n4, 10), n20: f(n0, n4, 20), n40: f(n0, n4, 40), frueh10: f(n4, n9, 10), frueh20: f(n4, n9, 20) };
  A(v.n10 > v.kein && v.n20 > v.kein && v.n40 < v.kein && v.frueh10 < v.n10 && v.frueh20 < v.frueh10, JSON.stringify(v)); console.log(v);
  A.equal(run(full, () => ({ t: -2 })).c.schnee, run(full, () => ({ t: -10 })).c.schnee); }
// Sturm: Prognose der offenen Pisten bricht ein
r = run(full, on({ g: 95 })); A(r.stars <= 2);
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
// Trockene Wärme taut kaum: entscheidend ist die Feuchttemperatur
A.equal(q(d => d >= y ? { t: 5, w: -1 } : {}), 80); A(q(d => d >= y ? { t: 5, w: 4 } : {}) < 45);
// Gemeldeter Schneezustand
{ const R = S.snowReport, N = require('./comment.js'); for (const [t, most] of [['hard', ''], ['hart', ''], ['mainly: hard / partially: wet', 'überwiegend '], ['mainly: hard / partially: powder', 'überwiegend ']]) A.deepEqual(R('hard', t), { good: false, most, word: 'hart' });
  r = run({ ...full, report: R('hard', 'mainly: hard / partially: powder'), depthCm: 85 }); A(r.c.schnee === 60 && /überwiegend harter Schnee gemeldet/.test(N.short(r, {})) && /meldet aber überwiegend harten Schnee/.test(N.long(r, {})));
  A.equal(R('wet', 'mainly: moist / partially: hard').word, 'feucht'); A.equal(R('wet', 'mainly: wet / partially: hard').word, 'nass'); for (const t of ['Pulver', 'powder', 'farinosa']) A(R('powder', t).good);
  for (const x of [['powder', 'mainly: powder / partially: hard'], ['powder', 'mainly: powder / partially: wet'], ['packed', 'grippy/hard powder'], ['fresh', 'Fresh snow'], ['spring', 'spring snow'], [null, null], [undefined, undefined]]) A.equal(R(...x), null, x.join());
  const g = (report, f, depthCm = 100) => run({ ...full, report, depthCm }, f), P = R('powder', 'powder'), H = R('hard', 'hard'), mild = d => d >= D ? { t: 5, w: 3 } : {}, warm = d => d >= y ? { t: 5, w: 4 } : {};
  const b = g(null, warm).c.schnee, m = g(null, mild).c.schnee; A(b < 50 && m > 50 && m < 60, b + ' ' + m); A.equal(g(P, warm).c.schnee, b + 10); A.equal(g(P, mild).c.schnee, 60); A.equal(g(P, warm, 59).c.schnee, g(null, warm, 59).c.schnee); A.equal(g(P, warm, null).c.schnee, b); A.equal(g(P).c.schnee, 80);
  r = g(H); A(r.c.schnee === 60 && r.raw.snowPart.report === -20 && g(H, d => d >= '2026-12-25' ? { t: 6, p: .3 } : {}).c.schnee === 10);
  A(/harter Schnee gemeldet/.test(N.short(r, {})) && !/guter Schnee/i.test(N.short(r, {})) && /griffig, das Gebiet meldet aber harten Schnee\./.test(N.long(r, {}))); console.log(N.short(r, {}), '|', N.long(r, {})); console.log(N.long(g(P, warm), {}));
  A(!/meldet/.test(N.long(g(P), {}))); r.raw.report = R('wet', 'moist'); r.raw.zone.low = 'weich und feucht'; A(/das Gebiet meldet auch feuchten Schnee\./.test(N.long(r, {}))); }
// Schneehöhe am Berg: gleitender Abzug unter 60 cm, unbekannt ohne Abzug
for (const [cm, p] of [[150, 0], [60, 0], [50, -5], [45, -7], [40, -10], [30, -15], [20, -20], [5, -20], [null, 0]]) A(run({ status: 'open', share: 1, totalKm: 100, depthCm: cm }).raw.snowPart.depth === p, 'Schneehöhe ' + cm);
// Seite „Kriterien“ stimmt mit der echten Bewertung überein
const Kr = require('./criteria.js');
for (const [n, t, x] of Kr.PISTE) if (n < 5) A(S.stars(run({ status: 'open', share: +t.match(/(\d+) %/)[1] / 100 - (n === 1 ? .01 : 0), totalKm: 100 }).c.piste) === n, 'obere Grenze ' + t);
for (const [n, t, x] of Kr.PISTE) A.equal(S.stars(run({ status: 'open', share: x, totalKm: 100 }).c.piste + 1e-9), n, t);
{ const p = Kr.WETTER.map(x => Kr.weather(x[1])); A(p.every((v, i) => !i || v <= p[i - 1]), p.join()); console.log('Wetter-Beispiele', p.map(Math.round).join(' ')); }
{ const p = Kr.SCHNEE.map(x => Kr.snow(x[1])); A(p.every((v, i) => !i || v <= p[i - 1]), p.join()); console.log('Schnee-Beispiele', p.map(Math.round).join(' ')); }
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
A.deepEqual(pr('ch/x', 'Arosa Lenzerheide', '2026-12-26'), [89, 29, 29]); A.deepEqual(pr('ch/x', 'Arosa Lenzerheide', '2027-01-01'), [71, 23, 23]); A.deepEqual(pr('ch/x', 'Arosa Lenzerheide', '2027-02-01'), [67, 22, 22]);
{ const x = P.price({ key: 'ch/x', name: 'Arosa Lenzerheide' }, '2027-01-09'); A(x.ab && x.a === 35 && x.checked === '26.12.2026'); A.equal(P.price({ key: 'ch/x', name: 'Laax' }, '2026-12-27').checked, '25.12.2026'); }
// Bedeckt: „trüb“ nur ohne gute Sicht
{ const C = require('./comment.js'), t = o => { const x = { closed: false, c: { piste: 76, schnee: 55, wetter: 59 }, raw: { zone: { low: 'weich und feucht', mid: 'weich und feucht', high: 'hart bis eisig' }, sunH: 1.3, hours: 7, gust: 20, gust3: 20, share: .61, km: 63, rainH: 0, snowH: 0, rainDay: 0, snowDay: 0, fogH: 0, greyVis: 40000, snowPart: { depth: 0 }, ...o } }; return C.short(x, {}) + ' | ' + C.long(x, { totalKm: 103 }); };
  console.log(t({})); A(!/trüb/.test(t({})) && /bewölkt bei guter Sicht \| .*bewölkt bei guter Sicht und es weht/.test(t({}))); for (const o of [{ greyVis: 5000 }, { greyVis: null }]) A(/trüb \| .*trüb/.test(t(o))); A(/etwas Schneefall \| .*trüb, dazu Schneefall/.test(t({ snowDay: 1.5 }))); A(/trüb bei schlechter Sicht/.test(t({ greyVis: 800 }))); }
// Pistenpläne: Adresse und Beschriftung
for (const [cc, n, ms] of [['at', 'Sölden'], ['at', 'Damüls'], ['at', 'Silvretta Montafon'], ['it', 'Kronplatz'], ['it', 'Seiser Alm'], ['ch', 'Grindelwald', 1], ['ch', 'Laax', 1], ['ch', 'Flumserberg', 1], ['ch', 'Arosa Lenzerheide', 1]]) { const x = P.find({ key: cc + '/x', name: n }); A(x.plan.length && x.plan.every(([u, l]) => /^https:/.test(u) && /Pist/.test(l) && !/202[0-5]/.test(l))); A.equal(/^[a-z-]+\/\d{4}$/.test(x.ms || ''), !!ms); }
// Wettervorhersage in den Details
{ const Fc = require('./forecast.js'), v = Array(22 * 24).fill(0), put = (n, cm) => { v[n * 24 + 12] = cm; }; put(13, 5); put(14, 18); put(17, 4); v[16 * 24 + 22] = 6;
  const x = { start: '2026-12-11', v }, l = d => Fc.lastSnow(x, d, 16);
  A.deepEqual(l('2026-12-26'), { start: '2026-12-24', end: '2026-12-25', cm: 23 }); A.equal(l('2026-12-27').end, '2026-12-25', 'Schnee nach Liftschluss zählt erst am Folgetag');
  A.deepEqual(l('2026-12-28'), { start: '2026-12-27', end: '2026-12-28', cm: 10 }); A.equal(l('2026-12-20'), null);
  A.deepEqual(Fc.span({ start: '2026-12-25', v: v.map((_, i) => i % 24) }, '2026-12-26', 9, 16), [9, 15]); A.equal(Fc.span({ start: '2026-12-25', v: [] }, '2026-12-26', 9, 16), null); }
// Hinweis, wenn die Wettermodelle bei der Sonne weit auseinanderliegen
{ const Fc = require('./forecast.js'), m = v => Array(48).fill(v), x = (...v) => ({ start: '2026-12-29', m: v.map(m) }), g = (y, own) => Fc.sunRange(y, '2026-12-30', 9, 16, own);
  A.deepEqual(g(x(0, 60, 30), 0), [0, 7]); A.equal(g(x(50, 60, 55), 6), null); A.deepEqual(g(x(60, null, 60), 0), [0, 7]); A.equal(g(x(null, null, null), 3), null); A.equal(Fc.sunRange(x(0, 60), '2026-12-31', 9, 16, 3), null); }
// Je Stunde zählt das Modell mit der wenigsten Sonne; ohne Modellwert bleibt der eigene
{ const L = require('./forecast.js').leastSun, h = { time: ['2026-12-24T23:00', '2026-12-25T00:00', '2026-12-25T01:00', '2026-12-25T02:00'], sunshine_duration: [5, 3600, 3600, 1800] };
  A.deepEqual(L(h, { start: '2026-12-25', m: [[60, 30, null], [10, 45, null], [20, null, null]] }), [5, 600, 1800, 1800]); A.deepEqual(L(h, { start: '2027-01-01', m: [[0]] }), h.sunshine_duration); }
// Blaue Pisten
{ const Bl = require('./blue.js'), x = (difficulty, length_m) => ({ difficulty, length_m });
  let b = Bl.share({ slopes: [x('easy', 3000), x('intermediate', 2000), x('difficult', 1000), x('ski_route', 9000)] }); A(b.pct === 50 && b.km === 3 && b.by === 'km' && Bl.stars(b.pct) === 5);
  b = Bl.share({ slopes: [x('easy'), x('easy'), x('difficult')] }); A(b.by === 'n' && Math.round(b.pct) === 67 && b.km === null);
  b = Bl.share(null, { slopes_by_difficulty: { easy: { total: 1 }, intermediate: { total: 3 } } }); A(b.pct === 25 && Bl.stars(b.pct) === 2);
  A.equal(Bl.share(null, {}), null); A.equal(Bl.share({ slopes: null }, null), null); A.equal(Bl.stars(19), 1); }
console.log('Alle Prüfungen bestanden', Q);
// Täglicher Abgleich schreibt alte und neue Schneerechnung
{ const Ab = require('./abgleich/abgleich.js'), w = wx(), z = Ab.row({ country: 'at', id: 'x', snow: {} }, [1, 2, 3], [w, w, w], '2026-12-26').split(','); A.equal(z.length, Ab.HEAD.split(',').length); A.deepEqual(z.slice(-3), ['80', '80', '80']); console.log('Abgleich ok'); }
// Zusammengerechnete Gebiete (Zahlen von LiftRadar, 27.12.2026)
{ const V = require('./verbund.js'), a = { status: 'open', slopes: { open_km: 38.3, total_km: 56, open: 29, total: 40, open_km_estimated: false }, lifts: { open: 11, total: 12 }, fetched_at: '2026-12-27T13:41:51+01:00', lifts_updated_at: '2026-12-27T13:30:00+01:00', snow: { condition_type: 'powder' } };
  const b = { status: 'open', slopes: { open_km: 64, total_km: 72, open: 34, total: 39, open_km_estimated: true }, lifts: { open: 18, total: 18 }, fetched_at: '2026-12-27T13:41:52+01:00', lifts_updated_at: '2026-12-27T12:30:00+01:00' }, r = V.report([a, b]);
  A.deepEqual(r.slopes, { open_km: 102.3, total_km: 128, open: 63, total: 79, open_km_estimated: true }); A.deepEqual(r.lifts, { open: 29, total: 30 });
  A(r.snow.condition_type === 'powder' && r.lifts_updated_at === b.lifts_updated_at && V.report([a]) === a);
  const c = V.report([a, { ...b, status: 'closed', slopes: { total_km: 72 }, lifts: {} }]); A(c.status === 'open' && c.slopes.open_km === 38.3 && c.slopes.total_km === 128); A.equal(V.report([a, { ...b, status: 'no_report', slopes: {} }]).slopes.open_km, null);
  const h = (time, km) => ({ runs: { time, status: km.map(() => 'open'), slopes_open_km: km } }), x = V.history([h(['2026-12-25T09:00:00+01:00', '2026-12-27T09:00:00+01:00'], [10, 38.3]), h(['2026-12-26T09:00:00+01:00', '2026-12-27T09:00:00+01:00'], [50, 64])]).runs;
  A.deepEqual(x.slopes_open_km, [60, 102.3]); A.equal(x.time.length, 2); A.equal(V.history([h([], []), null]), null);
  const d = V.details([{ slopes: [1], bottom: { elevation_m: 1300 }, top: { elevation_m: 2200 } }, { slopes: [2, 3], bottom: { elevation_m: 1070 }, top: { elevation_m: 2100 } }]); A(d.slopes.length === 3 && d.bottom.elevation_m === 1070 && d.top.elevation_m === 2200); A.equal(V.details([{}, null]), null);
  const i = V.index([{ key: 'ch/adelboden', totalKm: 56, find: 'adelboden' }, { key: 'ch/lenk', totalKm: 72, find: 'lenk' }, { key: 'ch/laax', totalKm: 1 }]); A(i.length === 2 && i[0].totalKm === 128 && /lenk/.test(i[0].find) && i[0].name === 'Adelboden-Lenk'); 
  const F = V.favs([{ key: 'ch/arosa', name: 'Arosa', price: { a: 1 } }, { key: 'at/soelden', name: 'Sölden' }]); A.deepEqual(F, [{ key: 'ch/lenzerheide', name: 'Arosa Lenzerheide', price: { a: 1 } }, { key: 'at/soelden', name: 'Sölden' }]); A.deepEqual(V.favs(F), F);
  A.deepEqual(V.favs([{ key: 'ch/arosa', name: 'Arosa' }, { key: 'ch/lenzerheide', name: 'Mein Gebiet' }]), [{ key: 'ch/lenzerheide', name: 'Mein Gebiet' }]); A.equal(V.favs([{ key: 'ch/adelboden', name: 'Adelboden' }])[0].name, 'Adelboden-Lenk');
  const z = V.report([{ ...a, slopes: { open_km: 100, total_km: 163 }, snow: { mountain_cm: 90, condition_type: null } }, { ...a, slopes: { open_km: 40.1, total_km: 63 }, snow: { mountain_cm: 85, valley_cm: 30, condition_type: 'hard', condition: 'hart' } }]); A(z.slopes.total_km === 226 && z.slopes.open_km === 140.1); A.deepEqual(z.snow, { mountain_cm: 90, valley_cm: 30, condition_type: null, condition: null });
  A(z.local.length === 2 && z.local[0].type === null && z.local[1].type === 'hard' && Math.abs(z.local[1].part - 63 / 226) < 1e-9); A.deepEqual(V.local([a]).map(x => [x.name, x.part, x.type]), [[null, 1, 'powder']]);
  // Meldung eines Orts zählt nur mit seinem Anteil
  const Nn = require('./comment.js'), H = (name, part) => ({ ...S.snowReport('hard', 'mainly: hard'), name, part }), g = report => run({ ...full, report, depthCm: 92 });
  let q = g([H('Arosa', 63 / 226)]); A(q.c.schnee === 74 && q.raw.snowPart.report === -6 && /in Arosa überwiegend harter Schnee gemeldet/i.test(Nn.short(q, {})) && /, Arosa meldet aber überwiegend harten Schnee\./.test(Nn.long(q, {})), Nn.long(q, {}));
  q = g([H('Arosa', .28), H('Lenzerheide', .72)]); A(q.c.schnee === 60 && /das Gebiet meldet aber/.test(Nn.long(q, {}))); A(g([]).c.schnee === 80 && g([{ good: true, name: 'X', part: .5 }]).raw.report === null);
  { const Fc = require('./forecast.js'), v = Array(72).fill(0); v[30] = 5; A.equal(Fc.daySnow({ start: '2026-12-25', v }, '2026-12-26'), 5); A.equal(Fc.daySnow({ start: '2026-12-25', v }, '2026-12-28'), null); }
  // Meldung von vor Betriebsbeginn (Andermatt, 28.12.2026): „in Vorbereitung“ zählt ab 9 Uhr mit
  { const L = (o, p, c) => [...Array(o).fill('open'), ...Array(p).fill('preparation'), ...Array(c).fill('closed')].map(status => ({ status })), m = { status: 'open', lifts_updated_at: '2026-12-28T06:46:48+01:00', lifts: { open: 24, total: 34 }, slopes: { open: 39, total: 83, open_km: 93.1, total_km: 180 } }, d = { lifts: L(24, 5, 5), slopes: L(39, 16, 28) };
    const p = V.prep([m], [d]); A(p.lifts === 5 && p.slopes === 16 && Math.abs(p.share - 16 / 83) < 1e-9 && Math.abs(p.from - Date.parse('2026-12-28T09:00:00+01:00')) < 6e4);
    A.equal(V.prep([{ ...m, lifts_updated_at: '2026-12-28T09:10:00+01:00' }], [d]), null); A.equal(V.prep([m], [null]), null); A.equal(V.prep([m], [{ lifts: L(20, 5, 9), slopes: L(30, 16, 37) }]), null); A.equal(V.prep([{ ...m, status: 'closed' }], [d]), null);
    A(Math.abs(V.prep([m, { ...m, lifts_updated_at: '2026-12-28T09:30:00+01:00' }], [d, d]).share - 8 / 83) < 1e-9);
    A.equal(Nn.reported({ count: { lo: 24, lt: 34, so: 39, st: 83 }, prep: p, from: 'Meldung vom 28.12., 06:46, vor Betriebsbeginn' }), 'Offen sind 24 von 34 Liftanlagen und 39 von 83 Pisten (Meldung vom 28.12., 06:46, vor Betriebsbeginn). Weitere 5 Liftanlagen und 16 Pisten waren da noch in Vorbereitung und zählen als voraussichtlich offen.'); }
  console.log('Verbund ok'); }
// Kommentare widersprechen sich nicht: viele zufällige Wetterlagen (immer dieselben), kurz, lang und Details gegeneinander
{ const C = require('./comment.js'); let seed = 7; const R = a => a[Math.floor((seed = seed * 16807 % 2147483647) / 2147483647 * a.length)], n = {};
  for (let i = 0; i < 3000; i++) {
    const t0 = R([-14, -6, -1, 2, 5]), g0 = R([10, 30, 42, 50, 62, 75]), pre = R([0, 0, .3, 1]), sunny = R([[1], [1, 1, .6, 0], [0], [0, .3, 1]]), wet = R([[0], [0], [0, 0, .1, .3, 1], [.1]]), far = R([[20000], [200, 700, 1700, 5000, 40000], [200], [700]]);
    const hrs = Array.from({ length: 24 }, () => ({ s: R(sunny) * 3600, v: R(far), p: R(wet) }));
    const z = [4, 0, -4, -5].map(d => wx(x => ({ t: t0 + d, g: g0, ...(x.startsWith(D) ? hrs[+x.slice(11, 13)] : { p: pre }) }))), depth = R([25, 50, 90]);
    const x = S.scoreDay({ ...full, depthCm: depth }, { low: z[0], mid: z[1], high: z[2], top: z[3] }, D, cfg, { low: S.split(z[0]), mid: S.split(z[1]), high: S.split(z[2]) });
    const w = x.raw, k = C.short(x, {}), l = C.long(x, { totalKm: 100, depthCm: depth }), y = C.sky(w, cfg.skiFrom), sun = w.sunH / w.hours, all = [k, l, y].join(' | ');
    const no = (name, bad) => { n[name] = (n[name] || 0) + 1; A(!bad, name + ': ' + all); };
    no('unvollständig', /undefined|NaN|null/.test(all));
    no('viel Sonne, aber Sichtangabe', sun >= .7 && /Sicht/.test(y + l));
    no('ganzer Tag Sonne trotz Regen, Schnee oder Nebel', /fast den ganzen Tag/.test(l) && /Regen|Schneefall|Nebel/.test(y + l));
    no('Regen fehlt', /Regen/.test(y) !== /Regen/.test(l)); no('Regen nur kurz', /Regen/i.test(k) && !/Regen/.test(l));
    no('Schneefall fehlt', /Schneefall/.test(y) !== /Schneefall/.test(l)); no('Schneefall nur kurz', /Schneefall/i.test(k) && !/Schneefall/.test(l));
    no('Nebel fehlt', /Nebel/.test(y) !== /Nebel|neblig/.test(l)); no('gute Sicht trotz Nebel', /guter Sicht/.test(k + l) && w.fogH);
    no('guter Schnee, aber Mangel', /guter Schnee|frischer Schnee/i.test(k) && /nass|eisig|weich|tief|nur/.test(l.split('. ')[1]));
    no('mäßiger Schnee ohne Grund', /mäßiger Schnee|wenig Schnee/i.test(k) && !/mäßig|nur \d+ cm/.test(l));
    no('sonnig bei Dauerregen', /sonnig/i.test(k + l) && w.rainH + w.snowH > w.hours / 2); no('sonnig gegen trüb', /sonnig/i.test(k) && /trüb|neblig|bewölkt/.test(l)); no('wenig Wind trotz Abzug', /wenig Wind/.test(l) && w.windLoss >= 1);
  }
  console.log('Widerspruchsfrei:', Object.keys(n).length, 'Regeln an 3000 Wetterlagen'); }
