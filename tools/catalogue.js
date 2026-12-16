// Fabrique ressources/jeux.json : les jeux vidéo connus de Wikidata (ceux qui ont des pages
// Wikipédia dans au moins MIN langues), avec ce qu'il faut pour Parcourir et l'accueil sans attendre
// Wikidata (une requête « tous les jeux triés » y prend 30 à 60 s).
//
//   node tools/catalogue.js            (environ 2 minutes)
//   node tools/catalogue.js 5          (seuil de pages Wikipédia, 8 par défaut)
//
// Format compact : games = [id, titre français, titre d'origine, date de sortie (AAAA-MM-JJ),
// nombre de pages Wikipédia, page anglaise, page française, genres[], plateformes[], modes[],
// développeurs[], série] ; noms = { numéro Wikidata: nom en français }.
'use strict';
const fs = require('fs');
const path = require('path');

const MIN = +process.argv[2] || 8;
const UA = 'GameRate/1.0 (https://github.com/Hiryonn/ednid-factory; Ednid Factory) catalogue';
const ADULT = new Set([1046788, 3362070]);
const num = u => +(String(u || '').match(/Q(\d+)$/) || [])[1] || 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function sparql(q, tries = 4) {
  const res = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA }, signal: AbortSignal.timeout(90000) }).catch(e => ({ ok: false, status: 0, e }));
  if (!res.ok) {
    if (tries > 1) { await sleep(5000); return sparql(q, tries - 1); }
    throw new Error('Wikidata ' + res.status + (res.e ? ' ' + res.e.message : ''));
  }
  return (await res.json()).results.bindings;
}
const page = u => decodeURIComponent(String(u || '').split('/wiki/')[1] || '').replace(/_/g, ' ');

(async () => {
  console.log(`Jeux avec au moins ${MIN} pages Wikipédia…`);
  const idRows = await sparql(`SELECT ?g ?sl WHERE { ?g wdt:P31 wd:Q7889 ; wikibase:sitelinks ?sl . FILTER(?sl >= ${MIN}) }`);
  const games = new Map(idRows.map(b => [num(b.g.value), { sl: +b.sl.value, genres: [], platforms: [], modes: [], devs: [], series: 0 }]));
  console.log(`${games.size} jeux`);
  const ids = [...games.keys()];
  const PROPS = { P136: 'genres', P400: 'platforms', P404: 'modes', P178: 'devs' };
  for (let i = 0; i < ids.length; i += 250) {
    const values = ids.slice(i, i + 250).map(id => 'wd:Q' + id).join(' ');
    const [base, rel] = await Promise.all([
      sparql(`SELECT ?g ?fr ?en ?mul (MIN(?d) AS ?date) (SAMPLE(?enw) AS ?enwiki) (SAMPLE(?frw) AS ?frwiki) (SAMPLE(?s) AS ?series) WHERE { VALUES ?g { ${values} }
        OPTIONAL { ?g rdfs:label ?fr FILTER(lang(?fr) = "fr") } OPTIONAL { ?g rdfs:label ?en FILTER(lang(?en) = "en") } OPTIONAL { ?g rdfs:label ?mul FILTER(lang(?mul) = "mul") }
        OPTIONAL { ?g wdt:P577 ?d } OPTIONAL { ?g wdt:P179 ?s }
        OPTIONAL { ?enw schema:about ?g ; schema:isPartOf <https://en.wikipedia.org/> } OPTIONAL { ?frw schema:about ?g ; schema:isPartOf <https://fr.wikipedia.org/> }
      } GROUP BY ?g ?fr ?en ?mul`),
      sparql(`SELECT ?g ?p ?v WHERE { VALUES ?g { ${values} } VALUES ?p { ${Object.keys(PROPS).map(p => 'wdt:' + p).join(' ')} } ?g ?p ?v . }`),
    ]);
    for (const b of base) {
      const g = games.get(num(b.g.value));
      if (!g) continue;
      g.fr = g.fr || (b.fr && b.fr.value) || '';
      g.original = g.original || (b.en && b.en.value) || (b.mul && b.mul.value) || g.fr;
      if (b.date && /^\d{4}-/.test(b.date.value) && (!g.date || b.date.value < g.date)) g.date = b.date.value.slice(0, 10);
      g.enwiki = g.enwiki || page(b.enwiki && b.enwiki.value);
      g.frwiki = g.frwiki || page(b.frwiki && b.frwiki.value);
      g.series = g.series || num(b.series && b.series.value);
    }
    for (const b of rel) {
      const g = games.get(num(b.g.value));
      const key = PROPS[b.p.value.split('/').pop()];
      const v = num(b.v.value);
      if (g && key && v && !g[key].includes(v)) g[key].push(v);
    }
    process.stdout.write(`\r${Math.min(i + 250, ids.length)} / ${ids.length}`);
    await sleep(300);
  }
  console.log('');
  // noms en français des genres, plateformes, modes, studios et séries
  const ref = new Set();
  for (const g of games.values()) for (const k of ['genres', 'platforms', 'modes', 'devs']) g[k].forEach(x => ref.add(x));
  for (const g of games.values()) if (g.series) ref.add(g.series);
  const noms = {};
  const refs = [...ref];
  for (let i = 0; i < refs.length; i += 400) {
    const rows = await sparql(`SELECT ?v ?vLabel WHERE { VALUES ?v { ${refs.slice(i, i + 400).map(id => 'wd:Q' + id).join(' ')} } SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,mul,en". } }`);
    for (const b of rows) if (!/^Q\d+$/.test(b.vLabel.value)) noms[num(b.v.value)] = b.vLabel.value;
    await sleep(300);
  }
  const out = [];
  for (const [id, g] of games) {
    if (!g.original || g.genres.some(x => ADULT.has(x))) continue;
    const keep = list => list.filter(x => noms[x]);
    out.push([id, g.fr === g.original ? '' : g.fr, g.original, g.date || '', g.sl, g.enwiki, g.frwiki, keep(g.genres), keep(g.platforms), keep(g.modes), keep(g.devs).slice(0, 3), noms[g.series] ? g.series : 0]);
  }
  out.sort((a, b) => b[4] - a[4]);
  // seulement les noms utilisés
  const used = {};
  for (const r of out) for (const x of [...r[7], ...r[8], ...r[9], ...r[10], r[11]]) if (x) used[x] = noms[x];
  const file = path.join(__dirname, '..', 'ressources', 'jeux.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ generatedAt: new Date().toISOString(), min: MIN, games: out, noms: used }));
  console.log(`${out.length} jeux écrits dans ${file} (${Math.round(fs.statSync(file).size / 1024)} Ko)`);
})().catch(e => { console.error(e); process.exit(1); });
