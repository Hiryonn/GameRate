// Tests sans Electron ni réseau : node test/run.js
'use strict';
const assert = require('assert');
const L = require('../src/list');
const cloud = require('../src/cloud');
const wiki = require('../src/wiki');

let n = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const NOW = Date.UTC(2026, 11, 16, 12);
const media = (o = {}) => ({ title: 'Hollow Knight', genres: ['Platform', 'Adventure'], platforms: ['PC', 'Switch'], developer: 'Team Cherry', year: 2017, ...o });

test('nouvelle entrée « À jouer »', () => {
  const e = L.applyUpdate(null, { id: 5, status: 'PLANNING' }, media(), NOW);
  assert.strictEqual(e.id, 5); assert.strictEqual(e.status, 'PLANNING'); assert.strictEqual(e.hours, 0); assert.strictEqual(e.startedAt, null);
});
test('des heures sur un jeu « À jouer » -> En cours + date de début', () => {
  const e = L.applyUpdate(L.applyUpdate(null, { id: 5 }, media(), NOW), { hours: 2 }, null, NOW);
  assert.strictEqual(e.status, 'PLAYING'); assert.strictEqual(e.startedAt, '2026-12-16');
});
test('Terminé -> date de fin ; Fini à 100 % garde la date', () => {
  let e = L.applyUpdate(null, { id: 5, status: 'PLAYING', hours: 30 }, media(), NOW);
  e = L.applyUpdate(e, { status: 'COMPLETED' }, null, NOW);
  assert.strictEqual(e.completedAt, '2026-12-16');
  const later = L.applyUpdate(e, { status: 'MASTERED' }, null, NOW + 86400000 * 5);
  assert.strictEqual(later.completedAt, '2026-12-16', 'déjà fini : date inchangée');
});
test('rejouer un jeu fini -> une partie de plus', () => {
  let e = L.applyUpdate(null, { id: 5, status: 'COMPLETED' }, media(), NOW);
  e = L.applyUpdate(e, { status: 'PLAYING' }, null, NOW);
  assert.strictEqual(e.replays, 1);
});
test('heures bornées et arrondies au dixième', () => {
  assert.strictEqual(L.applyUpdate(null, { id: 1, hours: 12.345 }, media(), NOW).hours, 12.3);
  assert.strictEqual(L.applyUpdate(null, { id: 1, hours: -4 }, media(), NOW).hours, 0);
  assert.strictEqual(L.applyUpdate(null, { id: 1, hours: 9e9 }, media(), NOW).hours, 100000);
});
test('statut choisi explicitement : respecté', () => {
  const e = L.applyUpdate(null, { id: 5, status: 'PLANNING', hours: 3 }, media(), NOW);
  assert.strictEqual(e.status, 'PLANNING');
});
test('note bornée et arrondie', () => {
  assert.strictEqual(L.applyUpdate(null, { id: 1, score: 140 }, media(), NOW).score, 100);
  assert.strictEqual(L.applyUpdate(null, { id: 1, score: 72.4 }, media(), NOW).score, 72);
});
test('affichage des notes et des heures', () => {
  assert.strictEqual(L.formatScore(75, '10'), '7,5');
  assert.strictEqual(L.formatScore(80, '10'), '8');
  assert.strictEqual(L.formatScore(73, '100'), '73');
  assert.strictEqual(L.formatScore(80, '5'), '★★★★☆');
  assert.strictEqual(L.formatScore(0, '10'), '');
  assert.strictEqual(L.formatHours(12.5), '12,5 h');
});
test('journal', () => {
  const a = L.applyUpdate(null, { id: 5, status: 'PLAYING' }, media(), NOW);
  assert.strictEqual(L.describe(null, a), 'A commencé Hollow Knight');
  const b = L.applyUpdate(a, { hours: 4 }, null, NOW);
  assert.strictEqual(L.describe(a, b), 'A joué à Hollow Knight (4 h)');
  const c = L.applyUpdate(b, { status: 'MASTERED' }, null, NOW);
  assert.strictEqual(L.describe(b, c), 'A fini Hollow Knight à 100 %');
  assert.strictEqual(L.describe(c, null), 'A retiré Hollow Knight de sa liste');
});
test('stats du profil', () => {
  const list = [
    L.applyUpdate(null, { id: 1, status: 'COMPLETED', score: 90, hours: 40, platform: 'PC', favourite: true }, media(), NOW),
    L.applyUpdate(null, { id: 2, status: 'MASTERED', score: 70, hours: 80, platform: 'PC' }, media({ title: 'Celeste', genres: ['Platform'], developer: 'Maddy Makes Games', year: 2018 }), NOW),
    L.applyUpdate(null, { id: 3, status: 'PLANNING' }, media({ title: 'Silksong' }), NOW),
  ];
  const st = L.stats(list, NOW);
  assert.strictEqual(st.total, 2); assert.strictEqual(st.planned, 1);
  assert.strictEqual(st.hours, 120); assert.strictEqual(st.days, 5);
  assert.strictEqual(st.completed, 2); assert.strictEqual(st.mastered, 1);
  assert.strictEqual(st.meanScore, 80);
  assert.deepStrictEqual(st.genres[0], { name: 'Platform', count: 2, hours: 120, mean: 80 });
  assert.deepStrictEqual(st.platforms, [{ name: 'PC', count: 2 }]);
  assert.strictEqual(st.months[11].count, 2);
  assert.strictEqual(st.favourites.length, 1);
});
test('repères de progression', () => {
  const m = L.milestones(379);
  assert.deepStrictEqual(m.ticks, [300, 350, 400]);
});

/* ------------------------------ Liste en ligne ------------------------------ */
test('ligne envoyée : jamais les notes perso', () => {
  const e = L.applyUpdate(null, { id: 7, status: 'PLAYING', hours: 3.5, platform: 'PS5', notes: 'secret' }, media({ cover: 'https://x/c.jpg' }), NOW);
  const row = cloud.toRow(e);
  assert.strictEqual(row.game_id, 7); assert.strictEqual(row.hours, 3.5); assert.strictEqual(row.platform, 'PS5'); assert.strictEqual(row.cover, 'https://x/c.jpg');
  assert.ok(!JSON.stringify(row).includes('secret'));
  const back = cloud.fromRow({ ...row, updated_at: new Date(NOW).toISOString(), hours: '3.5' });
  assert.strictEqual(back.hours, 3.5); assert.strictEqual(back.id, 7);
});
test('fusion : la version la plus récente gagne', () => {
  const local = [{ id: 1, status: 'PLAYING', updatedAt: NOW }, { id: 2, status: 'PLANNING', updatedAt: NOW }];
  const remote = [{ id: 1, status: 'COMPLETED', updatedAt: NOW + 60000, media: {} }, { id: 3, status: 'DROPPED', updatedAt: NOW, media: {} }];
  const r = cloud.merge(local, remote);
  assert.deepStrictEqual(r.local.map(e => e.id).sort(), [1, 3]);
  assert.deepStrictEqual(r.upload.map(e => e.id), [2]);
});
test('chiffres GameRate seulement', () => {
  const m = cloud.applyCommunity({ id: 1 }, { members: 4, scored: 2, mean: 81.5, favourites: 1, hours: 42, scoreDistribution: [], statusDistribution: [] });
  assert.strictEqual(m.averageScore, 82); assert.strictEqual(m.popularity, 4); assert.strictEqual(m.communityHours, 42);
  const empty = cloud.applyCommunity({ id: 2, averageScore: 99 }, null);
  assert.strictEqual(empty.averageScore, null);
});

test('liste en ligne de plus de 1 000 jeux : tout est lu', async () => {
  // faux serveur : comme Supabase, jamais plus de 1 000 lignes par réponse, et chacun ne voit que ce qu'il demande
  const table = [];
  for (let i = 1; i <= 2300; i++) table.push({ user_id: 'moi', game_id: i, status: 'COMPLETED', score: 80, hours: '3.5', updated_at: new Date(NOW).toISOString() });
  for (let i = 1; i <= 1200; i++) table.push({ user_id: 'ami', game_id: i, status: i % 2 ? 'MASTERED' : 'PLAYING', score: 0, hours: '0', updated_at: new Date(NOW).toISOString() });
  cloud.setFetch(async url => {
    const u = new URL(url), p = u.searchParams;
    let rows = u.pathname.endsWith('/profiles') ? [{ id: 'ami', username: 'ami', display_name: 'Ami' }] : table;
    const who = p.get('user_id');
    if (who) { const [op, id] = who.split('.'); rows = rows.filter(r => (op === 'eq' ? r.user_id === id : r.user_id !== id)); }
    const from = +(p.get('offset') || 0);
    rows = rows.slice(from, from + Math.min(1000, +(p.get('limit') || 1000)));
    return { ok: true, status: 200, text: async () => JSON.stringify(rows) };
  });
  const acc = { signedIn: true, user: { id: 'moi' }, supabase: { url: 'https://test.invalid', anonKey: 'a', accessToken: 'b' } };
  const mine = await cloud.pull(acc);
  assert.strictEqual(mine.rows.length, 2300);
  assert.strictEqual(new Set(mine.rows.map(e => e.id)).size, 2300);
  const f = await cloud.friendsList(acc);
  assert.deepStrictEqual(f.rows.map(x => [x.name, x.total, x.completed, x.playing]), [['Ami', 1200, 600, 600]]);
  assert.strictEqual((await cloud.friendEntries(acc, 'ami')).rows.length, 1200);
});

/* ------------------------------ Wikipédia / Wikidata ------------------------------ */
test('recherche : jeux vidéo seulement, avec les filtres', () => {
  assert.strictEqual(wiki.searchText({ q: 'zelda "botw"', platform: 19610114 }), 'zelda botw haswbstatement:P31=Q7889 haswbstatement:P400=Q19610114');
});
test('parcours : filtres, tri et pages', () => {
  const q = wiki.browseQuery({ genre: 744038, sort: 'upcoming' }, 2, NOW);
  assert.ok(q.includes('?g wdt:P136 wd:Q744038 .'));
  assert.ok(q.includes('FILTER(?r > "2026-12-16T00:00:00Z"^^xsd:dateTime'));
  assert.ok(q.includes('OFFSET 30'));
  assert.ok(q.includes('FILTER NOT EXISTS'), 'jamais de jeux pour adultes');
  assert.ok(wiki.browseQuery({}, 1, NOW).includes('FILTER(?sl >= 25)'), 'sans filtre : jeux connus seulement');
});
test('catalogue : filtres et tris sans réseau', () => {
  wiki.setCatalogue({ generatedAt: '2026-12-16', noms: { 1: 'Plates-formes', 2: 'Nintendo Switch' }, games: [
    [10, '', 'Vieux', '2001-05-01', 50, 'Vieux', '', [1], [2], [], [], 0],
    [11, '', 'Récent', '2026-12-01', 20, 'Récent', '', [1], [], [], [], 0],
    [12, '', 'Futur', '2027-06-01', 30, 'Futur', '', [], [2], [], [], 0],
  ] });
  assert.deepStrictEqual(wiki.catalogueIds({}, NOW), [10, 12, 11], 'les plus connus d\'abord');
  assert.deepStrictEqual(wiki.catalogueIds({ sort: 'recent' }, NOW), [11, 10]);
  assert.deepStrictEqual(wiki.catalogueIds({ sort: 'upcoming' }, NOW), [12]);
  assert.deepStrictEqual(wiki.catalogueIds({ genre: 1, platform: 2 }, NOW), [10]);
  assert.deepStrictEqual(wiki.catalogueIds({ year: 2026 }, NOW), [11]);
  wiki.setCatalogue({ games: [] });
});
test('wiki Fandom : celui de la série plutôt que les wikis fourre-tout', () => {
  assert.deepStrictEqual(wiki.pickFandom(['gamicus:Breath_of_the_Wild', 'es.doblaje:BotW', 'zelda:The_Legend_of_Zelda:_Breath_of_the_Wild']), { wiki: 'zelda', page: 'The Legend of Zelda: Breath of the Wild' });
  assert.strictEqual(wiki.pickFandom(['gamicus:X']), null);
  assert.strictEqual(wiki.pickFandom(['nes:The_Legend_of_Zelda', 'zelda-archive:The_Legend_of_Zelda', 'zelda:The_Legend_of_Zelda'], 'The Legend of Zelda').wiki, 'zelda');
});
test('fiches légères : Wikidata + jaquette de Wikipédia', async () => {
  const calls = [];
  wiki.setFetch(async url => {
    calls.push(url);
    const ok = data => ({ ok: true, status: 200, json: async () => data });
    if (url.includes('wbgetentities')) {
      const p = new URL(url).searchParams;
      if (p.get('props') === 'labels') return ok({ entities: { Q343568: { id: 'Q343568', labels: { fr: { value: "jeu d'action-aventure" } } }, Q19610114: { id: 'Q19610114', labels: { mul: { value: 'Nintendo Switch' } } }, Q1: { id: 'Q1', labels: { en: { value: 'Nintendo EPD' } } } } });
      const item = (id, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value: { id } } } });
      return ok({ entities: { Q17185964: {
        id: 'Q17185964', labels: { fr: { value: 'Zelda BOTW' }, en: { value: 'The Legend of Zelda: Breath of the Wild' } },
        sitelinks: { enwiki: { title: 'The Legend of Zelda: Breath of the Wild' } },
        claims: { P577: [{ rank: 'normal', mainsnak: { datavalue: { value: { time: '+2017-03-00T00:00:00Z' } } } }], P136: [item('Q343568'), item('Q999', 'deprecated')], P400: [item('Q19610114')], P178: [item('Q1')] },
      } } });
    }
    return ok({ query: { pages: [{ title: 'The Legend of Zelda: Breath of the Wild', thumbnail: { source: 'https://upload.wikimedia.org/c.jpg' } }] } });
  });
  const [m] = await wiki.cards([17185964]);
  assert.strictEqual(m.id, 17185964); assert.strictEqual(m.year, 2017);
  assert.deepStrictEqual(m.title, { original: 'The Legend of Zelda: Breath of the Wild', french: 'Zelda BOTW' });
  assert.deepStrictEqual(m.genres, ["Jeu d'action-aventure"]);
  assert.deepStrictEqual(m.platforms, [{ id: 19610114, abbr: 'Switch', name: 'Nintendo Switch' }]);
  assert.strictEqual(m.cover, 'https://upload.wikimedia.org/c.jpg');
  assert.ok(calls.some(u => u.includes('pilicense=any')), "jaquette de l'infobox, même non libre");
  const s = wiki.slim(m);
  assert.deepStrictEqual(s.platforms, ['Switch']); assert.strictEqual(s.french, 'Zelda BOTW'); assert.strictEqual(s.developer, 'Nintendo EPD');
});
test('images Fandom : seulement les vraies images', async () => {
  wiki.setFetch(async url => {
    assert.ok(url.startsWith('https://zelda.fandom.com/api.php?'));
    return { ok: true, status: 200, json: async () => ({ query: { pages: [
      { title: 'File:Japan Flag.png', imageinfo: [{ mime: 'image/png', width: 800, height: 560, url: 'https://x/drapeau.png' }] },
      { title: 'File:BotW Guardian.png', imageinfo: [{ mime: 'image/png', width: 1280, height: 720, url: 'https://x/a.png', thumburl: 'https://x/a-480.png' }] },
      { title: 'File:Petit.png', imageinfo: [{ mime: 'image/png', width: 32, height: 32, url: 'https://x/icone.png' }] },
      { title: 'File:Vecteur.svg', imageinfo: [{ mime: 'image/svg+xml', width: 900, height: 900, url: 'https://x/logo.svg' }] },
    ] } }) };
  });
  const imgs = await wiki.fandomImages({ wiki: 'zelda', page: 'Breath of the Wild' });
  assert.deepStrictEqual(imgs, [{ thumb: 'https://x/a-480.png', full: 'https://x/a.png' }]);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); n++; } catch (e) { console.error('✗ ' + name); throw e; }
  }
  console.log(`${n} tests réussis`);
})().catch(() => process.exit(1));
