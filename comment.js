/* Kommentare zu einem Gebiet: kurz für die Übersicht, 2–3 Sätze für die aufgeklappte Karte. Feste Regeln, keine KI. */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' ? require('./score.js') : root.Score;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const and = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1] : a[0] || '';

  /* Gemeinsame Regeln für beide Kommentare und die Details, damit sie sich nicht widersprechen */
  const share = w => w.sunH / Math.max(1, w.hours); // Sonnenanteil
  const rainy = w => w.rainH > 0 || w.rainDay >= 0.5, snowy = w => w.snowH > 0 || w.snowDay >= 1;
  // Bedeckt, aber trocken, ohne Nebel und mit weiter Sicht (ab 10 km, dort gibt es die vollen Sichtpunkte): nicht „trüb“ nennen
  const clear = w => w.greyVis != null && w.greyVis >= 10000 && !w.fogH && !rainy(w) && !snowy(w);
  const poorSight = w => w.greyVis != null && w.greyVis < 1000 && share(w) <= 0.5;
  const foggy = w => w.fogH > w.hours / 2 && share(w) < 0.3;
  const soaked = w => w.rainH + w.snowH > w.hours / 2; // Regen oder Schneefall in den meisten Skistunden: nie „sonnig“ nennen
  const thin = w => w.snowPart.depth <= -10; // Schneehöhe am Berg kostet spürbar Punkte
  const flaw = z => /tief/.test(z) ? 'viel ungewalzter Neuschnee' : /nass/.test(z) ? 'nasser Schnee' : /weich/.test(z) ? 'weicher Schnee' : /eisig/.test(z) ? 'harte Pisten' : null;
  // Kein Mangel erkennbar, aber trotzdem wenig Punkte
  const vague = (r, w = r.raw) => r.c.schnee < 60 && !w.report && !thin(w) && !Object.values(w.zone).some(flaw);

  // Wetterzeile der Details. Sicht nur, wenn es nennenswert Stunden ohne Sonne gibt
  function sky(w, from) {
    const n = S.fmt, km = w.greyVis >= 1000 ? n(w.greyVis / 1000) + ' km' : Math.round(w.greyVis / 10) * 10 + ' m';
    return `${n(w.sunH)} von ${w.hours} h Sonne${w.rainH ? `, ${w.rainH} h Regen${w.rainFrom > from ? ` (ab ${w.rainFrom} Uhr)` : ''}` : rainy(w) ? ', leichter Regen' : ''}${w.snowH ? `, ${w.snowH} h Schneefall` : snowy(w) ? ', leichter Schneefall' : ''}${w.fogH ? `, ${w.fogH} h Nebel` : ''}.${w.greyVis != null && share(w) < 0.7 ? ` Bei Wolken Sicht um ${km}.` : ''}`;
  }

  function short(r, rs) {
    if (r.closed) return 'Zurzeit geschlossen';
    const w = r.raw, c = r.c, z = w.zone, good = [], bad = [], sun = share(w);
    if (w.gust3 >= 70) bad.push('Sturm am Berg'); else if (w.gust3 > 60) bad.push('viel Wind');
    if (c.wetter != null && rainy(w)) bad.push(!w.rainH ? 'leichter Regen' : w.rainFrom >= 13 ? 'nachmittags Regen' : 'Regen');
    if (c.piste == null) bad.push('Pistenstand unbekannt');
    else if (w.unsure && w.share < 0.75) bad.push('Öffnung nach Sperrung unsicher');
    else if (w.share < 0.5) bad.push('wenig offen');
    else if (w.share >= 0.75) good.push(w.share >= 0.97 ? 'alles offen' : 'viel offen');
    if (c.schnee == null) bad.push('Schnee nicht bewertbar');
    else if (w.report && !w.report.good) bad.push(`${w.report.name ? `in ${w.report.name} ` : ''}${w.report.most}${w.report.word}er Schnee gemeldet`);
    else if (flaw(z.mid)) bad.push(flaw(z.mid));
    else if (thin(w)) bad.push('wenig Schnee am Berg');
    else if (flaw(z.low) || flaw(z.high)) {
      const lo = flaw(z.low), hi = flaw(z.high);
      bad.push(lo && hi ? (lo === hi ? `oben und unten ${lo}` : `oben ${hi}, unten ${lo}`) : lo ? `unten ${lo}` : `oben ${hi}`);
    } else if (c.schnee < 60) bad.push('mäßiger Schnee');
    else good.push(/frisch/.test(z.mid) ? 'frischer Schnee' : 'guter Schnee');
    if (c.wetter != null) {
      if (sun >= 0.6 && !soaked(w)) good.push('sonnig');
      if (foggy(w)) bad.push('Nebel');
      else if (poorSight(w)) bad.push('schlechte Sicht');
      else if (snowy(w)) bad.push(w.snowH >= 2 ? 'Schneefall' : 'etwas Schneefall');
      else if (w.fogH) bad.push('zeitweise Nebel');
      else if (sun < 0.2 && !rainy(w)) bad.push(clear(w) ? 'bewölkt bei guter Sicht' : 'trüb');
    }
    if (!good.length) return cap(and(bad.slice(0, 2)));
    if (!bad.length) return cap(and(good.slice(0, 3)));
    const full = and(good.slice(0, 2)) + ', aber ' + and(bad.slice(0, 2));
    return cap(full.length <= 58 ? full : and(good.slice(0, 2)) + ', aber ' + bad[0]); // kurz halten: höchstens zwei Zeilen
  }

  // Heute: gemeldete Zahlen statt Prognose
  function reported(rs) {
    const n = rs.count || {}, num = v => String(v).replace('.', ','), a = [];
    if (n.lo != null && n.lt) a.push(`${n.lo} von ${n.lt} Liftanlagen`);
    if (n.so != null && n.st) a.push(`${n.so} von ${n.st} Pisten`);
    else if (rs.openKm != null && rs.totalKm) a.push(`${rs.est ? 'geschätzt ' : ''}${num(rs.openKm)} von ${num(rs.totalKm)} km Pisten`);
    const miss = n.lt && !(n.so != null && n.st) ? ' Die Anzahl der offenen Pisten meldet das Gebiet nicht.' : '';
    const p = rs.prep, b = p ? [p.lifts && `${p.lifts} ${p.lifts === 1 ? 'Liftanlage' : 'Liftanlagen'}`, p.slopes && `${p.slopes} ${p.slopes === 1 ? 'Piste' : 'Pisten'}`].filter(Boolean) : [];
    const more = b.length ? ` Weitere ${and(b)} waren da noch in Vorbereitung und zählen als voraussichtlich offen.` : '';
    return a.length ? `Offen sind ${and(a)} (${rs.from}).${more}${miss}` : `Zahlen zu Liften und Pisten fehlen (${rs.from}).`;
  }

  // Meldung des Gebiets, wenn sie in die Schneepunkte eingeht; „aber“, wenn sie der Rechnung widerspricht
  function said(w) {
    if (!w.report) return '';
    const same = w.report.good ? /frisch/ : w.report.word === 'hart' ? /hart/ : /nass|feucht/, other = !Object.values(w.zone).some(z => same.test(z));
    return `, ${w.report.name || 'das Gebiet'} ${w.report.name && w.report.many ? 'melden' : 'meldet'} ${other ? 'aber' : 'auch'} ${w.report.good ? 'Pulver' : w.report.most + w.report.word + 'en Schnee'}`;
  }

  function long(r, rs, today) {
    const w = r.raw, c = r.c, out = [], z = w.zone, pc = c.piste == null ? null : S.pts(w.share * 100);
    if (r.closed) out.push('Das Gebiet ist zuletzt als geschlossen gemeldet.');
    else if (pc == null) out.push('Für die Pisten gibt es keine aktuelle Meldung.');
    else if (today) out.push(reported(rs));
    else if (w.unsure && w.share < 0.75) out.push(`Nach der Sperrung sind etwa ${pc} % der Pisten zu erwarten, das ist aber unsicher.`);
    else if (w.early) out.push(`Voraussichtlich sind ${pc} % der Pisten offen, vermutlich fehlt noch Schnee oder die Saison beginnt erst.`);
    else if (pc >= 97) out.push(rs.totalKm ? `Voraussichtlich sind alle ${S.fmt(rs.totalKm)} km offen.` : 'Voraussichtlich sind alle Pisten offen.');
    else out.push(`Voraussichtlich sind ${pc} % der Pisten offen${w.km != null ? `, rund ${w.km < 10 ? S.fmt(w.km) : Math.round(w.km)} von ${S.fmt(rs.totalKm)} km` : ''}.`);
    out.push(c.schnee == null ? 'Der Schnee lässt sich wegen fehlender Wetterdaten nicht bewerten.'
      : (z.low === z.high && z.low === z.mid ? `Der Schnee ist meist ${z.mid}` : z.low === z.high ? `Der Schnee ist in der Mitte ${z.mid}, sonst ${z.low}`
        : z.mid === z.low || z.mid === z.high ? `Der Schnee ist oben ${z.high} und unten ${z.low}` : `Der Schnee ist oben ${z.high}, in der Mitte ${z.mid} und unten ${z.low}`)
        + (thin(w) ? `, am Berg liegen aber nur ${rs.depthCm} cm` : vague(r) ? ', insgesamt aber nur mäßig' : '') + said(w) + '.');
    const last = [], sun = share(w), extra = [];
    if (c.wetter != null) {
      if (rainy(w)) extra.push(`Regen (${w.rainDay < 0.1 ? 'unter 0,1' : S.fmt(w.rainDay)} mm)`);
      if (snowy(w)) extra.push(`Schneefall (${S.fmt(w.snowDay)} cm)`);
      if (w.fogH && !foggy(w)) extra.push(`Nebel (${w.fogH} h)`);
      if (poorSight(w) && sun >= 0.3) extra.push('schlechte Sicht');
      last.push((foggy(w) ? 'Es bleibt meist neblig' : sun >= 0.3 && soaked(w) ? 'Das Wetter ist wechselhaft' : sun >= 0.7 ? (extra.length ? 'Es ist überwiegend sonnig' : 'Die Sonne scheint fast den ganzen Tag') : sun >= 0.3 ? 'Sonne und Wolken wechseln sich ab'
        : clear(w) ? 'Es bleibt meist bewölkt bei guter Sicht' : 'Es bleibt meist trüb' + (poorSight(w) ? ' bei schlechter Sicht' : ''))
        + (extra.length ? `, ${sun < 0.3 || foggy(w) ? 'dazu' : soaked(w) ? 'mit' : 'zeitweise mit'} ${and(extra)}` : ''));
    }
    if (w.gust != null) {
      const g = Math.round(w.gust);
      last.push(w.gust >= 70 ? `Sturmböen bis ${g} km/h können Lifte stoppen` : w.gust >= 40 ? `am Berg ist es windig, mit Böen bis ${g} km/h` : 'es weht wenig Wind'); // ab 40 km/h kostet Wind Punkte
    }
    if (last.length) out.push(cap(last.join(', ')).replace(/, (Sturmböen|am Berg)/, extra.length ? ', und $1' : sun >= 0.3 ? ', aber $1' : ' und $1').replace(', es weht', (extra.length ? ',' : '') + ' und es weht') + '.');
    return out.join(' ');
  }
  const api = { short, long, reported, sky };
  if (typeof module !== 'undefined') module.exports = api; else root.Notes = api;
})(typeof window !== 'undefined' ? window : globalThis);
