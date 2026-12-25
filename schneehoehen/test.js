/* Testlauf: Sind die Schneeberichte der Gebiete von GitHub aus lesbar und erlaubt? Speichert nichts. */
const UA = 'skitag-schneehoehen (privat, github.com/andreaskimmig13/skitag)';
const SEITEN = {
  'at/damuels-mellau-faschina': 'https://www.bregenzerwald.at/berichte/schneebericht/',
  'at/silvretta-montafon': 'https://www.silvretta-montafon.at/de/schneebericht',
  'at/silvretta-montafon (Ersatz)': 'https://www.montafon.at/de/skifahren-snowboarden/schneebericht',
  'ch/adelboden': 'https://snow.myswitzerland.com/schneebericht/adelboden-102/',
  'ch/meiringen-hasliberg': 'https://snow.myswitzerland.com/schneebericht/meiringen-hasliberg-225/'
};
const get = u => fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
// robots.txt: Regeln für alle (*), längste passende Regel gewinnt
function erlaubt(txt, pfad) {
  let gilt = false, vorherAgent = false; const regeln = [];
  for (const z of txt.split(/\r?\n/)) {
    const m = z.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/); if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'user-agent') { gilt = (vorherAgent && gilt) || m[2] === '*'; vorherAgent = true; continue; }
    vorherAgent = false;
    if (gilt && (k === 'allow' || k === 'disallow') && m[2]) regeln.push([k, m[2]]);
  }
  const passt = regeln.filter(([, r]) => new RegExp('^' + r.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')).test(pfad)).sort((a, b) => b[1].length - a[1].length || (a[0] === 'allow' ? -1 : 1));
  return !passt.length || passt[0][0] === 'allow';
}
(async () => {
  for (const [k, u] of Object.entries(SEITEN)) {
    console.log('\n=== ' + k + ' ' + u);
    try {
      const { origin, pathname } = new URL(u), rb = await get(origin + '/robots.txt'), txt = rb.ok ? await rb.text() : '';
      if (!rb.ok && rb.status !== 404) { console.log('robots.txt Status', rb.status, '- Seite nicht gelesen'); continue; }
      const ok = erlaubt(/<html/i.test(txt) ? '' : txt, pathname);
      console.log('robots.txt', rb.status, 'erlaubt:', ok); if (!ok) continue;
      const r = await get(u), h = await r.text(); console.log('Status', r.status, 'Zeichen', h.length); if (!r.ok) continue;
      const t = h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '|').replace(/&nbsp;/g, ' ').replace(/[\s|]*\|[\s|]*/g, '|').replace(/\s+/g, ' ');
      let n = 0, last = -999;
      for (const m of t.matchAll(/Schneeh(ö|&ouml;)he|Pistengebiet oben|Aktualisier|Letztes? Update/gi)) { if (m.index - last < 260 || n++ >= 7) continue; last = m.index; console.log('  >', t.slice(Math.max(0, m.index - 80), m.index + 260)); }
      if (!n) console.log('  Kein Treffer im Seitentext; im Quelltext:', /schneeh|snow_?(depth|height)/i.test(h));
    } catch (e) { console.log('Fehler', e.message, e.cause?.code || ''); }
  }
})();
