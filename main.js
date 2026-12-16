'use strict';
require('./src/ednid-crash').install({ app: 'gamerate', electron: require('electron') }); // rapports de plantage (launcher)
const { app, BrowserWindow, ipcMain, dialog, shell, net, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const ednidLink = require('./src/ednid-link'); // compte, thème, présence, « Reprendre » (launcher Ednid Factory)
const wiki = require('./src/wiki'); // fiches : Wikipédia, Wikidata et Fandom
const L = require('./src/list');
const cloud = require('./src/cloud');
const translate = require('./src/translate');

let win = null;
let ednid = null;
let DATA_DIR;

const store = {
  list: { entries: {} },
  settings: {
    titleLang: 'french', // french | original
    scoreSystem: '10', // 10 | 100 | 5
    cloudSync: true,
    customLists: [],
    frSynopsis: true, // résumés traduits en français
  },
  activity: [],
  translations: {}, // résumés anglais traduits (jeux sans page Wikipédia en français)
  rows: {}, // rangées de l'accueil gardées 12 h (Wikidata met parfois 15 s à répondre)
};
const FILES = { list: 'list.json', settings: 'settings.json', activity: 'activity.json', translations: 'translations.json', rows: 'rows.json' };
let cloudState = { status: 'off', message: '' }; // off | ok | missing-table | error | no-account

/* --------------------------------- Stockage --------------------------------- */
function loadAll() {
  for (const [key, file] of Object.entries(FILES)) {
    try {
      const v = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
      store[key] = Array.isArray(store[key]) ? (Array.isArray(v) ? v : []) : { ...store[key], ...v };
    } catch { /* premier lancement */ }
  }
  if (!store.list.entries || typeof store.list.entries !== 'object') store.list.entries = {};
}
const timers = {};
function writeNow(key) {
  clearTimeout(timers[key]);
  delete timers[key];
  const file = path.join(DATA_DIR, FILES[key]);
  fs.writeFileSync(file + '.tmp', JSON.stringify(store[key]));
  fs.renameSync(file + '.tmp', file);
}
function save(key) {
  clearTimeout(timers[key]);
  timers[key] = setTimeout(() => writeNow(key), 400);
}
function flushAll() { for (const key of Object.keys(timers)) writeNow(key); }

const entries = () => Object.values(store.list.entries);
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

function log(entry, text) {
  if (!text) return null;
  const item = { at: Date.now(), id: entry.id, text, score: entry.score || 0, status: entry.status, cover: (entry.media && entry.media.cover) || '' };
  // heures ajoutées à la suite sur le même jeu : une seule ligne
  const prev = store.activity[0];
  if (/^A joué à/.test(text) && prev && prev.id === entry.id && /^A joué à/.test(prev.text) && Date.now() - prev.at < 3 * 3600 * 1000) store.activity.shift();
  store.activity.unshift(item);
  store.activity.length = Math.min(store.activity.length, 500);
  save('activity');
  return item;
}

/* ------------------------------ Liste en ligne ------------------------------ */
let account = null;
async function getAccount() {
  account = await ednidLink.getAccount().catch(() => null);
  return account;
}
function setCloud(status, message = '') {
  cloudState = { status, message };
  send('cloud:state', cloudState);
}
let pushQueue = new Map();
let pushTimer = null;
function queuePush(e) {
  if (!store.settings.cloudSync) return;
  pushQueue.set(e.id, e);
  clearTimeout(pushTimer);
  pushTimer = setTimeout(flushPush, 2500);
}
async function flushPush() {
  if (!pushQueue.size || !store.settings.cloudSync) return;
  const batch = [...pushQueue.values()];
  pushQueue = new Map();
  let acc = account;
  if (!cloud.usable(acc)) acc = await getAccount();
  if (!cloud.usable(acc)) return setCloud('no-account');
  let r = await cloud.push(acc, batch);
  if (!r.ok && r.reason === 'expired') { acc = await getAccount(); r = cloud.usable(acc) ? await cloud.push(acc, batch) : r; }
  if (r.ok) setCloud('ok');
  else { setCloud(r.reason, r.error || ''); if (r.reason === 'network') for (const e of batch) pushQueue.set(e.id, e); }
}
async function cloudSyncNow() {
  if (!store.settings.cloudSync) return setCloud('off');
  const acc = await getAccount();
  if (!cloud.usable(acc)) return setCloud('no-account');
  const r = await cloud.pull(acc);
  if (!r.ok) return setCloud(r.reason, r.error || '');
  const { local, upload } = cloud.merge(entries(), r.rows);
  for (const e of local) store.list.entries[e.id] = e;
  if (local.length) { save('list'); send('list:replaced', entries()); }
  if (upload.length) { const p = await cloud.push(acc, upload); if (!p.ok) return setCloud(p.reason, p.error || ''); }
  setCloud('ok');
  await refreshMedia();
}

/* ------------------------- Fiches gardées avec la liste ------------------------- */
// Entrées venues d'un autre PC (titre et affiche seulement) : on complète genres, plateformes… (pour les stats)
async function refreshMedia(force = false) {
  const old = Date.now() - 30 * 86400 * 1000;
  const ids = entries().filter(e => force || !e.media || !e.media.genres || !e.media.platforms || (!e.media.year && (e.mediaAt || 0) < old)).map(e => e.id);
  if (!ids.length) return 0;
  let n = 0;
  try {
    for (const m of await withCommunity(await wiki.cards(ids))) {
      const e = store.list.entries[m.id];
      if (!e) continue;
      e.media = wiki.slim(m);
      e.mediaAt = Date.now();
      n++;
    }
  } catch { return 0; }
  if (n) { save('list'); send('list:replaced', entries()); }
  return n;
}

/* ------------------- Notes de la communauté (utilisateurs GameRate) ------------------- */
const commCache = new Map(); // id -> { at, s }
const friendMedia = new Map(); // id Wikidata -> fiche légère (profils des amis)
const COMM_TTL = 2 * 60 * 1000;
async function communityAccount() {
  return cloud.usable(account) ? account : await getAccount();
}
async function communityStats(ids) {
  const now = Date.now();
  const want = [...new Set(ids.map(Number).filter(Boolean))];
  const missing = want.filter(id => !commCache.has(id) || now - commCache.get(id).at > COMM_TTL);
  if (missing.length) {
    const acc = await communityAccount();
    const r = await cloud.community(acc, missing);
    if (r.ok) for (const id of missing) commCache.set(id, { at: now, s: r.stats.get(id) || null });
  }
  const out = new Map();
  for (const id of want) out.set(id, commCache.has(id) ? commCache.get(id).s : null);
  return out;
}
// Toutes les fiches d'une réponse prennent les chiffres GameRate
async function withCommunity(medias) {
  const list = medias.filter(Boolean);
  const stats = await communityStats(list.map(m => m.id)).catch(() => new Map());
  for (const m of list) cloud.applyCommunity(m, stats.get(m.id) || null);
  return medias;
}

// Note moyenne GameRate gardée avec chaque entrée (tri « Note moyenne »)
async function refreshScores() {
  const list = entries().filter(e => e.media);
  if (!list.length) return;
  const stats = await communityStats(list.map(e => e.id));
  let changed = false;
  for (const e of list) {
    if (!stats.has(e.id)) continue;
    const s = stats.get(e.id);
    const avg = s && s.scored ? Math.round(s.mean) : null;
    if (e.media.averageScore !== avg) { e.media.averageScore = avg; changed = true; }
  }
  if (changed) { save('list'); send('list:replaced', entries()); }
}
// « Les mieux notés » : classement des notes GameRate, fiches complétées par Wikidata
async function communityTop(n = 30) {
  const acc = await communityAccount();
  const r = await cloud.top(acc, n);
  if (!r.ok || !r.rows.length) return [];
  return withCommunity(await wiki.cards(r.rows.map(x => x.id)));
}

// Rangées de l'accueil : catalogue intégré (instantané) + jeux tout récents trouvés sur Wikidata
// en arrière-plan, gardés 12 h sur le PC
const ROW_TTL = 12 * 3600 * 1000;
async function homeRow(kind) {
  if (kind === 'top') return communityTop(18);
  const live = store.rows[kind];
  return withCommunity(await wiki.homeRow(kind, (live && live.ids) || []));
}
async function refreshLiveRows() {
  for (const kind of ['recent', 'upcoming']) {
    const old = store.rows[kind];
    if (old && Date.now() - old.at < ROW_TTL) continue;
    try { store.rows[kind] = { at: Date.now(), ids: await wiki.liveRow(kind) }; save('rows'); } catch { /* on réessaiera */ }
  }
}

/* ------------------------------ Catalogue des jeux ------------------------------ */
// ressources/jeux.json (livré avec l'appli), remplacé par une version plus récente du dépôt GitHub
// quand il y en a une (vérifié une fois par jour, gardé dans data/jeux.json)
const CATALOGUE_URL = 'https://raw.githubusercontent.com/Hiryonn/GameRate/main/ressources/jeux.json';
function loadCatalogue() {
  const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const bundled = read(path.join(__dirname, 'ressources', 'jeux.json'));
  const local = read(path.join(DATA_DIR, 'jeux.json'));
  const best = [bundled, local].filter(Boolean).sort((a, b) => String(b.generatedAt).localeCompare(String(a.generatedAt)))[0];
  wiki.setCatalogue(best);
}
async function updateCatalogue() {
  const mark = path.join(DATA_DIR, 'jeux-verifie.txt');
  try { if (Date.now() - fs.statSync(mark).mtimeMs < 86400 * 1000) return; } catch { /* jamais vérifié */ }
  try {
    const res = await net.fetch(CATALOGUE_URL);
    fs.writeFileSync(mark, new Date().toISOString());
    if (!res.ok) return;
    const j = await res.json();
    if (!j || !Array.isArray(j.games) || String(j.generatedAt) <= wiki.catalogueDate()) return;
    fs.writeFileSync(path.join(DATA_DIR, 'jeux.json'), JSON.stringify(j));
    wiki.setCatalogue(j);
  } catch { /* hors ligne */ }
}

/* ------------------------------------ IPC ------------------------------------ */
function registerIpc() {
  ipcMain.handle('state:get', () => ({
    version: app.getVersion(),
    entries: entries(),
    settings: store.settings,
    activity: store.activity.slice(0, 200),
    cloud: cloudState,
  }));

  const wrap = fn => async (...a) => {
    try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: e.message, network: !!e.network }; }
  };
  ipcMain.handle('games:row', wrap((_e, kind) => homeRow(kind)));
  ipcMain.handle('games:browse', wrap(async (_e, f, page) => {
    f = f || {};
    if (f.sort === 'score') {
      // tri par note : seulement les jeux notés sur GameRate, filtres appliqués ici
      if ((page || 1) > 1) return { items: [], hasNext: false };
      const q = String(f.q || '').toLowerCase();
      const items = (await communityTop(50)).filter(m =>
        (!f.genre || (m.genreIds || []).includes(+f.genre)) && (!f.year || m.year === +f.year) &&
        (!f.platform || (m.platforms || []).some(p => p.id === +f.platform)) &&
        (!q || [m.title.original, m.title.french].some(t => String(t || '').toLowerCase().includes(q))));
      return { items, hasNext: false };
    }
    const r = await wiki.browse(f, page || 1);
    await withCommunity(r.items);
    return r;
  }));
  ipcMain.handle('games:details', wrap(async (_e, id) => {
    const m = await wiki.details(id);
    await withCommunity([m, ...m.similar]);
    // la fiche de l'entrée suit la fiche à jour (date de sortie, plateformes…)
    const e = store.list.entries[m.id];
    if (e) { e.media = { ...wiki.slim(m), averageScore: m.averageScore || null }; e.mediaAt = Date.now(); save('list'); }
    // pas de page Wikipédia en français : résumé anglais traduit (une fois, gardé sur le PC)
    let summaryFr = null;
    if (m.summaryLang === 'en' && store.settings.frSynopsis !== false) {
      try {
        const r = await translate.toFrench(store.translations, 's' + m.id, m.summary);
        summaryFr = r.fr;
        if (!r.cached) save('translations');
      } catch { /* hors ligne : on garde l'anglais */ }
    }
    return { ...m, summaryFr };
  }));
  // Images du wiki Fandom du jeu (à part : le site peut être lent)
  ipcMain.handle('games:fandom', wrap((_e, f) => wiki.fandomImages(f)));

  ipcMain.handle('entry:save', (_e, id, patch, media) => {
    id = +id;
    if (!id) return null;
    const before = store.list.entries[id] || null;
    const slim = media ? wiki.slim(media) : null;
    if (!before && !slim) return null;
    const after = L.applyUpdate(before, { ...patch, id }, slim);
    store.list.entries[id] = after;
    save('list');
    const act = log(after, L.describe(before, after));
    queuePush(after);
    commCache.delete(id); // ma note compte dans la moyenne dès l'envoi
    if (L.DONE.includes(after.status) && !(before && L.DONE.includes(before.status))) {
      if (ednid) ednidLink.addStat('gamerate_completed', 1).catch(() => {});
    }
    return { entry: after, activity: act };
  });
  ipcMain.handle('entry:remove', async (_e, id) => {
    const before = store.list.entries[id];
    if (!before) return false;
    delete store.list.entries[id];
    pushQueue.delete(+id);
    commCache.delete(+id);
    save('list');
    log(before, L.describe(before, null));
    if (store.settings.cloudSync) {
      const acc = cloud.usable(account) ? account : await getAccount();
      if (cloud.usable(acc)) cloud.remove(acc, id).catch(() => {});
    }
    return true;
  });

  ipcMain.handle('settings:set', (_e, patch) => {
    const allowed = ['titleLang', 'scoreSystem', 'cloudSync', 'customLists', 'frSynopsis'];
    for (const k of allowed) if (patch && Object.prototype.hasOwnProperty.call(patch, k)) store.settings[k] = patch[k];
    if (Array.isArray(store.settings.customLists)) store.settings.customLists = [...new Set(store.settings.customLists.map(s => String(s).trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
    save('settings');
    if (patch && patch.cloudSync) cloudSyncNow();
    if (patch && patch.cloudSync === false) setCloud('off');
    return store.settings;
  });

  ipcMain.handle('cloud:sync', () => cloudSyncNow().then(() => cloudState));
  ipcMain.handle('friends:get', async (_e, gameId) => {
    if (!store.settings.cloudSync) return { ok: false, reason: 'off' };
    const acc = cloud.usable(account) ? account : await getAccount();
    return cloud.friends(acc, gameId);
  });
  ipcMain.handle('friends:list', async () => {
    const acc = cloud.usable(account) ? account : await getAccount();
    return cloud.friendsList(acc);
  });
  // Profil d'un ami : sa liste en ligne, complétée par les fiches Wikidata (genres, plateformes…) pour les stats
  ipcMain.handle('friends:profile', async (_e, userId) => {
    const acc = cloud.usable(account) ? account : await getAccount();
    const r = await cloud.friendEntries(acc, userId);
    if (!r.ok) return r;
    try {
      const need = r.rows.filter(e => !friendMedia.has(e.id)).map(e => e.id);
      if (need.length) for (const m of await withCommunity(await wiki.cards(need))) friendMedia.set(m.id, wiki.slim(m));
    } catch { /* hors ligne : titres et affiches de la table seulement */ }
    for (const e of r.rows) {
      const m = friendMedia.get(e.id);
      if (m) e.media = m;
    }
    return r;
  });
  ipcMain.handle('media:refresh', () => refreshMedia(true));

  ipcMain.handle('data:export', async () => {
    const r = await dialog.showSaveDialog(win, {
      title: 'Exporter ma liste',
      defaultPath: path.join(app.getPath('documents'), `GameRate-${L.today()}.json`),
      filters: [{ name: 'Liste GameRate', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, JSON.stringify({ app: 'GameRate', version: 1, exportedAt: new Date().toISOString(), entries: entries(), customLists: store.settings.customLists }, null, 1));
    return r.filePath;
  });
  ipcMain.handle('data:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Importer une liste GameRate', filters: [{ name: 'Liste GameRate', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (!j || j.app !== 'GameRate' || !Array.isArray(j.entries)) throw new Error("Ce fichier n'est pas une liste GameRate.");
    let n = 0;
    for (const e of j.entries) {
      if (!e || !+e.id || !L.STATUSES.includes(e.status)) continue;
      const cur = store.list.entries[e.id];
      if (cur && (cur.updatedAt || 0) >= (e.updatedAt || 0)) continue;
      store.list.entries[e.id] = { ...e, id: +e.id };
      queuePush(store.list.entries[e.id]);
      n++;
    }
    if (Array.isArray(j.customLists)) store.settings.customLists = [...new Set([...store.settings.customLists, ...j.customLists])];
    save('list'); save('settings');
    send('list:replaced', entries());
    refreshMedia();
    return n;
  });

  ipcMain.handle('open:external', (_e, url) => {
    if (/^https:\/\//i.test(String(url))) shell.openExternal(url);
  });
}

/* ------------------------------------ Fenêtre ------------------------------------ */
function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: process.env.EDNID_THEME === 'light' ? '#f3f3f7' : '#0f1117',
    title: 'GameRate',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); } });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', (_e, argv) => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  if (ednid) ednid.handleArgv(argv);
});

app.whenReady().then(async () => {
  if (!gotLock) return;
  if (process.platform === 'win32') app.setAppUserModelId('com.ednidfactory.gamerate');
  const f = (...a) => net.fetch(...a);
  wiki.setFetch(f);
  cloud.setFetch(f);
  translate.setFetch(f);
  DATA_DIR = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  loadAll();
  loadCatalogue();
  registerIpc();
  ednid = ednidLink.bindElectron({ ipcMain, getWindow: () => win, nativeImage });
  createWindow();
  win.webContents.once('did-finish-load', async () => {
    // en arrière-plan : liste en ligne, fiches incomplètes, notes
    await cloudSyncNow().catch(() => {});
    await refreshMedia().catch(() => {});
    await refreshScores().catch(() => {});
    await updateCatalogue();
    await refreshLiveRows();
  });
  // compte connecté ou déconnecté dans le launcher : on resynchronise
  ipcMain.on('account:changed', () => cloudSyncNow().catch(() => {}));
});

app.on('before-quit', () => { flushAll(); });
app.on('window-all-closed', () => { flushAll(); app.quit(); });
