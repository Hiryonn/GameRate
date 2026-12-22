'use strict';
/* global EdnidUI, EdnidWhatsNew */
const GL = window.GameRateList; // src/list.js
// window.api : exposé par preload.js (déjà une variable globale, ne pas la redéclarer)

/* ====================================== État ====================================== */
const S = {
  version: '',
  entries: new Map(), // id -> entrée
  settings: {},
  activity: [],
  cloud: { status: 'off' },
  account: null,
  view: 'home',
  params: {},
  history: [],
  homeData: null,
  listFilter: { tab: 'ALL', q: '', sort: 'updated', mode: 'table' },
  browse: { q: '', genre: '', platform: '', year: '', mode: '', sort: '' },
};

/* ===================================== Outils ===================================== */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cssUrl = u => (u ? `background-image:url('${String(u).replace(/['"()\\\s]/g, encodeURIComponent)}')` : '');
const view = () => $('#view');

// Filtres de Parcourir : numéros Wikidata (genre P136, plateforme P400, mode P404)
const GENRES = [[343568, 'Action-aventure'], [270948, 'Action'], [23916, 'Aventure'], [744038, 'Jeu de rôle (RPG)'], [1422746, 'Action-RPG'], [1529437, 'Tactical RPG'],
  [828322, 'Plates-formes'], [19643088, 'Metroidvania'], [185029, 'Tir à la première personne'], [380266, 'Tir à la troisième personne'], [1044478, "Shoot 'em up"],
  [846224, 'Combat'], [401831, "Beat'em all"], [333967, 'Survival horror'], [860750, 'Course'], [868217, 'Sport'], [1478420, 'Football'], [472055, 'Stratégie'],
  [208189, 'Stratégie en temps réel'], [2176159, 'Stratégie au tour par tour'], [1610017, 'Simulation'], [1199309, 'Simulation de vie'], [1198141, 'Gestion'],
  [54767, 'Réflexion'], [689445, 'Visual novel'], [11590806, "Point'n click"], [1143132, 'Roguelike'], [2632782, 'Rythme'], [7888616, 'Party game'], [862490, 'MMO']];
const PLATFORMS = [[1406, 'PC (Windows)'], [63184502, 'PlayStation 5'], [5014725, 'PlayStation 4'], [10683, 'PlayStation 3'], [10680, 'PlayStation 2'], [10677, 'PlayStation'],
  [170325, 'PSP'], [188808, 'PS Vita'], [98973368, 'Xbox Series X|S'], [13361286, 'Xbox One'], [48263, 'Xbox 360'], [132020, 'Xbox'], [122761124, 'Nintendo Switch 2'],
  [19610114, 'Nintendo Switch'], [56942, 'Wii U'], [8079, 'Wii'], [182172, 'GameCube'], [184839, 'Nintendo 64'], [183259, 'Super Nintendo'], [172742, 'NES'],
  [203597, 'Nintendo 3DS'], [170323, 'Nintendo DS'], [188642, 'Game Boy Advance'], [203992, 'Game Boy Color'], [186437, 'Game Boy'], [10676, 'Mega Drive'],
  [184198, 'Dreamcast'], [200912, 'Saturn'], [209868, 'Master System'], [48493, 'iOS'], [94, 'Android'], [14116, 'macOS'], [388, 'Linux'], [192851, 'Arcade']];
const MODES = [[208850, 'Solo'], [6895044, 'Multijoueur'], [1758804, 'Coopération'], [61005756, 'Écran partagé']];
const GENRE_COLORS = ['#33b6ff', '#58c95a', '#8b5cf6', '#f06a9b', '#e9586a', '#f5a04a', '#36c5d0', '#c9a227', '#7b8cff', '#ff7a59'];
const STATUS_COLOR = { PLAYING: '#4ea4ff', COMPLETED: '#3ccf91', MASTERED: '#e6b422', PAUSED: '#f5b041', DROPPED: '#f2545b', PLANNING: '#a2a2b8' };
const genreFr = g => g; // Wikidata donne déjà les genres en français
const fmtNum = n => Number(n || 0).toLocaleString('fr-FR');
const fmtTs = (ts, opts = { day: 'numeric', month: 'long', year: 'numeric' }) => (ts ? new Date(ts * 1000).toLocaleDateString('fr-FR', opts) : '');
const ago = t => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  if (s < 7 * 86400) return `il y a ${Math.round(s / 86400)} j`;
  return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};
const hours = h => GL.formatHours(h);

// Fiche complète ({ title: { original, french } }) ou fiche gardée avec la liste ({ title, french })
function titleOf(m) {
  if (!m) return '';
  const obj = m.title && typeof m.title === 'object';
  const original = obj ? m.title.original : m.title;
  const french = obj ? m.title.french : m.french;
  if (S.settings.titleLang === 'original') return original || french || '';
  return french || original || '';
}
const platAbbrs = m => (m && m.platforms ? m.platforms.map(p => (typeof p === 'string' ? p : p.abbr)).filter(Boolean) : []);
const score = s => GL.formatScore(s, S.settings.scoreSystem);
const scoreUnit = () => (S.settings.scoreSystem === '100' ? '/100' : S.settings.scoreSystem === '5' ? '' : '/10');

const ICON = {
  plus: '<svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  heart: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.7 1.2-1.6 2.8-2.7 4.8-2.7 3.6 0 5.7 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>',
  star: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  edit: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M4 17.2V20h2.8l8.3-8.3-2.8-2.8zM19.7 7.1a1 1 0 0 0 0-1.4l-1.4-1.4a1 1 0 0 0-1.4 0l-1.6 1.6 2.8 2.8z"/></svg>',
  play: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M8 5.5v13l10.5-6.5z"/></svg>',
  grid: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z"/></svg>',
  rows: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M4 5h16v3H4zm0 5.5h16v3H4zM4 16h16v3H4z"/></svg>',
};

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}
const loading = () => '<div class="loading"><div class="spin"></div></div>';
const errorBox = (e, retry) => `<div class="error-box"><b>Impossible de charger les fiches (Wikipédia).</b><br><span class="muted">${esc(e)}</span>${retry ? `<div style="margin-top:10px"><button class="btn small" data-retry>Réessayer</button></div>` : ''}</div>`;

/* ===================================== Navigation ===================================== */
function go(v, params = {}, push = true) {
  if (push && (S.view !== v || JSON.stringify(S.params) !== JSON.stringify(params))) S.history.push({ v: S.view, p: S.params });
  if (S.history.length > 50) S.history.shift();
  S.view = v;
  S.params = params;
  document.querySelectorAll('.nav-link').forEach(b => b.classList.toggle('active', b.dataset.go === v));
  view().scrollTop = 0;
  closeMenu();
  render();
}
function back() {
  const h = S.history.pop();
  if (h) go(h.v, h.p, false);
}
function render() {
  const v = S.view;
  if (v === 'home') return renderHome();
  if (v === 'search') return renderBrowse();
  if (v === 'game') return renderGame(S.params.id);
  if (v === 'list') return renderList();
  if (v === 'profile') return renderProfile();
  if (v === 'friends') return renderFriends();
  if (v === 'friend') return renderFriend(S.params.id);
  if (v === 'settings') return renderSettings();
}
function rerenderIfLocal() {
  if (['list', 'profile', 'home'].includes(S.view)) render();
}

/* ===================================== Cartes ===================================== */
function card(m) {
  const e = S.entries.get(m.id);
  const sc = m.averageScore ? `<span class="card-badge">${ICON.star.replace('class="i"', 'class="i" style="width:12px;height:12px;color:var(--accent)"')}${m.averageScore}%</span>` : '';
  const meta = [platAbbrs(m).slice(0, 3).join(', '), m.year || ''].filter(Boolean).join(' · ');
  return `<div class="card" data-game="${m.id}">
    <div class="card-img" style="${cssUrl(m.cover)}">${m.cover ? '' : `<div class="no-cover">${esc(titleOf(m))}</div>`}${sc}
      ${e ? `<span class="card-status st-${e.status}" title="${esc(GL.STATUS_LABEL[e.status])}"></span>` : ''}
      <button class="card-add" data-quick="${m.id}" title="${e ? 'Changer le statut' : 'Ajouter à ma liste'}">${e ? ICON.edit : ICON.plus}</button>
    </div>
    <div class="card-title">${esc(titleOf(m))}</div>
    <div class="card-meta">${esc(meta)}</div>
  </div>`;
}
// fiches vues récemment : pour ajouter sans recharger
const mediaCache = new Map();
const remember = list => { for (const m of list || []) if (m && m.id) mediaCache.set(m.id, m); return list; };

/* ===================================== Menus ===================================== */
function openMenu(x, y, html, onPick) {
  const m = $('#menu');
  m.innerHTML = html;
  m.classList.remove('hidden');
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  m.onclick = ev => {
    const b = ev.target.closest('[data-pick]');
    if (!b) return;
    closeMenu();
    onPick(b.dataset.pick);
  };
}
function closeMenu() { $('#menu').classList.add('hidden'); }

function statusMenu(id, x, y) {
  const e = S.entries.get(id);
  const html = GL.STATUSES.map(s => `<button data-pick="${s}"><span class="dot st-${s}"></span>${esc(GL.STATUS_LABEL[s])}${e && e.status === s ? ' ✓' : ''}</button>`).join('')
    + `<hr><button data-pick="edit">${ICON.edit} Tout modifier…</button>${e ? `<button data-pick="remove" style="color:var(--bad)">Retirer de ma liste</button>` : ''}`;
  openMenu(x, y, html, async pick => {
    if (pick === 'edit') return openEditor(id);
    if (pick === 'remove') return removeEntry(id);
    await saveEntry(id, { status: pick });
  });
}

/* ================================== Modifications ================================== */
async function saveEntry(id, patch, quiet) {
  const media = mediaCache.get(id) || null;
  if (!S.entries.has(id) && !media) { toast('Fiche introuvable, ouvre-la puis réessaie.'); return null; }
  const r = await api.saveEntry(id, patch, S.entries.has(id) ? null : media);
  if (!r) return null;
  const before = S.entries.get(id);
  S.entries.set(id, r.entry);
  if (r.activity) { if (S.activity[0] && S.activity[0].id === id && /^A joué à/.test(S.activity[0].text) && /^A joué à/.test(r.activity.text)) S.activity.shift(); S.activity.unshift(r.activity); }
  if (!quiet) {
    if (!before) toast(`Ajouté à ta liste : ${GL.STATUS_LABEL[r.entry.status]}`);
    else if (before.status !== r.entry.status) toast(GL.STATUS_LABEL[r.entry.status]);
    if (GL.DONE.includes(r.entry.status) && before && !GL.DONE.includes(before.status) && !r.entry.score) toast(`Bravo ! Pense à le noter ★`);
  }
  refreshAfterChange(id);
  return r.entry;
}
async function removeEntry(id) {
  const e = S.entries.get(id);
  if (!e) return;
  if (!confirm(`Retirer « ${titleOf(e.media)} » de ta liste ? Sa note et tes heures seront effacées.`)) return;
  await api.removeEntry(id);
  S.entries.delete(id);
  toast('Retiré de ta liste');
  refreshAfterChange(id);
}
function refreshAfterChange(id) {
  if (S.view === 'game' && S.params.id === id) renderMine();
  else if (S.view === 'search') document.querySelectorAll(`.card[data-game="${id}"]`).forEach(el => { const m = mediaCache.get(id); if (m) el.outerHTML = card(m); });
  else rerenderIfLocal();
}
const addHours = (id, n) => {
  const e = S.entries.get(id);
  if (!e) return;
  return saveEntry(id, { hours: Math.max(0, (e.hours || 0) + n) }, true);
};

/* ----------------------------------- Éditeur ----------------------------------- */
function scoreInput(value, name = 'score') {
  const sys = S.settings.scoreSystem;
  if (sys === '100') return `<input class="input" type="number" min="0" max="100" step="1" name="${name}" value="${value || ''}" placeholder="—">`;
  const steps = GL.scoreSteps(sys);
  return `<select class="select" name="${name}"><option value="0">Pas de note</option>${steps.slice().reverse().map(s => `<option value="${s}" ${s === value ? 'selected' : ''}>${esc(GL.formatScore(s, sys))}${sys === '10' ? ' / 10' : ''}</option>`).join('')}</select>`;
}
function platformSelect(m, value) {
  const opts = [...new Set([...platAbbrs(m), value].filter(Boolean))];
  return `<select class="select" name="platform"><option value="">—</option>${opts.map(p => `<option ${p === value ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`;
}
function openEditor(id) {
  const e = S.entries.get(id);
  const full = mediaCache.get(id);
  const m = e ? { ...e.media, platforms: full ? full.platforms : (e.media || {}).platforms } : full;
  if (!m) return;
  const lists = S.settings.customLists || [];
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back"><form class="modal" autocomplete="off">
    <div class="modal-head" style="${cssUrl(m.banner)}"><div class="poster" style="${cssUrl(m.cover)}"></div><div><h2>${esc(titleOf(m))}</h2><div class="muted">${esc([m.year, platAbbrs(m).slice(0, 5).join(', ')].filter(Boolean).join(' · '))}</div></div></div>
    <div class="modal-body">
      <div class="field"><label>Statut</label><select class="select" name="status">${GL.STATUSES.map(s => `<option value="${s}" ${(e ? e.status : 'PLANNING') === s ? 'selected' : ''}>${esc(GL.STATUS_LABEL[s])}</option>`).join('')}</select></div>
      <div class="field"><label>Note</label>${scoreInput(e ? e.score : 0)}</div>
      <div class="field"><label>Heures jouées</label><input class="input" type="number" min="0" step="0.5" name="hours" value="${e ? e.hours || 0 : 0}"></div>
      <div class="field"><label>Plateforme</label>${platformSelect(m, e ? e.platform : '')}</div>
      <div class="field"><label>Commencé le</label><input class="input" type="date" name="startedAt" value="${esc((e && e.startedAt) || '')}"></div>
      <div class="field"><label>Terminé le</label><input class="input" type="date" name="completedAt" value="${esc((e && e.completedAt) || '')}"></div>
      <div class="field"><label>Rejoué (fois)</label><input class="input" type="number" min="0" name="replays" value="${e ? e.replays || 0 : 0}"></div>
      <div class="field wide"><span class="lbl">Listes</span><div>
        <label class="check"><input type="checkbox" name="favourite" ${e && e.favourite ? 'checked' : ''}> ❤ Favori</label>
        ${lists.map(l => `<label class="check"><input type="checkbox" name="list" value="${esc(l)}" ${e && (e.lists || []).includes(l) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}
        <a data-newlist class="small">+ Nouvelle liste</a>
      </div></div>
      <div class="field wide"><label>Notes perso (restent sur ton PC)</label><textarea class="input" name="notes" maxlength="2000" placeholder="Ce que tu en as pensé…">${esc((e && e.notes) || '')}</textarea></div>
    </div>
    <div class="modal-foot">${e ? '<button type="button" class="btn ghost danger" data-del>Retirer</button>' : ''}<span class="grow"></span><button type="button" class="btn ghost" data-close>Annuler</button><button class="btn primary">Enregistrer</button></div>
  </form></div>`;
  const form = $('form', root);
  const close = () => { root.innerHTML = ''; };
  $('.modal-back', root).addEventListener('mousedown', ev => { if (ev.target.classList.contains('modal-back')) close(); });
  $('[data-close]', root).onclick = close;
  if (e) $('[data-del]', root).onclick = async () => { close(); await removeEntry(id); };
  $('[data-newlist]', root).onclick = async () => {
    const name = prompt('Nom de la nouvelle liste (ex. « Mes jeux de 2026 ») :');
    if (!name || !name.trim()) return;
    S.settings = await api.setSettings({ customLists: [...lists, name.trim()] });
    const keep = new FormData(form);
    openEditor(id);
    const f2 = $('#modalRoot form');
    for (const [k, v] of keep.entries()) if (k !== 'list' && k !== 'favourite' && f2.elements[k]) f2.elements[k].value = v;
    const box = [...f2.querySelectorAll('input[name="list"]')].find(x => x.value === name.trim());
    if (box) box.checked = true;
  };
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const patch = {
      status: f.get('status'),
      score: +f.get('score') || 0,
      hours: +String(f.get('hours') || '0').replace(',', '.') || 0,
      platform: f.get('platform') || '',
      startedAt: f.get('startedAt') || null,
      completedAt: f.get('completedAt') || null,
      replays: +f.get('replays') || 0,
      favourite: !!f.get('favourite'),
      lists: f.getAll('list'),
      notes: f.get('notes') || '',
    };
    close();
    await saveEntry(id, patch);
  };
}

/* ===================================== Découvrir ===================================== */
const HOME_ROWS = [
  ['recent', 'Sorties récentes', { sort: 'recent' }],
  ['upcoming', 'Les plus attendus', { sort: 'upcoming' }],
  ['classics', 'Incontournables', { sort: 'popular' }],
  ['top', 'Les mieux notés sur GameRate', { sort: 'score' }],
];
function renderHome() {
  const cur = [...S.entries.values()].filter(e => e.status === 'PLAYING').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 6);
  const contHtml = cur.length ? `<div class="section-title">Je joue à<a class="more" data-go="list" data-tab="PLAYING">Tout voir</a></div><div class="continue">${cur.map(contCard).join('')}</div>` : '';
  S.homeData = S.homeData && Date.now() - S.homeData.at < 10 * 60 * 1000 ? S.homeData : { at: Date.now(), rows: {} };
  view().innerHTML = `<div class="page">${contHtml}${HOME_ROWS.map(([k]) => `<div id="row-${k}"></div>`).join('')}
    <p class="dim small" style="margin-top:30px">Notes moyennes : uniquement les votes des utilisateurs de GameRate. Fiches : Wikipédia et Wikidata ; images : Wikipédia et Fandom.</p></div>`;
  // chaque rangée arrive quand elle est prête (Wikidata met parfois plusieurs secondes)
  for (const [kind, title, filters] of HOME_ROWS) loadRow(kind, title, filters);
}
async function loadRow(kind, title, filters) {
  const box = () => $('#row-' + kind);
  const head = `<div class="section-title">${esc(title)}<a class="more" data-browse='${esc(JSON.stringify(filters))}'>Voir plus</a></div>`;
  let items = S.homeData.rows[kind];
  if (!items) {
    if (box() && kind !== 'top') box().innerHTML = head + loading();
    const r = await api.row(kind);
    if (S.view !== 'home' || !box()) return;
    if (!r.ok) { box().innerHTML = kind === 'top' ? '' : head + errorBox(r.error, true); const rt = $('[data-retry]', box()); if (rt) rt.onclick = () => loadRow(kind, title, filters); return; }
    items = S.homeData.rows[kind] = r.data;
  }
  remember(items);
  if (box()) box().innerHTML = items.length ? head + `<div class="row-scroll">${items.map(card).join('')}</div>` : '';
}
function contCard(e) {
  const m = e.media || {};
  return `<div class="cont"><div class="cont-img" data-game="${e.id}" style="${cssUrl(m.cover)}"></div>
    <div class="cont-body"><div class="cont-title" data-game="${e.id}">${esc(titleOf(m))}</div>
      <div class="muted small">${esc([e.hours ? hours(e.hours) : 'Pas encore d\'heures', e.platform, e.score ? `${score(e.score)}${scoreUnit()}` : ''].filter(Boolean).join(' · '))}</div></div>
    <button class="plus" data-hours="${e.id}" title="J'ai joué une heure de plus">+1 h</button></div>`;
}

/* ===================================== Parcourir ===================================== */
const YEARS = (() => { const y = new Date().getFullYear() + 2; return Array.from({ length: y - 1971 }, (_, i) => y - i); })();
function renderBrowse() {
  const f = S.browse;
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
  view().innerHTML = `<div class="page">
    <h1 class="page-title">Parcourir</h1><p class="page-sub">Cherche un jeu, ou fouille par genre, plateforme et année.</p>
    <form class="filters" id="filters">
      <div class="field" style="flex:1;min-width:220px"><label>Recherche</label><input class="input" name="q" value="${esc(f.q)}" placeholder="Titre du jeu"></div>
      <div class="field"><label>Genre</label><select class="select" name="genre">${opt('', 'Tous', f.genre)}${GENRES.map(([id, l]) => opt(id, l, f.genre)).join('')}</select></div>
      <div class="field"><label>Plateforme</label><select class="select" name="platform">${opt('', 'Toutes', f.platform)}${PLATFORMS.map(([id, l]) => opt(id, l, f.platform)).join('')}</select></div>
      <div class="field"><label>Année</label><select class="select" name="year">${opt('', 'Toutes', f.year)}${YEARS.map(y => opt(y, y, f.year)).join('')}</select></div>
      <div class="field"><label>Mode</label><select class="select" name="mode">${opt('', 'Tous', f.mode)}${MODES.map(([id, l]) => opt(id, l, f.mode)).join('')}</select></div>
      <div class="field"><label>Trier par</label><select class="select" name="sort">${opt('', 'Pertinence', f.sort)}${opt('popular', 'Popularité', f.sort)}${opt('score', 'Note GameRate', f.sort)}${opt('recent', 'Plus récents', f.sort)}${opt('upcoming', 'À venir', f.sort)}</select></div>
    </form>
    <div id="results">${loading()}</div>
  </div>`;
  const form = $('#filters');
  let t = null;
  const apply = () => { const d = new FormData(form); for (const k of Object.keys(S.browse)) S.browse[k] = d.get(k) || ''; $('#searchInput').value = S.browse.q; loadResults(1); };
  form.addEventListener('change', apply);
  form.addEventListener('input', ev => { if (ev.target.name === 'q') { clearTimeout(t); t = setTimeout(apply, 450); } });
  form.addEventListener('submit', ev => { ev.preventDefault(); apply(); });
  loadResults(1);
}
let browseToken = 0;
async function loadResults(page) {
  const tok = ++browseToken;
  const box = $('#results');
  if (!box) return;
  if (page === 1) box.innerHTML = loading();
  const r = await api.browse({ ...S.browse }, page);
  if (tok !== browseToken || !$('#results')) return;
  if (!r.ok) { box.innerHTML = errorBox(r.error, true); const rt = $('[data-retry]', box); if (rt) rt.onclick = () => loadResults(page); return; }
  remember(r.data.items);
  if (page === 1 && !r.data.items.length) { box.innerHTML = `<div class="empty"><h2>Aucun résultat</h2>${S.browse.sort === 'score' ? 'Aucun jeu noté sur GameRate ne correspond pour l\'instant.' : 'Essaie un autre titre ou enlève un filtre.'}</div>`; return; }
  let grid = $('.grid', box);
  if (page === 1) { box.innerHTML = '<div class="grid"></div><div id="moreBox" style="text-align:center;margin-top:26px"></div>'; grid = $('.grid', box); }
  grid.insertAdjacentHTML('beforeend', r.data.items.map(card).join(''));
  $('#moreBox').innerHTML = r.data.hasNext ? '<button class="btn" id="moreBtn">Plus de résultats</button>' : '';
  if (r.data.hasNext) $('#moreBtn').onclick = ev => { ev.target.disabled = true; loadResults(page + 1); };
}

/* ===================================== Fiche ===================================== */
let currentMedia = null;
async function renderGame(id) {
  view().innerHTML = loading();
  const r = await api.details(id);
  if (S.view !== 'game' || S.params.id !== id) return;
  if (!r.ok) { view().innerHTML = `<div class="page">${errorBox(r.error, true)}</div>`; const rt = $('[data-retry]'); if (rt) rt.onclick = () => renderGame(id); return; }
  const m = r.data;
  currentMedia = m;
  mediaCache.set(m.id, m);
  remember(m.similar);
  m.fandomImages = null; // chargées à part (loadFandom)
  if (window.ednid) window.ednid.presence({ details: 'Regarde une fiche', state: titleOf(m) }).catch(() => {});
  const alt = [m.title.original].filter(x => x && x !== titleOf(m));
  const summary = m.summaryFr || m.summary || '';
  const tab = S.params.tab || 'overview';
  view().innerHTML = `
    ${m.banner ? `<div class="banner" style="${cssUrl(m.banner)}"></div>` : ''}
    <div class="head ${m.banner ? '' : 'no-banner'}">
      <div><div class="poster" style="${cssUrl(m.cover)}"></div><div class="head-actions" id="headActions"></div></div>
      <div class="head-info">
        <h1 class="anime-title">${esc(titleOf(m))}</h1>
        ${alt.length ? `<div class="alt-title">${alt.map(esc).join(' · ')}</div>` : ''}
        <div class="chips">
          ${m.averageScore ? `<span class="chip" style="color:var(--accent)">${ICON.star.replace('class="i"', 'class="i" style="width:13px;height:13px;display:inline;vertical-align:-2px"')} ${m.averageScore}%</span>` : ''}
          ${m.year ? `<span class="chip click" data-browse='${esc(JSON.stringify({ year: m.year, sort: 'popular' }))}'>${m.year}</span>` : ''}
          ${m.genres.map((g, i) => `<span class="chip click" data-browse='${esc(JSON.stringify({ genre: m.genreIds[i] || '', sort: 'popular' }))}'>${esc(genreFr(g))}</span>`).join('')}
        </div>
        <div class="plats">${m.platforms.map(p => `<span class="plat ${PLATFORMS.some(x => x[0] === p.id) ? 'click' : ''}" title="${esc(p.name)}" ${PLATFORMS.some(x => x[0] === p.id) ? `data-browse='${esc(JSON.stringify({ platform: p.id, sort: 'popular' }))}'` : ''}>${esc(p.abbr)}</span>`).join('')}</div>
        <div class="synopsis clamp" id="synopsis">${esc(summary || 'Pas de résumé pour ce jeu.')}</div>
        <div class="small" style="display:flex;gap:14px;margin-top:4px">${summary.length > 420 ? '<a id="moreSyn">Lire la suite</a>' : ''}${m.summaryFr ? '<a class="dim" id="synLang" title="Résumé traduit automatiquement de la page anglaise">Voir l\'original (anglais)</a>' : ''}${summary && m.websites[0] && /wikipedia/.test(m.websites[0]) ? `<a class="dim" data-url="${esc(m.websites[0])}">Source : Wikipédia</a>` : ''}</div>
        <div id="mine"></div>
      </div>
    </div>
    <div style="padding:0 var(--pad);max-width:1500px;margin:0 auto"><div class="tabs">
      ${[['overview', 'Aperçu'], ['media', 'Images'], ['stats', 'Stats']].map(([k, l]) => `<button class="tab ${tab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}
    </div></div>
    <div class="detail-body">
      <aside class="infos">${infoList(m)}</aside>
      <div id="tabBody">${tabBody(m, tab)}</div>
    </div>`;
  renderMine();
  const more = $('#moreSyn');
  if (more) more.onclick = () => { $('#synopsis').classList.toggle('clamp'); more.textContent = $('#synopsis').classList.contains('clamp') ? 'Lire la suite' : 'Réduire'; };
  const lang = $('#synLang');
  if (lang) lang.onclick = () => {
    const en = lang.dataset.en !== '1';
    $('#synopsis').textContent = en ? m.summary : m.summaryFr;
    lang.dataset.en = en ? '1' : '';
    lang.textContent = en ? 'Voir en français' : 'Voir l\'original (anglais)';
  };
  view().querySelectorAll('.tab').forEach(b => b.onclick = () => {
    S.params = { ...S.params, tab: b.dataset.tab };
    view().querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
    $('#tabBody').innerHTML = tabBody(m, b.dataset.tab);
    if (b.dataset.tab === 'overview') loadFriends(m.id);
  });
  if (tab === 'overview') loadFriends(m.id);
  loadFandom(m);
}
// Images du wiki Fandom du jeu
async function loadFandom(m) {
  if (!m.fandom) { m.fandomImages = []; return; }
  const r = await api.fandom(m.fandom);
  m.fandomImages = r && r.ok ? r.data : [];
  if (S.view !== 'game' || S.params.id !== m.id || !$('#tabBody')) return;
  const tab = S.params.tab || 'overview';
  if (tab === 'media') $('#tabBody').innerHTML = tabBody(m, 'media');
  if (tab === 'overview' && m.fandomImages.length && $('#fandomBox')) $('#fandomBox').innerHTML = shotsPreview(m);
}
const shotsPreview = m => `<div class="section-title">Images<a class="more" data-tabgo="media">Tout voir</a></div><div class="shots">${m.fandomImages.slice(0, 6).map(s => `<div class="shot" data-full="${esc(s.full)}" style="${cssUrl(s.thumb)}"></div>`).join('')}</div>`;

function renderMine() {
  const m = currentMedia;
  if (!m || !$('#mine')) return;
  const e = S.entries.get(m.id);
  $('#headActions').innerHTML = `<button class="btn primary" data-quick="${m.id}">${e ? `<span class="dot st-${e.status}" style="width:9px;height:9px;border-radius:50%;background:#fff"></span>${esc(GL.STATUS_LABEL[e.status])}` : `${ICON.plus} Ajouter`}</button>
    <button class="btn square heart ${e && e.favourite ? 'on' : ''}" data-fav="${m.id}" title="${e && e.favourite ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${ICON.heart}</button>`;
  if (!e) {
    $('#mine').innerHTML = `<div class="mine"><span class="muted">Pas encore dans ta liste.</span>
      <button class="btn small" data-set-status="PLANNING">À jouer</button><button class="btn small" data-set-status="PLAYING">J'y joue</button><button class="btn small" data-set-status="COMPLETED">Déjà fini</button></div>`;
    return;
  }
  const sys = S.settings.scoreSystem;
  const stars = sys === '5'
    ? `<div class="score-pick">${[1, 2, 3, 4, 5].map(i => `<span class="star ${e.score >= i * 20 ? 'on' : ''}" data-score="${i * 20}">${ICON.star}</span>`).join('')}</div>`
    : `<div class="score-pick">${scoreInput(e.score, 'quickScore')}</div>`;
  $('#mine').innerHTML = `<div class="mine">
    <div><div class="small muted">Statut</div><b class="c-${e.status}">${esc(GL.STATUS_LABEL[e.status])}</b></div><span class="sep"></span>
    <div><div class="small muted">Ma note</div>${stars}</div><span class="sep"></span>
    <div><div class="small muted">Heures jouées</div><div class="stepper"><button class="btn small square" data-step="-1">−</button><b>${esc(hours(e.hours || 0))}</b><button class="btn small square" data-step="1">+</button></div></div><span class="sep"></span>
    <div><div class="small muted">Plateforme</div>${platformSelect(m, e.platform).replace('name="platform"', 'name="quickPlatform" style="min-width:110px"')}</div>
    <span style="flex:1"></span><button class="btn small" data-edit="${m.id}">${ICON.edit} Modifier</button>
  </div>${e.notes ? `<div class="muted small" style="margin-top:8px;white-space:pre-line">📝 ${esc(e.notes)}</div>` : ''}`;
  const sel = $('#mine select[name="quickScore"]');
  const num = $('#mine input[name="quickScore"]');
  const plat = $('#mine select[name="quickPlatform"]');
  if (sel) sel.onchange = () => saveEntry(m.id, { score: +sel.value }, true);
  if (num) num.onchange = () => saveEntry(m.id, { score: +num.value || 0 }, true);
  if (plat) plat.onchange = () => saveEntry(m.id, { platform: plat.value }, true);
}

function infoList(m) {
  const rows = [
    ['Sortie', fmtTs(m.releaseDate)],
    ['Développeur', m.developers.join(', ')],
    ['Éditeur', m.publishers.join(', ')],
    ['Réalisation', m.directors.join(', ')],
    ['Scénario', m.writers.join(', ')],
    ['Musique', m.composers.join(', ')],
    ['Moteur', m.engines.join(', ')],
    ['Modes', m.modes.join(', ')],
    ['Série', m.collection || m.franchise],
    ['Note moyenne GameRate', m.averageScore ? `${m.averageScore} % (${m.scoreCount} vote${m.scoreCount > 1 ? 's' : ''})` : 'Pas encore de vote'],
    ['Dans les listes', m.popularity ? fmtNum(m.popularity) + ' joueur' + (m.popularity > 1 ? 's' : '') + ' GameRate' : ''],
    ['Temps pour le finir (GameRate)', m.communityHours ? hours(m.communityHours) + ' en moyenne' : ''],
    ['Favoris', m.favourites ? fmtNum(m.favourites) : ''],
    ['Plateformes', m.platforms.map(p => p.name).join('\n')],
    ['Autres titres', m.altNames.filter(x => x !== m.title.original && x !== titleOf(m)).slice(0, 6).join('\n')],
  ];
  const links = m.websites.filter(Boolean);
  const named = links.map(u => [u, linkName(u)]).filter(([, n], i, a) => a.findIndex(x => x[1] === n) === i); // un seul lien par site
  return rows.filter(r => r[1]).map(([k, v]) => `<div class="info"><div class="k">${esc(k)}</div><div class="v" style="white-space:pre-line">${esc(v)}</div></div>`).join('')
    + (named.length ? `<div class="info"><div class="k">Liens</div><div class="v">${named.map(([u, n]) => `<div><a data-url="${esc(u)}">${esc(n)}</a></div>`).join('')}</div></div>` : '');
}
function linkName(u) {
  try {
    const h = new URL(u).hostname.replace(/^www\./, '');
    if (/^fr\.wikipedia/.test(h)) return 'Wikipédia (français)';
    if (/^en\.wikipedia/.test(h)) return 'Wikipédia (anglais)';
    if (/wikidata/.test(h)) return 'Wikidata';
    if (/fandom\.com$/.test(h)) return `Wiki Fandom (${h.split('.')[0]})`;
    if (/steampowered/.test(h)) return 'Steam';
    if (/fandom/.test(h)) return 'Wiki (Fandom)';
    if (/youtube/.test(h)) return 'YouTube';
    if (/twitch/.test(h)) return 'Twitch';
    if (/(twitter|x)\.com$/.test(h)) return 'X (Twitter)';
    if (/gog\.com$/.test(h)) return 'GOG';
    if (/epicgames/.test(h)) return 'Epic Games Store';
    if (/playstation/.test(h)) return 'PlayStation Store';
    if (/xbox|microsoft/.test(h)) return 'Xbox';
    if (/nintendo/.test(h)) return 'Nintendo';
    if (/discord/.test(h)) return 'Discord';
    if (/reddit/.test(h)) return 'Reddit';
    return h === 'store' ? 'Site officiel' : h;
  } catch { return u; }
}

function tabBody(m, tab) {
  if (tab === 'media') return mediaTab(m);
  if (tab === 'stats') return statsTab(m);
  return `
    <div id="friendsBox"></div>
    <div id="fandomBox">${m.fandomImages && m.fandomImages.length ? shotsPreview(m) : ''}</div>
    ${m.similar.length ? `<div class="section-title">Dans la même série${m.seriesName ? ` · ${esc(m.seriesName)}` : ''}</div><div class="row-scroll">${m.similar.map(card).join('')}</div>` : ''}`;
}
function mediaTab(m) {
  if (m.fandomImages === null) return loading();
  if (!m.fandomImages.length) return `<div class="empty"><h2>Pas d'images</h2>${m.fandom ? "Le wiki Fandom de ce jeu n'a pas répondu ou n'a pas d'images." : "Ce jeu n'a pas de wiki Fandom connu."}</div>`;
  return `<div class="section-title">Images du wiki Fandom<a class="more" data-url="${esc(m.websites.find(u => /fandom\.com/.test(u)) || '')}">Ouvrir le wiki</a></div>
    <div class="shots">${m.fandomImages.map(s => `<div class="shot" data-full="${esc(s.full)}" style="${cssUrl(s.thumb)}"></div>`).join('')}</div>
    <p class="dim small">Images de la communauté Fandom (wiki « ${esc(m.fandom.wiki)} »).</p>`;
}
function statsTab(m) {
  const st = (m.stats && m.stats.statusDistribution) || [];
  const sc = ((m.stats && m.stats.scoreDistribution) || []).slice().sort((a, b) => a.score - b.score);
  const total = st.reduce((n, x) => n + x.amount, 0) || 1;
  const maxS = Math.max(1, ...sc.map(x => x.amount));
  if (!st.length) return `<div class="empty"><h2>Pas encore de chiffres</h2>Personne sur GameRate n'a encore ajouté ce jeu à sa liste. Sois le premier à le noter !</div>`;
  return `
    <div class="section-title">Dans les listes GameRate</div>
    <div class="panel"><div class="dist">${st.map(x => `<div style="width:${(x.amount / total) * 100}%;background:${STATUS_COLOR[x.status] || '#888'}" title="${esc(GL.STATUS_LABEL[x.status] || x.status)}"></div>`).join('')}</div>
      <div class="legend">${st.map(x => `<span><i style="background:${STATUS_COLOR[x.status] || '#888'}"></i>${esc(GL.STATUS_LABEL[x.status] || x.status)} <b>${fmtNum(x.amount)}</b></span>`).join('')}</div></div>
    ${sc.length ? `<div class="section-title">Répartition des notes</div><div class="panel"><div class="bars">${sc.map(x => `<div class="bar"><div class="bar-val">${x.amount}</div><div class="bar-fill" style="height:${(x.amount / maxS) * 100}%;background:hsl(${(x.score / 100) * 130} 70% 55%)"></div><div class="bar-lbl">${x.score}</div></div>`).join('')}</div></div>` : ''}
    <p class="dim small">Chiffres des utilisateurs de GameRate (comptes Ednid) uniquement.</p>`;
}
async function loadFriends(id) {
  const box = $('#friendsBox');
  if (!box || !S.settings.cloudSync) return;
  const r = await api.friends(id);
  if (!r || !r.ok || !r.rows.length || !$('#friendsBox')) return;
  $('#friendsBox').innerHTML = `<div class="section-title">Tes amis</div><div class="friends">${r.rows.map(f => `<div class="friend click" data-friend="${esc(f.userId)}">
    ${avatarHtml(f.name, f.avatar, f.userId)}
    <div style="flex:1;min-width:0"><b>${esc(f.name)}</b>${f.favourite ? ' <span style="color:var(--accent)">❤</span>' : ''}<div class="small c-${f.status}">${esc([GL.STATUS_LABEL[f.status] || '', f.hours ? hours(f.hours) : '', f.platform].filter(Boolean).join(' · '))}</div></div>
    ${f.score ? `<b style="color:var(--accent)">${esc(score(f.score))}</b>` : ''}</div>`).join('')}</div>`;
}

/* ===================================== Ma liste ===================================== */
function renderList() {
  const F = S.listFilter;
  if (S.params.tab) { F.tab = S.params.tab; S.params = {}; }
  const all = [...S.entries.values()];
  const count = t => (t === 'ALL' ? all.length : t === 'FAV' ? all.filter(e => e.favourite).length : t.startsWith('L:') ? all.filter(e => (e.lists || []).includes(t.slice(2))).length : all.filter(e => e.status === t).length);
  const side = [['ALL', 'Tout'], ...GL.STATUSES.map(s => [s, GL.STATUS_LABEL[s]]), ['FAV', '❤ Favoris']];
  const lists = S.settings.customLists || [];
  view().innerHTML = `<div class="page"><h1 class="page-title">Ma liste</h1><p class="page-sub">${all.length ? `${all.length} jeu${all.length > 1 ? 'x' : ''}` : 'Ajoute des jeux depuis Découvrir ou Parcourir.'}</p>
    <div class="list-layout">
      <div class="side">${side.map(([k, l]) => `<button class="side-btn ${F.tab === k ? 'active' : ''}" data-ltab="${k}"><span>${GL.STATUSES.includes(k) ? `<span class="dot st-${k}" style="display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px"></span>` : ''}${esc(l)}</span><span class="n">${count(k)}</span></button>`).join('')}
        <div class="side-sep"></div><div class="side-head">Mes listes</div>
        ${lists.map(l => `<button class="side-btn ${F.tab === 'L:' + l ? 'active' : ''}" data-ltab="L:${esc(l)}"><span>${esc(l)}</span><span class="n">${count('L:' + l)}</span></button>`).join('')}
        <button class="side-btn" data-newlist><span>+ Nouvelle liste</span></button>
      </div>
      <div>
        <div class="list-tools">
          <input class="input" id="lq" placeholder="Filtrer ma liste…" value="${esc(F.q)}">
          <select class="select" id="lsort">${[['updated', 'Dernière modification'], ['title', 'Titre'], ['score', 'Ma note'], ['hours', 'Heures jouées'], ['year', 'Année de sortie'], ['average', 'Note moyenne']].map(([k, l]) => `<option value="${k}" ${F.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <div class="seg"><button class="${F.mode === 'table' ? 'on' : ''}" data-mode="table" title="Tableau">${ICON.rows}</button><button class="${F.mode === 'grid' ? 'on' : ''}" data-mode="grid" title="Jaquettes">${ICON.grid}</button></div>
          ${F.tab.startsWith('L:') ? '<button class="btn small ghost danger" data-dellist>Supprimer cette liste</button>' : ''}
        </div>
        <div id="listBody"></div>
      </div>
    </div></div>`;
  $('#lq').oninput = ev => { F.q = ev.target.value; drawListBody(); };
  $('#lsort').onchange = ev => { F.sort = ev.target.value; drawListBody(); };
  view().querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { F.mode = b.dataset.mode; renderList(); });
  view().querySelectorAll('[data-ltab]').forEach(b => b.onclick = () => { F.tab = b.dataset.ltab; renderList(); });
  $('[data-newlist]').onclick = async () => {
    const name = prompt('Nom de la nouvelle liste :');
    if (!name || !name.trim()) return;
    S.settings = await api.setSettings({ customLists: [...lists, name.trim()] });
    F.tab = 'L:' + name.trim();
    renderList();
    toast('Liste créée : ajoute des jeux avec « Modifier »');
  };
  const del = $('[data-dellist]');
  if (del) del.onclick = async () => {
    const name = F.tab.slice(2);
    if (!confirm(`Supprimer la liste « ${name} » ? Les jeux restent dans ta liste principale.`)) return;
    S.settings = await api.setSettings({ customLists: lists.filter(l => l !== name) });
    for (const e of all) if ((e.lists || []).includes(name)) await saveEntry(e.id, { lists: e.lists.filter(l => l !== name) }, true);
    F.tab = 'ALL';
    renderList();
  };
  drawListBody();
}
function drawListBody() {
  const F = S.listFilter;
  const q = F.q.trim().toLowerCase();
  const rows = [...S.entries.values()].filter(e => {
    if (F.tab === 'FAV' && !e.favourite) return false;
    if (F.tab.startsWith('L:') && !(e.lists || []).includes(F.tab.slice(2))) return false;
    if (GL.STATUSES.includes(F.tab) && e.status !== F.tab) return false;
    if (q) { const m = e.media || {}; return [m.title, m.french, e.platform, e.notes].some(x => x && String(x).toLowerCase().includes(q)); }
    return true;
  });
  const by = {
    updated: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
    title: (a, b) => titleOf(a.media).localeCompare(titleOf(b.media), 'fr'),
    score: (a, b) => (b.score || 0) - (a.score || 0) || titleOf(a.media).localeCompare(titleOf(b.media), 'fr'),
    hours: (a, b) => (b.hours || 0) - (a.hours || 0),
    year: (a, b) => ((b.media && b.media.year) || 0) - ((a.media && a.media.year) || 0),
    average: (a, b) => ((b.media && b.media.averageScore) || 0) - ((a.media && a.media.averageScore) || 0),
  };
  rows.sort(by[F.sort] || by.updated);
  const box = $('#listBody');
  if (!rows.length) { box.innerHTML = `<div class="empty"><h2>Rien ici</h2>${q ? 'Aucun jeu ne correspond.' : 'Ajoute des jeux depuis <a data-go="home">Découvrir</a> ou <a data-go="search">Parcourir</a>.'}</div>`; return; }
  if (F.mode === 'grid') { box.innerHTML = `<div class="grid">${rows.map(e => card(asMedia(e))).join('')}</div>`; return; }
  // « Tout » : regroupé par statut, comme une étagère
  const groups = F.tab === 'ALL' ? GL.STATUSES.map(s => [s, rows.filter(e => e.status === s)]).filter(g => g[1].length) : [[null, rows]];
  box.innerHTML = groups.map(([s, list]) => `<div class="lgroup">${s ? `<h3><span class="dot st-${s}" style="width:10px;height:10px;border-radius:50%;display:inline-block"></span>${esc(GL.STATUS_LABEL[s])} <span class="dim small">${list.length}</span></h3>` : ''}
    <div class="ltable"><div class="lrow lhead"><span></span><span>Titre</span><span>Note</span><span>Heures</span><span>Plateforme</span><span></span></div>
    ${list.map(lrow).join('')}</div></div>`).join('');
}
const asMedia = e => {
  const m = e.media || {};
  return { id: e.id, slug: m.slug, title: { original: m.title || '', french: m.french || '' }, cover: m.cover, banner: m.banner, year: m.year, platforms: (m.platforms || []).map(p => ({ abbr: p })), genres: m.genres || [], averageScore: m.averageScore };
};
function lrow(e) {
  const m = e.media || {};
  return `<div class="lrow">
    <div class="lrow-img" data-game="${e.id}" style="${cssUrl(m.cover)}"></div>
    <div class="lrow-title" data-game="${e.id}">${esc(titleOf(m))}${e.favourite ? ' <span style="color:var(--accent)">❤</span>' : ''}<div class="sub">${esc([...(m.genres || []).slice(0, 3).map(genreFr), e.lists && e.lists.length ? '· ' + e.lists.join(', ') : ''].join(' '))}</div></div>
    <div class="score" data-edit="${e.id}" title="Modifier la note">${e.score ? esc(score(e.score)) : '<span class="dim">—</span>'}</div>
    <div class="prog"><span>${e.hours ? esc(hours(e.hours)) : '<span class="dim">—</span>'}</span>${e.status === 'PLAYING' ? `<button class="plus" data-hours="${e.id}" title="+1 heure">+</button>` : ''}</div>
    <div class="dim small">${esc(e.platform || (m.year ? String(m.year) : ''))}</div>
    <button class="btn small square ghost edit" data-edit="${e.id}" title="Modifier">${ICON.edit}</button>
  </div>`;
}

/* ===================================== Profil ===================================== */
function renderProfile(friend) {
  if (S.view === 'friend' && !friend) return renderFriend(S.params.id);
  const entries = friend ? friend.entries : [...S.entries.values()];
  const st = GL.stats(entries);
  const u = friend ? { displayName: friend.name, avatarUrl: friend.avatar } : S.account && S.account.signedIn && S.account.user;
  const name = friend ? friend.name : u ? u.displayName || u.username : 'Mon profil';
  const hm = GL.milestones(st.hours);
  const cm = GL.milestones(st.completed);
  const sys = S.settings.scoreSystem;
  const meanTxt = st.meanScore ? (sys === '100' ? String(Math.round(st.meanScore)) : sys === '5' ? (Math.round(st.meanScore / 2) / 10).toString().replace('.', ',') : (Math.round(st.meanScore) / 10).toString().replace('.', ',')) : '—';
  const top = st.genres.slice(0, 5);
  const gColor = i => GENRE_COLORS[i % GENRE_COLORS.length];
  const track = (ms, fmt) => `<div class="ov-track"><div class="ov-ticks">${ms.ticks.map((t, i) => `<span class="ov-tick" style="left:${[0, 50, 100][i] * 0.84 + 8}%">${fmt(t)}</span>`).join('')}</div><div class="ov-bar"><div style="width:${ms.pct * 0.84 + 8}%"></div></div></div>`;
  const maxScore = Math.max(1, ...Object.values(st.scores));
  const maxMonth = Math.max(1, ...st.months.map(x => x.count));
  const years = Object.entries(st.years).sort((a, b) => a[0] - b[0]);
  const maxYear = Math.max(1, ...years.map(y => y[1]));
  const maxPlat = Math.max(1, ...st.platforms.map(p => p.count));
  const statusTotal = entries.length || 1;
  const monthName = k => new Date(k + '-01').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');

  view().innerHTML = `<div class="page">
    <div class="profile-head">
      <div class="profile-av" style="${u && u.avatarUrl ? cssUrl(u.avatarUrl) : ''}">${u && u.avatarUrl ? '' : esc(name[0].toUpperCase())}</div>
      <div><h1 class="page-title">${esc(name)}</h1><div class="muted">${st.completed} terminé${st.completed > 1 ? 's' : ''} · ${st.planned} à jouer · ${esc(hours(st.hours))} de jeu</div></div>
    </div>
    ${friend ? `<button class="btn small" data-go="friends" style="margin:-6px 0 14px">← Tous mes amis</button>` : ''}
    ${!entries.length && friend ? `<div class="empty"><h2>Liste vide</h2>${esc(name)} n'a encore rien ajouté dans GameRate.</div>` : !entries.length ? `<div class="empty"><h2>Ton profil se remplira tout seul</h2>Ajoute et note des jeux : tes stats, tes genres préférés et tes favoris apparaîtront ici.</div>` : `
    <div class="overview">
      <div class="ov"><div class="ov-nums">
        <div><div class="ov-num">${fmtNum(st.total)}</div><div class="ov-lbl">Jeux</div></div>
        <div><div class="ov-num">${fmtNum(Math.round(st.hours))}</div><div class="ov-lbl">Heures de jeu</div></div>
        <div><div class="ov-num">${meanTxt}</div><div class="ov-lbl">Note moyenne</div></div>
      </div>${track(hm, fmtNum)}</div>
      <div class="ov"><div class="ov-nums">
        <div><div class="ov-num">${fmtNum(st.completed)}</div><div class="ov-lbl">Terminés</div></div>
        <div><div class="ov-num">${fmtNum(st.mastered)}</div><div class="ov-lbl">Finis à 100 %</div></div>
        <div><div class="ov-num">${String(st.days).replace('.', ',')}</div><div class="ov-lbl">Jours de jeu</div></div>
      </div>${track(cm, fmtNum)}</div>
    </div>

    ${top.length ? `<div class="section-title">Genres préférés</div>
    <div class="genre-ov"><div class="genre-chips">${top.map((g, i) => `<div class="genre-chip"><span class="name" style="background:${gColor(i)}">${esc(genreFr(g.name))}</span><div class="cnt"><b style="color:${gColor(i)}">${g.count}</b> jeu${g.count > 1 ? 'x' : ''}</div></div>`).join('')}</div>
      <div class="genre-bar">${st.genres.slice(0, 6).map((g, i) => `<div style="flex:${g.count};background:${gColor(i)}" title="${esc(genreFr(g.name))}"></div>`).join('')}${st.genres.length > 6 ? `<div style="flex:${st.genres.slice(6).reduce((n, g) => n + g.count, 0)};background:var(--panel3)" title="Autres"></div>` : ''}</div>
    </div>` : ''}

    ${st.favourites.length ? `<div class="section-title">Favoris <span class="dim small">${st.favourites.length}</span></div><div class="fav-grid">${st.favourites.map(e => `<div class="fav" data-game="${e.id}" title="${esc(titleOf(e.media))}" style="${cssUrl(e.media && e.media.cover)}"></div>`).join('')}</div>` : ''}

    <div class="two">
      <div><div class="section-title">${friend ? 'Ses notes' : 'Mes notes'}</div><div class="panel">${st.scoredCount ? `<div class="bars">${[10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(k => `<div class="bar"><div class="bar-val">${st.scores[k] || ''}</div><div class="bar-fill" style="height:${((st.scores[k] || 0) / maxScore) * 100}%;background:hsl(${(k / 100) * 130} 70% 55%)"></div><div class="bar-lbl">${sys === '100' ? k : sys === '5' ? (k / 20).toString().replace('.', ',') : k / 10}</div></div>`).join('')}</div>` : '<div class="muted">Pas encore de note.</div>'}</div></div>
      <div><div class="section-title">Statuts</div><div class="panel"><div class="dist">${GL.STATUSES.map(s => `<div style="width:${(st.byStatus[s] / statusTotal) * 100}%;background:${STATUS_COLOR[s]}"></div>`).join('')}</div>
        <div class="legend">${GL.STATUSES.filter(s => st.byStatus[s]).map(s => `<span><i style="background:${STATUS_COLOR[s]}"></i>${esc(GL.STATUS_LABEL[s])} <b>${st.byStatus[s]}</b></span>`).join('')}</div>
        ${st.platforms.length ? `<div class="hbars" style="margin-top:20px">${st.platforms.map(p => `<div class="hbar"><span>${esc(p.name)}</span><div class="track"><div style="width:${(p.count / maxPlat) * 100}%"></div></div><span class="n">${p.count}</span></div>`).join('')}</div>` : ''}</div></div>
    </div>

    <div class="two">
      <div><div class="section-title">Terminés ces 12 derniers mois</div><div class="panel"><div class="bars">${st.months.map(x => `<div class="bar"><div class="bar-val">${x.count || ''}</div><div class="bar-fill" style="height:${(x.count / maxMonth) * 100}%;background:var(--violet)"></div><div class="bar-lbl">${esc(monthName(x.key))}</div></div>`).join('')}</div></div></div>
      <div><div class="section-title">Années de sortie</div><div class="panel">${years.length ? `<div class="bars">${years.slice(-14).map(([y, n]) => `<div class="bar"><div class="bar-val">${n}</div><div class="bar-fill" style="height:${(n / maxYear) * 100}%"></div><div class="bar-lbl">${String(y).slice(2)}</div></div>`).join('')}</div>` : '<div class="muted">—</div>'}</div></div>
    </div>

    ${st.genres.length ? `<div class="section-title">Détail par genre</div><div class="panel" style="padding:6px 10px"><table class="table"><tr><th>Genre</th><th>Jeux</th><th>Note moyenne</th><th>Heures</th></tr>
      ${st.genres.slice(0, 12).map(g => `<tr><td>${esc(genreFr(g.name))}</td><td>${g.count}</td><td>${g.mean ? esc(score(Math.round(g.mean))) : '—'}</td><td class="muted">${esc(hours(g.hours))}</td></tr>`).join('')}</table></div>` : ''}

    ${st.developers.length ? `<div class="section-title">Studios</div><div class="panel"><div class="hbars">${st.developers.map(s => `<div class="hbar"><span>${esc(s.name)}</span><div class="track"><div style="width:${(s.count / st.developers[0].count) * 100}%;background:var(--accent)"></div></div><span class="n">${s.count}</span></div>`).join('')}</div></div>` : ''}

    ${friend ? friendListHtml(friend) : `<div class="section-title">Activité récente</div>
    <div class="activity">${S.activity.length ? S.activity.slice(0, 30).map(a => `<div class="act"><div class="act-img" data-game="${a.id}" style="${cssUrl(a.cover)}"></div><div class="act-text">${esc(a.text)}${/^A noté/.test(a.text) && a.score ? ` : <b style="color:var(--accent)">${esc(score(a.score))}${scoreUnit()}</b>` : ''}</div><div class="act-when">${esc(ago(a.at))}</div></div>`).join('') : '<div class="muted">Rien pour l\'instant.</div>'}</div>`}
    `}
  </div>`;
}

/* ====================================== Amis ====================================== */
const avatarHtml = (name, url, id, cls = 'av') => `<div class="${cls}" style="${url ? cssUrl(url) : `background:hsl(${[...String(id || name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)} 45% 42%)`}">${url ? '' : esc(String(name || '?')[0].toUpperCase())}</div>`;

async function renderFriends() {
  view().innerHTML = `<div class="page"><h1 class="page-title">Amis</h1><p class="page-sub">Les profils GameRate de tes amis Ednid : leur liste, leurs notes et leurs stats.</p><div id="friendsGrid">${loading()}</div></div>`;
  const r = await api.friendsList();
  const box = $('#friendsGrid');
  if (!box || S.view !== 'friends') return;
  if (!r || !r.ok) {
    box.innerHTML = `<div class="empty"><h2>Amis indisponibles</h2>${r && r.reason === 'no-account' ? 'Connecte-toi au launcher Ednid Factory et lance GameRate depuis le launcher pour voir tes amis.' : r && r.reason === 'missing-table' ? "Le serveur Ednid n'a pas encore la place pour les listes GameRate." : 'Impossible de joindre le serveur pour le moment.'}</div>`;
    return;
  }
  if (!r.rows.length) { box.innerHTML = '<div class="empty"><h2>Personne pour l\'instant</h2>Aucun de tes amis Ednid n\'a encore de liste GameRate. Ils apparaîtront ici dès qu\'ils ajouteront un jeu.</div>'; return; }
  box.innerHTML = `<div class="friends">${r.rows.map(f => `<div class="friend click" data-friend="${esc(f.userId)}">
    ${avatarHtml(f.name, f.avatar, f.userId)}
    <div style="flex:1;min-width:0"><b>${esc(f.name)}</b><div class="small muted">${f.total} jeu${f.total > 1 ? 'x' : ''} · ${f.completed} terminé${f.completed > 1 ? 's' : ''}${f.playing ? ` · ${f.playing} en cours` : ''}</div></div></div>`).join('')}</div>`;
}

async function renderFriend(userId) {
  view().innerHTML = `<div class="page">${loading()}</div>`;
  const r = await api.friendProfile(userId);
  if (S.view !== 'friend' || S.params.id !== userId) return;
  if (!r || !r.ok) { view().innerHTML = `<div class="page">${errorBox((r && r.error) || 'Profil indisponible.', false)}</div>`; return; }
  const entries = r.rows.map(e => ({ ...e, lists: [], notes: '' }));
  for (const e of entries) if (!mediaCache.has(e.id)) mediaCache.set(e.id, asMedia(e));
  renderProfile({ userId, name: r.name, avatar: r.avatar, entries });
}

// Sa liste (par statut) et nos notes en commun
function friendListHtml(friend) {
  const common = friend.entries.filter(e => e.score && S.entries.get(e.id) && S.entries.get(e.id).score)
    .sort((a, b) => b.score - a.score).slice(0, 24);
  const by = s => friend.entries.filter(e => e.status === s).sort((a, b) => (b.score || 0) - (a.score || 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
  const row = e => `<div class="card" data-game="${e.id}"><div class="card-img" style="${cssUrl(e.media && e.media.cover)}">${e.score ? `<span class="card-badge">${esc(score(e.score))}${scoreUnit()}</span>` : ''}</div>
      <div class="card-title">${esc(titleOf(asMedia(e)))}</div><div class="card-meta">${esc([e.hours ? hours(e.hours) : '', e.platform].filter(Boolean).join(' · ') || GL.STATUS_LABEL[e.status])}</div></div>`;
  return `
    ${common.length ? `<div class="section-title">Vos notes en commun</div><div class="panel" style="padding:6px 10px"><table class="table"><tr><th>Jeu</th><th>${esc(friend.name)}</th><th>Moi</th></tr>
      ${common.map(e => `<tr class="click" data-game="${e.id}"><td>${esc(titleOf(asMedia(e)))}</td><td><b style="color:var(--accent)">${esc(score(e.score))}</b></td><td>${esc(score(S.entries.get(e.id).score))}</td></tr>`).join('')}</table></div>` : ''}
    ${GL.STATUSES.map(s => { const list = by(s); return list.length ? `<div class="section-title">${esc(GL.STATUS_LABEL[s])} <span class="dim small">${list.length}</span></div><div class="grid">${list.map(row).join('')}</div>` : ''; }).join('')}`;
}

/* ===================================== Réglages ===================================== */
function renderSettings() {
  const s = S.settings;
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${s[key] === v ? 'on' : ''}" data-set="${key}" data-val="${v}">${esc(l)}</button>`).join('')}</div>`;
  const sw = key => `<button class="switch ${s[key] ? 'on' : ''}" data-toggle="${key}"></button>`;
  const cloudTxt = {
    ok: 'Synchronisée avec ton compte Ednid.',
    'no-account': 'Connecte-toi au launcher Ednid Factory et lance GameRate depuis le launcher pour sauvegarder ta liste en ligne.',
    'missing-table': "Le serveur Ednid n'a pas encore la place pour les listes GameRate (une mise à jour de la base est nécessaire). Ta liste reste sur ce PC en attendant.",
    network: 'Pas de connexion : ta liste sera envoyée plus tard.',
    expired: 'Session expirée : relance GameRate depuis le launcher.',
    error: 'Erreur du serveur : ' + (S.cloud.message || ''),
    off: 'Désactivée : ta liste reste seulement sur ce PC.',
  }[S.cloud.status] || '';
  view().innerHTML = `<div class="page settings">
    <h1 class="page-title">Réglages</h1><p class="page-sub">GameRate ${esc(S.version)} · Ednid Factory</p>
    <div class="panel">
      <div class="set"><div class="set-txt"><b>Titres</b><span>En français : le titre de la page Wikipédia française quand il existe, sinon le titre d'origine.</span></div>${seg('titleLang', [['french', 'Français'], ['original', 'Original']])}</div>
      <div class="set"><div class="set-txt"><b>Traduire les résumés anglais</b><span>Les résumés viennent de Wikipédia en français. Quand un jeu n'a qu'une page anglaise, GameRate la traduit automatiquement (une seule fois, gardé sur ce PC).</span></div>${sw('frSynopsis')}</div>
      <div class="set"><div class="set-txt"><b>Notation</b><span>Tes notes sont gardées sur 100 : changer d'échelle ne perd rien.</span></div>${seg('scoreSystem', [['10', 'Sur 10'], ['100', 'Sur 100'], ['5', '5 étoiles']])}</div>
    </div>
    <div class="section-title">Liste en ligne</div>
    <div class="panel">
      <div class="set"><div class="set-txt"><b>Sauvegarder ma liste avec mon compte Ednid</b><span>${esc(cloudTxt)} Tes amis voient tes notes sur la fiche des jeux ; tes notes perso (texte) restent sur ton PC.</span></div>${sw('cloudSync')}</div>
      ${s.cloudSync ? '<div class="set"><div class="set-txt"><b>Synchroniser maintenant</b><span>Récupère ta liste depuis un autre PC.</span></div><button class="btn" data-cloud-sync>Synchroniser</button></div>' : ''}
    </div>
    <div class="section-title">Données</div>
    <div class="panel">
      <div class="set"><div class="set-txt"><b>Exporter ma liste</b><span>Un fichier .json à garder en sauvegarde ou à importer sur un autre PC.</span></div><button class="btn" data-export>Exporter</button></div>
      <div class="set"><div class="set-txt"><b>Importer une liste</b><span>Fusionne avec ta liste : pour chaque jeu, la version la plus récente gagne.</span></div><button class="btn" data-import>Importer</button></div>
      <div class="set"><div class="set-txt"><b>Actualiser les fiches</b><span>Met à jour genres, plateformes et jaquettes de toute ta liste.</span></div><button class="btn" data-refresh>Actualiser</button></div>
    </div>
    <p class="dim small" style="margin-top:22px">Fiches : Wikipédia et Wikidata (licence CC BY-SA). Jaquettes : Wikipédia. Images : wikis Fandom. Notes et chiffres de la communauté : utilisateurs de GameRate uniquement. GameRate n'est lié ni à Wikipédia ni à Fandom.</p>
  </div>`;
  view().querySelectorAll('[data-set]').forEach(b => b.onclick = async () => { S.settings = await api.setSettings({ [b.dataset.set]: b.dataset.val }); if (b.dataset.set === 'titleLang') S.homeData = null; renderSettings(); });
  view().querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => { const k = b.dataset.toggle; S.settings = await api.setSettings({ [k]: !S.settings[k] }); renderSettings(); });
  const cs = $('[data-cloud-sync]');
  if (cs) cs.onclick = async () => { cs.disabled = true; S.cloud = await api.cloudSync(); toast(S.cloud.status === 'ok' ? 'Liste synchronisée' : 'Synchronisation impossible'); renderSettings(); };
  $('[data-export]').onclick = async () => { const p = await api.exportData(); if (p) toast('Liste exportée'); };
  $('[data-import]').onclick = async () => { try { const n = await api.importData(); if (n != null) toast(`${n} jeu${n > 1 ? 'x' : ''} importé${n > 1 ? 's' : ''}`); } catch (e) { toast(e.message); } };
  $('[data-refresh]').onclick = async ev => { ev.target.disabled = true; const n = await api.refreshMedia(); toast(`${n} fiche${n > 1 ? 's' : ''} mise${n > 1 ? 's' : ''} à jour`); ev.target.disabled = false; };
}

/* ===================================== Événements ===================================== */
function lightbox(url) {
  const lb = $('#lightbox');
  lb.innerHTML = `<img src="${esc(url)}" alt="">`;
  lb.classList.remove('hidden');
}
$('#lightbox').addEventListener('click', () => $('#lightbox').classList.add('hidden'));
document.addEventListener('click', ev => {
  const t = ev.target;
  if (!t.closest('#menu')) closeMenu();
  const q = t.closest('[data-quick]');
  if (q) { ev.stopPropagation(); const r = q.getBoundingClientRect(); return statusMenu(+q.dataset.quick, r.left, r.bottom + 4); }
  const hb = t.closest('[data-hours]');
  if (hb) return addHours(+hb.dataset.hours, 1);
  const ed = t.closest('[data-edit]');
  if (ed) return openEditor(+ed.dataset.edit);
  const fav = t.closest('[data-fav]');
  if (fav) {
    const id = +fav.dataset.fav;
    const e = S.entries.get(id);
    return saveEntry(id, e ? { favourite: !e.favourite } : { status: 'PLANNING', favourite: true }, true).then(x => x && toast(x.favourite ? 'Ajouté aux favoris' : 'Retiré des favoris'));
  }
  const ss = t.closest('[data-set-status]');
  if (ss && currentMedia) return saveEntry(currentMedia.id, { status: ss.dataset.setStatus });
  const stp = t.closest('[data-step]');
  if (stp && currentMedia) return addHours(currentMedia.id, +stp.dataset.step);
  const star = t.closest('[data-score]');
  if (star && currentMedia) { const e = S.entries.get(currentMedia.id); const v = +star.dataset.score; return saveEntry(currentMedia.id, { score: e && e.score === v ? 0 : v }, true); }
  const shot = t.closest('[data-full]');
  if (shot) return lightbox(shot.dataset.full);
  const tg = t.closest('[data-tabgo]');
  if (tg) { const b = document.querySelector(`.tab[data-tab="${tg.dataset.tabgo}"]`); if (b) b.click(); view().scrollTo({ top: 300, behavior: 'smooth' }); return; }
  const url = t.closest('[data-url]');
  if (url) return api.openExternal(url.dataset.url);
  const br = t.closest('[data-browse]');
  if (br) { S.browse = { q: '', genre: '', platform: '', year: '', mode: '', sort: '', ...JSON.parse(br.dataset.browse) }; $('#searchInput').value = ''; return go('search'); }
  const fr = t.closest('[data-friend]');
  if (fr) return go('friend', { id: fr.dataset.friend });
  const a = t.closest('[data-game]');
  if (a) return go('game', { id: +a.dataset.game });
  const g = t.closest('[data-go]');
  if (g) return go(g.dataset.go, g.dataset.tab ? { tab: g.dataset.tab } : {});
});
document.addEventListener('contextmenu', ev => {
  const a = ev.target.closest('[data-game]');
  if (!a) return;
  ev.preventDefault();
  statusMenu(+a.dataset.game, ev.clientX, ev.clientY);
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') {
    if (!$('#lightbox').classList.contains('hidden')) $('#lightbox').classList.add('hidden');
    else if ($('#modalRoot').innerHTML) $('#modalRoot').innerHTML = '';
    else if (!$('#menu').classList.contains('hidden')) closeMenu();
    else back();
  }
  if ((ev.key === 'f' && (ev.ctrlKey || ev.metaKey)) || (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { ev.preventDefault(); $('#searchInput').focus(); }
  if (ev.key === 'BrowserBack' || (ev.altKey && ev.key === 'ArrowLeft')) back();
});
document.addEventListener('mouseup', ev => { if (ev.button === 3) back(); });
let searchT = null;
$('#searchInput').addEventListener('input', ev => {
  clearTimeout(searchT);
  searchT = setTimeout(() => {
    S.browse = { ...S.browse, q: ev.target.value.trim() };
    if (S.view !== 'search') go('search');
    else { const f = $('#filters'); if (f) f.elements.q.value = S.browse.q; loadResults(1); }
  }, 400);
});
$('#searchInput').addEventListener('keydown', ev => { if (ev.key === 'Enter') { clearTimeout(searchT); S.browse = { ...S.browse, q: ev.target.value.trim() }; go('search'); } });

/* ===================================== Démarrage ===================================== */
function setCloudDot() {
  const d = $('#cloudDot');
  const st = S.cloud.status;
  d.classList.toggle('hidden', !S.settings.cloudSync || st === 'off' || st === 'no-account');
  d.classList.toggle('warn', st !== 'ok');
  d.title = st === 'ok' ? 'Liste synchronisée en ligne' : 'Liste en ligne : à voir dans Réglages';
}
(async function init() {
  const st = await api.getState();
  S.version = st.version;
  S.settings = st.settings;
  S.activity = st.activity;
  S.cloud = st.cloud;
  for (const e of st.entries) S.entries.set(e.id, e);
  api.onListReplaced(list => { S.entries = new Map(list.map(e => [e.id, e])); rerenderIfLocal(); });
  api.onCloudState(c => { S.cloud = c; setCloudDot(); if (S.view === 'settings') renderSettings(); });
  setCloudDot();
  if (window.EdnidUI) {
    EdnidUI.init({
      accentVars: ['--accent'], softVar: '--accent-soft', softAlpha: 0.16, accountEl: $('#ednidAccount'),
      onAccount: acc => {
        const changed = (S.account && S.account.user && S.account.user.id) !== (acc && acc.user && acc.user.id);
        S.account = acc;
        if (changed) { api.accountChanged(); S.homeData = null; if (S.view === 'home') renderHome(); }
        if (S.view === 'profile') renderProfile();
      },
    });
  }
  if (window.EdnidWhatsNew) { try { EdnidWhatsNew.show({ appId: 'gamerate', appName: 'GameRate', version: S.version }); } catch { /* hors ligne */ } }
  // « Reprendre » depuis le launcher : rouvre la dernière fiche
  const openToken = tok => { const m = /^game:(\d+)$/.exec(tok || ''); if (m) go('game', { id: +m[1] }); };
  if (window.ednid) {
    window.ednid.resume(null).catch(() => {}); // pas de carte « Reprendre » dans le launcher (comme AniRate)
    window.ednid.on('resume-open', openToken);
    const tok = await window.ednid.takeResume().catch(() => null);
    if (tok) return openToken(tok);
  }
  go('home', {}, false);
})();
