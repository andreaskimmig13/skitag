/* Schneehöhen für Gebiete, zu denen LiftRadar keine oder keine passenden Werte hat.
   Liest die öffentlichen Schneeberichte und schreibt schneehoehen/werte.json. Klappt eine Seite nicht, bleibt ihr letzter Wert stehen;
   die App zeigt Werte nur, solange der Stand höchstens 4 Tage alt ist. */
const fs = require('fs'), path = require('path'), FILE = path.join(__dirname, 'werte.json');
const UA = 'skitag-schneehoehen (privat, github.com/andreaskimmig13/skitag)';
const MON = { jan: 1, feb: 2, mar: 3, mär: 3, apr: 4, may: 5, mai: 5, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
const cm = s => { const m = /^(\d{1,3}) ?(\|?cm)/.exec(s || ''); return m ? +m[1] : null; };

// Ortszeit (Berlin/Wien/Zürich) in einen eindeutigen Zeitpunkt umrechnen
function zeit(y, mo, d, h, mi) {
  const p = n => String(n).padStart(2, '0'), s = `${y}-${p(mo)}-${p(d)} ${p(h)}:${p(mi)}`;
  for (const o of ['+01:00', '+02:00']) { const t = new Date(s.replace(' ', 'T') + ':00' + o); if (!isNaN(t) && t.toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).startsWith(s)) return t.toISOString(); }
  return null;
}
const text = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '|').replace(/&nbsp;/g, ' ').replace(/&uuml;/g, 'ü').replace(/&ouml;/g, 'ö').replace(/[\s|]*\|[\s|]*/g, '|').replace(/\s+/g, ' ');

const lese = {
  bregenzerwald(t) {
    const m = /Letzte Aktualisierung Schneebericht:\|(\d+)\.(\d+)\.(\d{4}) (\d+):(\d+) Uhr\|Skigebiet Damüls-Mellau-Faschina\|(?:(?!Skigebiet ).){0,80}?Schneehöhe Berg:\|([^|]+)\|Schneehöhe Tal:\|([^|]+)/.exec(t);
    return m && { berg: cm(m[6]), tal: cm(m[7]), stand: zeit(m[3], m[2], m[1], m[4], m[5]) };
  },
  silvretta(t) {
    const d = /Letzt?es Update\|[^|]*?(\d+)\. ?([A-Za-zä]{3})[a-z]* (\d{4})\|(\d+):(\d+) Uhr\|Schneebericht\|(.{0,300})/.exec(t); if (!d) return null;
    const tal = /(\d+)\|cm\|Schneehöhe\|Tal/.exec(d[6]), berg = /(\d+)\|cm\|Schneehöhe\|Berg/.exec(d[6]);
    return { berg: berg ? +berg[1] : null, tal: tal ? +tal[1] : null, stand: zeit(d[3], MON[d[2].toLowerCase()], d[1], d[4], d[5]) };
  },
  schweiz(t) {
    const berg = /Schneehöhe Pistengebiet oben\|auf \d+ m ü\. M\.\|([^|]+)/.exec(t), tal = /Schneehöhe im Ort\|auf \d+ m ü\. M\.\|([^|]+)/.exec(t);
    const d = /Letzte Aktualisierung: (\d+)\.(\d+)\.(\d{4}), (\d+):(\d+)/.exec(t);
    return d && { berg: cm(berg?.[1]), tal: cm(tal?.[1]), stand: zeit(d[3], d[2], d[1], d[4], d[5]) };
  }
};
const SEITEN = {
  'at/damuels-mellau-faschina': ['bregenzerwald', 'Bregenzerwald Tourismus', 'https://www.bregenzerwald.at/berichte/schneebericht/'],
  'at/silvretta-montafon': ['silvretta', 'Silvretta Montafon', 'https://www.silvretta-montafon.at/de/schneebericht'],
  'ch/adelboden': ['schweiz', 'Schweiz Tourismus', 'https://snow.myswitzerland.com/schneebericht/adelboden-102/'],
  'ch/meiringen-hasliberg': ['schweiz', 'Schweiz Tourismus', 'https://snow.myswitzerland.com/schneebericht/meiringen-hasliberg-225/']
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
const ok = v => v === null || (v >= 0 && v <= 800);

async function main() {
  const werte = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {}; let fehler = 0;
  for (const [key, [art, quelle, url]] of Object.entries(SEITEN)) {
    try {
      const { origin, pathname } = new URL(url), rb = await get(origin + '/robots.txt');
      if (!rb.ok && rb.status !== 404) throw new Error('robots.txt Status ' + rb.status);
      if (rb.ok && !erlaubt(await rb.text(), pathname)) throw new Error('Auslesen nicht mehr erlaubt');
      const r = await get(url); if (!r.ok) throw new Error('Status ' + r.status);
      const w = lese[art](text(await r.text()));
      if (!w || !w.stand || w.berg === null || !ok(w.berg) || !ok(w.tal) || Date.parse(w.stand) > Date.now() + 36e5) throw new Error('Werte nicht gefunden ' + JSON.stringify(w));
      werte[key] = { ...w, quelle, url }; console.log(key, JSON.stringify(w));
    } catch (e) { fehler++; console.warn('::warning::' + key + ': ' + e.message); }
  }
  fs.writeFileSync(FILE, JSON.stringify(werte, null, 1) + '\n');
  if (fehler === Object.keys(SEITEN).length) process.exitCode = 1;
}
module.exports = { lese, erlaubt };
if (require.main === module) main();
