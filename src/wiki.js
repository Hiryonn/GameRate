// Fiches de jeux : Wikipédia (via Wikidata, sa base de données) et Fandom.
//  - Wikidata (https://query.wikidata.org) : liste des jeux, titres français, date de sortie,
//    genres, plateformes, développeurs, éditeurs, série, liens. Gratuit, sans clé.
//  - Wikipédia : résumé en français (fr.wikipedia.org, sinon l'anglais traduit) et jaquette
//    (l'image de l'infobox de la page anglaise, sinon française).
//  - Fandom : le wiki du jeu (propriété Wikidata P6262) pour les images et le lien.
// Les notes ne viennent jamais de ces sites : seulement des utilisateurs de GameRate.
// Wikimedia demande un User-Agent qui dit qui appelle : https://meta.wikimedia.org/wiki/User-Agent_policy
'use strict';

const WDQS = 'https://query.wikidata.org/sparql?format=json&query=';
const UA = 'GameRate/1.0 (https://github.com/Hiryonn/ednid-factory; Ednid Factory)';
const PAGE = 30;
const GAME = 'wd:Q7889'; // « jeu vidéo »
const ADULT_IDS = [1046788, 3362070]; // eroge, jeu vidéo érotique : jamais affichés
const ADULT = ADULT_IDS.map(id => 'wd:Q' + id);

let fetchImpl = (...a) => fetch(...a);
function setFetch(f) { if (f) fetchImpl = f; }

const netError = msg => Object.assign(new Error(msg), { network: true });

/* ------------------------------------ Réseau ------------------------------------ */
// Trois requêtes à la fois au plus (Wikidata en accepte cinq par adresse)
let running = 0;
const waiting = [];
async function limited(fn) {
  if (running >= 3) await new Promise(r => waiting.push(r));
  running++;
  try { return await fn(); } finally { running--; const next = waiting.shift(); if (next) next(); }
}

const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;
function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.p;
  const p = fn();
  cache.set(key, { at: Date.now(), p });
  p.catch(() => cache.delete(key));
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return p;
}

async function getJson(url, what, timeout = 45000, tries = 3) {
  return limited(async () => {
    let res;
    try {
      res = await fetchImpl(url, { headers: { Accept: 'application/json, application/sparql-results+json', 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
    } catch (e) {
      throw netError(/timeout|abort/i.test(e.name + e.message) ? `${what} met trop de temps à répondre, réessaie dans un instant` : `Pas de connexion à ${what} (internet, pare-feu ?) : ${e.message}`);
    }
    if ((res.status === 429 || res.status >= 500) && tries > 1) {
      await new Promise(r => setTimeout(r, 3000 + Math.random() * 2000));
      return { retry: true };
    }
    if (!res.ok) throw netError(`${what} : erreur ${res.status}`);
    try { return { data: await res.json() }; } catch { throw netError(`${what} : réponse illisible`); }
  }).then(r => (r.retry ? getJson(url, what, timeout, tries - 1) : r.data));
}

const sparql = q => cached('q' + q, async () => {
  const d = await getJson(WDQS + encodeURIComponent(q), 'Wikidata');
  return (d.results && d.results.bindings) || [];
});
function mw(host, params, what = 'Wikipédia') {
  const qs = new URLSearchParams({ format: 'json', formatversion: '2', ...params }).toString();
  return cached(host + qs, () => getJson(`https://${host}/api.php?${qs}`, what, 20000));
}
const wpApi = (lang, params) => mw(`${lang}.wikipedia.org/w`, params);

/* ---------------------------------- Identifiants ---------------------------------- */
// Dans GameRate, un jeu = son numéro Wikidata (Q17185964 -> 17185964), gardé tel quel en ligne
const qid = id => 'Q' + (+id);
const num = uri => +(String(uri || '').match(/Q(\d+)$/) || [])[1] || 0;
const v = b => (b ? b.value : '');

// Plateformes connues : nom court affiché sur les cartes
const PLATFORM_ABBR = {
  1406: 'PC', 63184502: 'PS5', 5014725: 'PS4', 10683: 'PS3', 10680: 'PS2', 10677: 'PS1', 170325: 'PSP', 188808: 'PS Vita',
  98973368: 'Xbox Series', 13361286: 'Xbox One', 48263: 'Xbox 360', 132020: 'Xbox', 122761124: 'Switch 2', 19610114: 'Switch',
  56942: 'Wii U', 8079: 'Wii', 182172: 'GameCube', 184839: 'N64', 183259: 'SNES', 172742: 'NES', 203597: '3DS', 170323: 'DS',
  188642: 'GBA', 203992: 'GBC', 186437: 'Game Boy', 10676: 'Mega Drive', 184198: 'Dreamcast', 200912: 'Saturn', 209868: 'Master System',
  751719: 'Game Gear', 48493: 'iOS', 64350339: 'iPadOS', 94: 'Android', 14116: 'Mac', 13522376: 'Mac', 388: 'Linux', 170434: 'DOS',
  192851: 'Arcade', 99775: 'C64', 100047: 'Amiga', 627302: 'Atari ST', 23882: 'ZX Spectrum', 478829: 'Amstrad CPC', 6368: 'Navigateur',
};

// Genres que Wikidata ne nomme qu'en anglais
const GENRES_FR = {
  333967: 'survival horror', 7888616: 'party game', 107542373: 'space opera', 130270628: 'combat en 3D', 111184276: 'dark fantasy', 105702790: 'jeu de Noël',
  124365333: 'mecha', 2127647: 'tir sur rails', 3739535: 'jeu artistique', 133884291: 'néo-noir', 129695809: 'tir contre des hordes', 123198231: 'apocalypse zombie',
  113940368: 'horreur psychologique', 105702814: "jeu d'Halloween", 113259250: 'vampires', 113259205: 'zombies', 113939436: 'parodie', 10308060: 'puzzle à pièces qui tombent',
  54314590: 'voyage dans le temps', 116680021: 'conduite', 129722891: 'horreur et science-fiction', 139304815: 'horreur et science-fiction', 8018891: 'aventure romantique',
  114444607: 'humour noir', 1823737: 'jeu textuel', 113940312: 'gothique', 133892278: 'policier', 133287150: 'style rétro', 116280691: 'super-héros',
  122766396: 'réalité augmentée', 117474613: 'apprivoisement de monstres', 102259548: 'steampunk', 14411698: 'romance', 114444802: 'fantasy urbaine', 123198217: 'apocalyptique',
  104861501: 'jeu de dactylographie', 63645039: 'arts martiaux mixtes',
  5252671: 'jeu à deux', 113645065: 'action spectaculaire', 136849242: 'plates-formes isométrique', 131317489: 'course de mascottes', 104819482: 'plates-formes et collecte',
  98559103: 'multijoueur contre des bots', 110639931: 'combat sur plates-formes', 108882014: 'tir et butin', 96195505: 'plates-formes cinématique', 130270654: 'combat en arène',
  130287890: 'jeu de maladresse', 56324412: 'tir en arène', 142245680: 'conduite à missions', 845159: "boys' love", 71471444: 'pom-pom girls', 107494132: 'coopération locale',
  124694932: 'vie à la ferme', 115770254: 'multijoueur asymétrique', 61008929: 'multijoueur en réseau local', 136222627: 'tir nerveux', 48758400: 'navires personnifiés',
  108380937: 'gestion du trafic', 126598654: 'mini-jeux', 135314770: 'action et chasse', 124539804: 'alchimie', 5110393: 'jeu chrétien', 130728111: 'existentialiste',
  120373196: 'tactique', 133248557: 'rétrofuturiste', 60982656: 'course automatique', 71472303: 'sport imaginaire', 114444644: 'hard science-fiction', 118444867: 'horreur à mascotte',
  133892347: 'surréaliste', 116236799: 'espace', 109594644: 'réalité virtuelle sociale', 125610721: 'joueurs contre joueurs et environnement', 63914927: 'course à cascades',
  29621749: 'drame familial', 132151524: 'enquête criminelle', 17042400: 'dernier survivant', 115105241: "tir à l'ancienne", 134929728: 'éducatif (mathématiques)',
  116811570: 'plates-formes en 2,5D', 71477837: 'course de jet-ski', 59536813: 'horreur surnaturelle', 133892179: 'thriller psychologique', 63645033: 'sumo',
  114444816: 'fantasy médiévale', 122229711: 'romance lesbienne', 109529923: 'espionnage', 111515095: 'plates-formes verticale', 126416399: 'horreur inversée', 124973056: 'jeu apaisant',
  136410202: "gestion d'inventaire", 133892226: 'film noir', 116236809: 'plates-formes et rythme', 7674123: 'wargame tactique', 7835145: 'puzzle de transport',
  116703284: 'simulation de commerce', 11322147: "arcade à cartes", 130287894: 'simulation de métier', 117428071: 'simulation militaire', 113940304: 'horreur corporelle',
  135159048: 'jeu qui parle de jeux', 124986412: 'jeu social massivement multijoueur', 4096094: 'MMORPG sur navigateur', 63106609: 'tir à la Cabal',
};

/* --------------------------------- Fiches légères --------------------------------- */
const COVER_W = 400;
// Jaquettes : image de l'infobox de Wikipédia (anglais d'abord : la française n'a pas le droit aux jaquettes)
async function covers(list) {
  const out = new Map();
  for (const lang of ['en', 'fr']) {
    const todo = list.filter(g => !out.has(g.id) && g.wiki[lang]);
    for (let i = 0; i < todo.length; i += 50) {
      const part = todo.slice(i, i + 50);
      try {
        const d = await wpApi(lang, { action: 'query', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: String(COVER_W), pilicense: 'any', redirects: '1', titles: part.map(g => g.wiki[lang]).join('|') });
        const q = d.query || {};
        const alias = new Map();
        for (const r of [...(q.normalized || []), ...(q.redirects || [])]) alias.set(r.to, r.from);
        const byTitle = new Map();
        for (const p of q.pages || []) if (p.thumbnail) byTitle.set(p.title, p.thumbnail.source);
        for (const g of part) {
          let src = byTitle.get(g.wiki[lang]);
          if (!src) for (const [to, from] of alias) if (from === g.wiki[lang] || alias.get(from) === g.wiki[lang]) src = src || byTitle.get(to);
          if (src) out.set(g.id, src);
        }
      } catch { /* hors ligne : sans jaquette */ }
    }
  }
  // image de Wikidata (Commons), rarement une jaquette mais mieux que rien
  for (const g of list) if (!out.has(g.id) && g.image) out.set(g.id, g.image.replace(/^http:/, 'https:') + `?width=${COVER_W}`);
  return out;
}

const PROPS_CARD = { P136: 'genres', P400: 'platforms', P178: 'developers', P123: 'publishers' };
const PROPS_DETAIL = { ...PROPS_CARD, P179: 'series', P404: 'modes', P57: 'directors', P86: 'composers', P58: 'writers', P408: 'engines', P8345: 'franchises' };

// Une seule valeur : celles marquées « préférées » sur Wikidata, sinon les normales (jamais les périmées)
function claims(e, prop) {
  const all = ((e.claims || {})[prop] || []).filter(c => c.rank !== 'deprecated' && c.mainsnak && c.mainsnak.datavalue);
  const best = all.filter(c => c.rank === 'preferred');
  return (best.length ? best : all).map(c => c.mainsnak.datavalue.value);
}
const entitiesUrl = params => 'https://www.wikidata.org/w/api.php?' + new URLSearchParams({ action: 'wbgetentities', format: 'json', formatversion: '2', languages: 'fr|mul|en', ...params });
async function entities(ids, what) {
  const parts = [];
  for (let i = 0; i < ids.length; i += 50) parts.push(ids.slice(i, i + 50));
  const res = await Promise.all(parts.map(p => getJson(entitiesUrl({ ids: p.map(qid).join('|'), props: what }), 'Wikidata', 25000)));
  return res.flatMap(d => Object.values(d.entities || {})).filter(e => e.missing === undefined);
}

// Noms français des genres, plateformes, studios… (gardés en mémoire ; le catalogue en connaît déjà beaucoup)
const names = new Map();
const labelOf = e => { const l = e.labels || {}; return ((l.fr || l.mul || l.en) || {}).value || ''; };
const nameOf = id => GENRES_FR[id] || names.get(id) || CAT.noms[id] || '';
async function loadNames(ids) {
  const missing = [...new Set(ids)].filter(id => id && !nameOf(id));
  if (missing.length) for (const e of await entities(missing, 'labels')) names.set(num(e.id), labelOf(e));
}

// Fiches lues directement sur Wikidata (API wbgetentities, ~0,3 s ; le service SPARQL met 1 à 15 s)
const load = (ids, props) => {
  const list = [...new Set(ids.map(Number).filter(n => n > 0))];
  return cached('e' + Object.keys(props).length + ':' + list.join(), () => loadEntities(list, props));
};
async function loadEntities(list, props) {
  const games = new Map();
  for (const e of await entities(list, 'labels|claims|sitelinks')) {
    const links = e.sitelinks || {}, l = e.labels || {};
    const g = { id: num(e.id), labels: {}, dates: [], sitelinks: Object.keys(links).length, wiki: {}, image: '', rel: {}, ids: {} };
    for (const k of ['fr', 'en', 'mul']) if (l[k]) g.labels[k] = l[k].value;
    // « +2017-03-00T00:00:00Z » (mois ou année seulement) -> premier jour
    g.dates = claims(e, 'P577').map(d => String(d.time || '').replace(/^\+/, '').replace(/-00/g, '-01')).filter(d => /^\d{4}-/.test(d));
    for (const k of ['en', 'fr']) if (links[k + 'wiki']) g.wiki[k] = links[k + 'wiki'].title;
    const img = claims(e, 'P18')[0];
    if (img) g.image = 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(img);
    for (const [p, key] of Object.entries(props)) g.rel[key] = [...new Set(claims(e, p).map(x => num(x.id)).filter(Boolean))];
    for (const [p, key] of [['P6262', 'fandom'], ['P856', 'sites'], ['P1733', 'steam']]) g.ids[key] = claims(e, p).map(String);
    games.set(g.id, g);
  }
  await loadNames([...games.values()].flatMap(g => Object.values(g.rel).flat()));
  for (const g of games.values()) for (const k of Object.keys(g.rel)) g.rel[k] = g.rel[k].map(id => ({ id, name: nameOf(id) })).filter(x => x.name);
  return list.map(id => games.get(id)).filter(g => g && (g.labels.fr || g.labels.en || g.labels.mul));
}

const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
function norm(g, cover) {
  const original = g.labels.en || g.labels.mul || g.labels.fr || '';
  const dates = g.dates.filter(d => /^\d{4}-/.test(d)).sort();
  const first = dates[0] ? Date.parse(dates[0]) : NaN;
  const rel = k => g.rel[k] || [];
  return {
    id: g.id,
    qid: qid(g.id),
    title: { original, french: g.labels.fr && g.labels.fr !== original ? g.labels.fr : '' },
    cover: cover || '',
    releaseDate: Number.isFinite(first) ? Math.floor(first / 1000) : null,
    year: Number.isFinite(first) ? new Date(first).getUTCFullYear() : null,
    genres: rel('genres').map(x => cap(x.name)),
    genreIds: rel('genres').map(x => x.id),
    themes: [],
    platforms: rel('platforms').map(p => ({ id: p.id, abbr: PLATFORM_ABBR[p.id] || p.name, name: p.name })),
    developers: rel('developers').map(x => x.name),
    publishers: rel('publishers').map(x => x.name),
    sitelinks: g.sitelinks,
    wiki: g.wiki,
  };
}

/* ------------------------------ Catalogue intégré ------------------------------
 * ressources/jeux.json (tools/catalogue.js) : les ~7 000 jeux les plus connus, pour Parcourir et
 * l'accueil sans attendre Wikidata. Ligne : [id, titre fr, titre d'origine, date, pages Wikipédia,
 * page anglaise, page française, genres[], plateformes[], modes[], développeurs[], série]. */
let CAT = { at: '', rows: [], byId: new Map(), noms: {} };
function setCatalogue(json) {
  if (!json || !Array.isArray(json.games)) return false;
  const rows = json.games.filter(r => Array.isArray(r) && r[0] > 0).sort((a, b) => b[4] - a[4]);
  CAT = { at: json.generatedAt || '', rows, byId: new Map(rows.map(r => [r[0], r])), noms: json.noms || {} };
  return true;
}
const catalogueDate = () => CAT.at;
function fromCatalogue(r) {
  const name = id => GENRES_FR[id] || CAT.noms[id] || '';
  const t = r[3] ? Date.parse(r[3] + 'T00:00:00Z') : NaN;
  return {
    id: r[0], labels: { fr: r[1] || r[2], en: r[2] }, dates: r[3] ? [r[3] + 'T00:00:00Z'] : [], sitelinks: r[4], wiki: { en: r[5] || '', fr: r[6] || '' }, image: '',
    rel: {
      genres: r[7].map(id => ({ id, name: name(id) })), platforms: r[8].map(id => ({ id, name: name(id) })),
      modes: r[9].map(id => ({ id, name: name(id) })), developers: r[10].map(id => ({ id, name: name(id) })), publishers: [],
    },
    _t: t,
  };
}

// Plusieurs fiches légères d'un coup, dans l'ordre demandé (catalogue d'abord, Wikidata pour le reste)
async function cards(ids) {
  const list = [...new Set(ids.map(Number).filter(n => n > 0))];
  const missing = list.filter(id => !CAT.byId.has(id));
  const fetched = missing.length ? await load(missing, PROPS_CARD) : [];
  const by = new Map(fetched.map(g => [g.id, g]));
  for (const id of list) if (CAT.byId.has(id)) by.set(id, fromCatalogue(CAT.byId.get(id)));
  const games = list.map(id => by.get(id)).filter(Boolean);
  const cov = await covers(games);
  return games.map(g => norm(g, cov.get(g.id)));
}

// Parcourir sans texte, depuis le catalogue : instantané
function catalogueIds(f = {}, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  let rows = CAT.rows.filter(r =>
    (!f.genre || r[7].includes(+f.genre)) && (!f.platform || r[8].includes(+f.platform)) && (!f.mode || r[9].includes(+f.mode)) &&
    (!f.year || String(r[3]).startsWith(String(+f.year))));
  if (f.sort === 'recent') rows = rows.filter(r => r[3] && r[3] <= today).sort((a, b) => b[3].localeCompare(a[3]) || b[4] - a[4]);
  else if (f.sort === 'upcoming') rows = rows.filter(r => r[3] > today);
  return rows.map(r => r[0]);
}

/* --------------------------------- Fiche complète --------------------------------- */
// Introduction de la page Wikipédia (texte brut)
async function extract(lang, title) {
  if (!title) return '';
  const d = await wpApi(lang, { action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', redirects: '1', titles: title });
  const p = ((d.query && d.query.pages) || [])[0];
  return (p && p.extract ? p.extract : '').replace(/\n{3,}/g, '\n\n').trim();
}

// Wikis Fandom « fourre-tout » : on préfère le wiki de la série
const FANDOM_GENERIC = /^(gamicus|video-game-databank|video-games|videogames|tropedia|vgdb|nintendo|nintendo-switch|nes|snes|n64|nintendo64|gamecube|gameboy|gba|nintendods|3ds|playstation|xbox|wii|wiiu|microsoft|sony|sega|steam|gaming|games|doblaje|voiceacting|vgmusic|speedrun)$/i;
function pickFandom(values, title = '') {
  const list = values.map(x => String(x || '')).filter(x => /^[a-z0-9-]+:.+/i.test(x)); // pas les wikis traduits (« es.doblaje: »)
  const own = list.filter(x => !FANDOM_GENERIC.test(x.split(':')[0]));
  // le wiki qui porte le nom du jeu ou de sa série (« zelda » pour The Legend of Zelda), sinon le premier
  const slug = s => String(s).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  const best = own.find(x => slug(title).includes(slug(x.split(':')[0]))) || own[0] || '';
  if (!best) return null;
  const k = best.indexOf(':');
  return { wiki: best.slice(0, k), page: best.slice(k + 1).replace(/_/g, ' ') };
}
const fandomUrl = f => `https://${f.wiki}.fandom.com/wiki/${encodeURIComponent(f.page.replace(/ /g, '_'))}`;

async function details(id) {
  id = +id;
  const [g] = await load([id], PROPS_DETAIL);
  if (!g) throw new Error('Jeu introuvable sur Wikidata');
  // jaquette et résumé en même temps : Wikipédia en français, sinon l'anglais (traduit par main.js)
  const [cov, fr, en] = await Promise.all([
    covers([g]),
    extract('fr', g.wiki.fr).catch(() => ''),
    g.wiki.fr ? Promise.resolve('') : extract('en', g.wiki.en).catch(() => ''),
  ]);
  const m = norm(g, cov.get(g.id));
  let summary = fr, summaryLang = fr ? 'fr' : '';
  if (!summary) {
    summary = en || (g.wiki.en ? await extract('en', g.wiki.en).catch(() => '') : '');
    summaryLang = summary ? 'en' : '';
  }
  const fandom = pickFandom(g.ids.fandom, m.title.original);
  const sites = [...new Set(g.ids.sites.filter(u => /^https:\/\//i.test(u)))].slice(0, 2);
  const steam = g.ids.steam[0];
  // même série : les autres jeux, dans l'ordre de sortie
  const series = (g.rel.series || [])[0];
  let similar = [];
  const inCat = CAT.rows.filter(r => series && r[11] === series.id && r[0] !== id);
  if (inCat.length) {
    // série connue du catalogue : instantané, dans l'ordre de sortie
    similar = await cards(inCat.sort((a, b) => String(a[3] || '9').localeCompare(String(b[3] || '9'))).slice(0, 24).map(r => r[0])).catch(() => []);
  } else if (series) {
    try {
      const found = await wdSearch(`haswbstatement:P31=Q7889 haswbstatement:P179=${qid(series.id)}`, 25);
      similar = (await cards(found.filter(x => x !== id).slice(0, 24))).sort((a, b) => (a.releaseDate || 9e9) - (b.releaseDate || 9e9));
    } catch { /* série indisponible */ }
  }
  const rel = k => (g.rel[k] || []).map(x => x.name);
  return {
    ...m,
    summary,
    summaryLang,
    storyline: '',
    banner: '',
    screenshots: [],
    artworks: [],
    videos: [],
    modes: rel('modes').map(cap),
    perspectives: [],
    collection: series ? series.name : '',
    franchise: rel('franchises')[0] || '',
    directors: rel('directors'), composers: rel('composers'), writers: rel('writers'), engines: rel('engines'),
    altNames: [g.labels.mul].filter(x => x && x !== m.title.original && x !== m.title.french),
    websites: [
      g.wiki.fr ? `https://fr.wikipedia.org/wiki/${encodeURIComponent(g.wiki.fr.replace(/ /g, '_'))}` : '',
      g.wiki.en ? `https://en.wikipedia.org/wiki/${encodeURIComponent(g.wiki.en.replace(/ /g, '_'))}` : '',
      fandom ? fandomUrl(fandom) : '',
      ...sites,
      steam ? `https://store.steampowered.com/app/${encodeURIComponent(steam)}` : '',
      `https://www.wikidata.org/wiki/${qid(id)}`,
    ].filter(Boolean),
    releases: [],
    parent: null,
    similar,
    seriesName: series ? series.name : '',
    related: [],
    fandom,
    timeToBeat: null,
  };
}

// Images du wiki Fandom du jeu (captures, artworks, personnages), demandées à part.
// Une page de wiki contient aussi des drapeaux, logos et icônes de menu : écartés. Les captures et
// illustrations passent devant, puis les fichiers qui portent le même préfixe que la plupart (« BotW … »).
const FANDOM_JUNK = /(^|[\s_-])(flags?|logos?|icons?|sprites?|badges?|pegi|esrb|usk|cero|oflc|ratings?|no image|placeholder|button|background|requirements|quicklinks|navbox|exclamation)([\s_.0-9-]|$)/i;
const FANDOM_BEST = /screenshot|artwork|key ?-?art|wallpaper|promo|concept|poster|capture/i;
async function fandomImages(f, max = 24) {
  if (!f || !f.wiki || !f.page) return [];
  const pages = new Map();
  let next = {};
  for (let i = 0; i < 3 && next; i++) { // les détails arrivent par paquets de 50 fichiers
    const d = await mw(`${f.wiki}.fandom.com`, {
      action: 'query', generator: 'images', titles: f.page, gimlimit: '100', redirects: '1',
      prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: '480', ...next,
    }, 'Fandom');
    for (const p of (d.query && d.query.pages) || []) if ((p.imageinfo || [])[0]) pages.set(p.title, p.imageinfo[0]);
    next = d.continue || null;
  }
  const name = t => String(t || '').replace(/^[^:]*:/, '');
  const list = [...pages].map(([t, i]) => ({ ...i, name: name(t) }))
    .filter(i => /image\/(jpeg|png|webp)/.test(i.mime) && i.width >= 400 && i.height >= 200 && i.width / i.height < 4 && !FANDOM_JUNK.test(i.name));
  const prefix = i => i.name.split(/[\s_-]/)[0].toLowerCase();
  const count = new Map();
  for (const i of list) count.set(prefix(i), (count.get(prefix(i)) || 0) + 1);
  const rank = i => (FANDOM_BEST.test(i.name) ? 1 : 0) + (count.get(prefix(i)) > 2 ? 2 : 0);
  return list.sort((a, b) => rank(b) - rank(a)).map(i => ({ thumb: i.thumburl || i.url, full: i.url })).slice(0, max);
}

/* ------------------------------------ Parcourir ------------------------------------ */
const isoDay = t => new Date(t).toISOString().slice(0, 10) + 'T00:00:00Z';
const notAdult = `FILTER NOT EXISTS { ?g wdt:P136 ?adult . VALUES ?adult { ${ADULT.join(' ')} } }`;

/**
 * Requête SPARQL de parcours (sans texte cherché).
 * f = { genre, platform, year, mode, sort: popular | recent | upcoming }
 */
function browseQuery(f = {}, page = 1, now = Date.now()) {
  const where = [`?g wdt:P31 ${GAME} ; wikibase:sitelinks ?sl .`];
  if (f.genre) where.push(`?g wdt:P136 wd:${qid(f.genre)} .`);
  if (f.platform) where.push(`?g wdt:P400 wd:${qid(f.platform)} .`);
  if (f.mode) where.push(`?g wdt:P404 wd:${qid(f.mode)} .`);
  const filtered = f.genre || f.platform || f.mode || f.year;
  let order = 'DESC(?sl)';
  if (f.year) where.push(`?g wdt:P577 ?d . FILTER(?d >= "${+f.year}-01-01T00:00:00Z"^^xsd:dateTime && ?d < "${+f.year + 1}-01-01T00:00:00Z"^^xsd:dateTime)`);
  if (f.sort === 'recent') {
    where.push(`?g wdt:P577 ?r . FILTER(?r <= "${isoDay(now)}"^^xsd:dateTime && ?r > "${isoDay(now - (filtered ? 3650 : 120) * 86400000)}"^^xsd:dateTime) FILTER(?sl >= 3)`);
    order = 'DESC(?r) DESC(?sl)';
  } else if (f.sort === 'upcoming') {
    where.push(`?g wdt:P577 ?r . FILTER(?r > "${isoDay(now)}"^^xsd:dateTime && ?r < "${new Date(now).getUTCFullYear() + 4}-01-01T00:00:00Z"^^xsd:dateTime)`);
    order = 'DESC(?sl)';
  } else if (!filtered) where.push('FILTER(?sl >= 25)'); // sans filtre : seulement les jeux connus (sinon trop lent)
  return `SELECT DISTINCT ?g ?sl WHERE { ${where.join(' ')} ${notAdult} } ORDER BY ${order} LIMIT ${PAGE + 1} OFFSET ${(Math.max(1, page) - 1) * PAGE}`;
}

// Recherche par texte : moteur de recherche de Wikidata, limité aux jeux vidéo (et aux filtres)
function searchText(f = {}) {
  const text = String(f.q || '').replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  let s = `${text} haswbstatement:P31=Q7889`;
  if (f.genre) s += ` haswbstatement:P136=${qid(f.genre)}`;
  if (f.platform) s += ` haswbstatement:P400=${qid(f.platform)}`;
  if (f.mode) s += ` haswbstatement:P404=${qid(f.mode)}`;
  return s;
}
function searchQuery(f = {}, page = 1) {
  const s = searchText(f);
  return `SELECT ?g ?ord WHERE { SERVICE wikibase:mwapi { bd:serviceParam wikibase:api "Search" ; wikibase:endpoint "www.wikidata.org" ;
    mwapi:srsearch ${JSON.stringify(s)} ; mwapi:srlimit "${PAGE + 1}" ; mwapi:sroffset "${(Math.max(1, page) - 1) * PAGE}" .
    ?title wikibase:apiOutput mwapi:title . ?ord wikibase:apiOrdinal true . } BIND(IRI(CONCAT(STR(wd:), ?title)) AS ?g) } ORDER BY ?ord`;
}

async function wdSearch(srsearch, limit, offset = 0) {
  const d = await mw('www.wikidata.org/w', { action: 'query', list: 'search', srsearch, srlimit: String(limit), sroffset: String(offset) }, 'Wikidata');
  return ((d.query && d.query.search) || []).map(x => num(x.title));
}
// Recherche directe (rapide) ; si l'API refuse, la même recherche passe par le service SPARQL
async function searchIds(f, page) {
  try {
    return await wdSearch(searchText(f), PAGE + 1, (Math.max(1, page) - 1) * PAGE);
  } catch {
    return (await sparql(searchQuery(f, page))).map(b => num(v(b.g)));
  }
}

async function browse(f = {}, page = 1) {
  const q = String(f.q || '').trim();
  let found;
  if (q) found = await searchIds(f, page);
  else if (CAT.rows.length) found = catalogueIds(f).slice((Math.max(1, page) - 1) * PAGE, page * PAGE + 1);
  else found = (await sparql(browseQuery(f, page))).map(b => num(v(b.g)));
  const ids = [...new Set(found.filter(Boolean))];
  let items = (await cards(ids.slice(0, PAGE))).filter(m => !m.genreIds.some(g => ADULT_IDS.includes(g)));
  if (q && f.year) items = items.filter(m => m.year === +f.year); // la recherche ne sait pas filtrer par date
  return { items, hasNext: ids.length > PAGE };
}

// Rangées de l'accueil : le catalogue, complété par les jeux trop récents pour y être
// (liveIds : numéros trouvés par liveRow, gardés 12 h par main.js)
const ROW_SORT = { recent: 'recent', upcoming: 'upcoming', classics: 'popular' };
async function homeRow(kind, liveIds = [], now = Date.now()) {
  const sort = ROW_SORT[kind];
  if (!sort) return [];
  let ids = catalogueIds({ sort }, now);
  if (liveIds.length && kind !== 'classics') {
    const extra = liveIds.filter(id => !CAT.byId.has(id));
    ids = kind === 'upcoming' ? [...ids, ...extra] : [...extra, ...ids];
  }
  let items = await cards(ids.slice(0, 24));
  if (kind === 'recent') items.sort((a, b) => (b.releaseDate || 0) - (a.releaseDate || 0));
  if (kind === 'upcoming') items = items.filter(m => !m.releaseDate || m.releaseDate * 1000 > now).sort((a, b) => (b.sitelinks || 0) - (a.sitelinks || 0));
  return items.slice(0, 18);
}
// Sorties récentes et à venir demandées à Wikidata (15 à 60 s) : en arrière-plan seulement
async function liveRow(kind) {
  const sort = ROW_SORT[kind];
  if (!sort || kind === 'classics') return [];
  return (await sparql(browseQuery({ sort }, 1))).map(b => num(v(b.g))).filter(Boolean);
}

/* --------------------------------- Mise en forme --------------------------------- */
// Ce qu'on garde avec chaque entrée de la liste : de quoi l'afficher et calculer les stats hors ligne
function slim(m) {
  if (!m) return null;
  const t = m.title || {};
  return {
    title: t.original || '',
    french: t.french || '',
    cover: m.cover || '',
    year: m.year || null,
    releaseDate: m.releaseDate || null,
    genres: m.genres || [],
    platforms: (m.platforms || []).map(p => p.abbr).filter(Boolean),
    developer: (m.developers || [])[0] || '',
    averageScore: m.averageScore || null, // note GameRate quand main.js l'a ajoutée
  };
}

module.exports = { setFetch, setCatalogue, catalogueDate, catalogueIds, sparql, cards, details, fandomImages, browse, browseQuery, searchQuery, searchText, homeRow, liveRow, slim, norm, pickFandom, PLATFORM_ABBR, qid };
