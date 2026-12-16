// Captures de chaque écran avec les vrais sites, sans afficher de fenêtre, sans compte et sans
// toucher à la vraie liste :  electron test/captures.js <dossier de sortie>
'use strict';
const Module = require('module');
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const { app } = electron;
class HiddenWindow extends electron.BrowserWindow {
  constructor(o = {}) { super({ ...o, show: false, webPreferences: { ...(o.webPreferences || {}), offscreen: true, backgroundThrottling: false } }); }
}
// tests : User-Agent générique, et pas de demande au dépôt GitHub
const testNet = new Proxy(electron.net, { get: (t, k) => (k !== 'fetch' ? t[k] : (u, o = {}) => {
  if (/raw\.githubusercontent/.test(String(u))) return Promise.resolve(new Response('', { status: 404 }));
  const h = { ...(o.headers || {}) };
  for (const n of ['User-Agent', 'Api-User-Agent']) if (h[n]) h[n] = 'GameRate/1.0';
  return t.fetch(u, { ...o, headers: h });
}) });
const patched = new Proxy(electron, { get: (t, k) => (k === 'BrowserWindow' ? HiddenWindow : k === 'net' ? testNet : t[k]) });
const load = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return patched;
  if (/ednid-crash$/.test(req)) return { install() {} };
  const m = load.call(this, req, ...rest);
  return /ednid-link$/.test(req) ? { ...m, getAccount: async () => null, addStat: async () => {} } : m;
};
const OUT = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(OUT, { recursive: true });
app.setPath('userData', path.join(OUT, 'userdata'));
process.env.EDNID_DATA_DIR = path.join(OUT, 'launcher');
let win = null;
const images = {};
app.on('browser-window-created', (_e, w) => {
  win = w;
  w.webContents.on('console-message', (_ev, l, m) => { if (l >= 2) console.log('[page]', m); });
  w.webContents.session.webRequest.onCompleted(d => {
    if (d.resourceType !== 'image' || !/^https/.test(d.url)) return;
    const k = new URL(d.url).host + ' ' + d.statusCode;
    images[k] = (images[k] || 0) + 1;
  });
});
require('../main.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const js = c => win.webContents.executeJavaScript(c, true);
async function until(c, s = 60) {
  const t = Date.now();
  while (Date.now() - t < s * 1000) { if (await js(c).catch(() => false)) return Date.now() - t; await sleep(50); }
  throw new Error('délai dépassé : ' + c);
}
async function shot(n) { await sleep(2500); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); console.log('capture', n, JSON.stringify(images)); }
app.whenReady().then(async () => {
  try {
    while (!win) await sleep(50);
    win.setSize(1360, 860);
    console.log('accueil :', await until(`document.querySelectorAll('#view .card').length > 20`), 'ms');
    await shot('1-accueil');
    await js(`S.browse.q = 'zelda'; go('search')`);
    console.log('recherche :', await until(`document.querySelectorAll('#results .card').length > 5`), 'ms');
    await shot('2-recherche');
    for (const [id, n] of [[17185964, 'zelda'], [64826862, 'elden-ring'], [12395, 'zelda-1']]) {
      await js(`go('game', { id: ${id} })`);
      console.log('titre', n, ':', await until(`!!document.querySelector('.anime-title')`), 'ms');
      console.log('fiche', n, ':', await until(`!!document.querySelector('#tabBody')`), 'ms');
      console.log('images', n, ':', await until(`currentMedia.id === ${id} && currentMedia.fandomImages !== null`), 'ms', await js(`currentMedia.fandomImages.length + ' ' + JSON.stringify(currentMedia.fandom)`));
      await shot('3-fiche-' + n);
      await js(`document.querySelector('.tab[data-tab="media"]').click()`);
      await shot('4-images-' + n);
    }
    await js(`(async () => { const l = (await api.browse({ sort: 'popular' }, 1)).data.items; remember(l); let i = 0; for (const m of l.slice(0, 22)) { const s = ['PLAYING', 'COMPLETED', 'COMPLETED', 'MASTERED', 'COMPLETED', 'PLANNING', 'COMPLETED'][i % 7]; await saveEntry(m.id, { status: s, score: s === 'PLANNING' ? 0 : 55 + (i * 35) % 50, hours: s === 'PLANNING' ? 0 : 8 + (i * 17) % 70, platform: (['PC', 'Switch', 'PS5', 'PS4', 'NES'].find(p => platAbbrs(m).includes(p)) || platAbbrs(m)[0] || ''), favourite: i % 4 === 1 }, true); i++; } })()`);
    for (const v of ['list', 'profile', 'settings', 'home']) { await js(`go('${v}')`); await shot('5-' + v); }
  } catch (e) { console.log('ERREUR', e.stack); }
  app.exit(0);
});
