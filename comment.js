/* Kommentare zu einem Gebiet: kurz für die Übersicht, 2–3 Sätze für die aufgeklappte Karte. Feste Regeln, keine KI. */
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' ? require('./score.js') : root.Score;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const and = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1] : a[0] || '';

  // Bedeckt, aber trocken und mit weiter Sicht (ab 10 km, dort gibt es die vollen Sichtpunkte): nicht „trüb“ nennen
  const clear = w => w.vis != null && w.vis >= 10000 && w.rainDay < 0.5 && w.snowDay < 1;

  function short(r, rs) {
    if (r.closed) return 'Zurzeit geschlossen';
    const w = r.raw, c = r.c, z = w.zone.mid, good = [], bad = [], sun = w.sunH / Math.max(1, w.hours);
    if (w.gust3 >= 70) bad.push('Sturm am Berg'); else if (w.gust3 > 60) bad.push('viel Wind');
    if (c.wetter != null && w.rainH) bad.push(w.rainFrom >= 13 ? 'nachmittags Regen' : 'Regen');
    if (c.piste == null) bad.push('Pistenstand unbekannt');
    else if (w.unsure && w.share < 0.75) bad.push('Öffnung nach Sperrung unsicher');
    else if (w.share < 0.5) bad.push('wenig offen');
    else if (w.share >= 0.75) good.push(w.share >= 0.97 ? 'alles offen' : 'viel offen');
    if (c.schnee == null) bad.push('Schnee nicht bewertbar');
    else if (w.report && !w.report.good) bad.push(`${w.report.name ? `in ${w.report.name} ` : ''}${w.report.most}${w.report.word}er Schnee gemeldet`);
    else if (/tief/.test(z)) bad.push('viel ungewalzter Neuschnee');
    else if (c.schnee < 40) bad.push(/nass/.test(z) ? 'nasser Schnee' : /weich/.test(z) ? 'weicher Schnee' : /eisig/.test(z) ? 'harte Pisten' : 'schlechter Schnee');
    else if (c.schnee < 60) bad.push(/nass|weich/.test(z) ? 'weicher Schnee' : /eisig/.test(z) ? 'harte Pisten' : 'mäßiger Schnee');
    else good.push(/frisch/.test(z) ? 'frischer Schnee' : 'guter Schnee');
    if (c.wetter != null) {
      if (w.vis != null && w.vis < 1000 && sun <= 0.5) bad.push('schlechte Sicht'); // bei viel Sonne nur Nebelhinweis in der Karte
      else if (w.snowH >= 2) bad.push('Schneefall');
      else if (sun >= 0.6) good.push('sonnig');
      else if (sun < 0.2 && !w.rainH) bad.push(clear(w) ? 'bewölkt bei guter Sicht' : 'trüb');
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
    return a.length ? `Offen sind ${and(a)} (${rs.from}).${miss}` : `Zahlen zu Liften und Pisten fehlen (${rs.from}).`;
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
      : (z.low === z.high ? `Der Schnee ist meist ${z.mid}` : `Der Schnee ist oben ${z.high} und unten ${z.low}`) + said(w) + '.');
    const last = [];
    if (c.wetter != null) {
      const sun = w.sunH / Math.max(1, w.hours);
      last.push((sun >= 0.7 ? 'Die Sonne scheint fast den ganzen Tag' : sun >= 0.3 ? 'Sonne und Wolken wechseln sich ab' : clear(w) ? 'Es bleibt meist bewölkt bei guter Sicht' : 'Es bleibt meist trüb')
        + (w.rainDay >= 0.5 ? `, dazu ${S.fmt(w.rainDay)} mm Regen` : w.snowDay >= 1 ? `, dazu ${S.fmt(w.snowDay)} cm Schneefall` : w.vis != null && w.vis < 1000 ? (sun > 0.5 ? ', stellenweise ist Nebel möglich' : ' bei schlechter Sicht') : ''));
    }
    if (w.gust != null) {
      const g = Math.round(w.gust);
      last.push(w.gust >= 70 ? `Sturmböen bis ${g} km/h können Lifte stoppen` : w.gust >= 45 ? `am Berg ist es windig, mit Böen bis ${g} km/h` : 'es weht wenig Wind');
    }
    if (last.length) out.push(cap(last.join(', ')).replace(/, (Sturmböen|am Berg)/, w.sunH / Math.max(1, w.hours) >= 0.3 ? ', aber $1' : ' und $1').replace(', es weht', ' und es weht') + '.');
    return out.join(' ');
  }
  const api = { short, long, reported };
  if (typeof module !== 'undefined') module.exports = api; else root.Notes = api;
})(typeof window !== 'undefined' ? window : globalThis);
