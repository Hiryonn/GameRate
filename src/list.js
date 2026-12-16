// Liste de jeux : règles de mise à jour, journal d'activité et statistiques du profil.
// Pur (sans Electron) : testé par test/run.js, et partagé avec la page (index.html le recharge).
'use strict';

const STATUSES = ['PLAYING', 'COMPLETED', 'MASTERED', 'PAUSED', 'DROPPED', 'PLANNING'];
const STATUS_LABEL = {
  PLAYING: 'En cours', COMPLETED: 'Terminé', MASTERED: 'Fini à 100 %', PAUSED: 'En pause', DROPPED: 'Abandonné', PLANNING: 'À jouer',
};
const DONE = ['COMPLETED', 'MASTERED'];
const MAX_HOURS = 100000;

const today = (now = Date.now()) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
// heures au dixième près (1,5 h)
const roundHours = h => Math.round(clamp(+h || 0, 0, MAX_HOURS) * 10) / 10;

/**
 * Applique une modification à une entrée (ou en crée une), avec les automatismes :
 * - des heures de jeu sur un jeu « À jouer » -> « En cours »
 * - « Terminé » ou « Fini à 100 % » -> date de fin remplie
 * - repasser de « Terminé » à « En cours » -> une partie de plus (rejouer)
 * - dates de début remplies quand elles manquent
 */
function applyUpdate(entry, patch = {}, media = null, now = Date.now()) {
  const prev = entry || null;
  const e = prev ? { ...prev, lists: [...(prev.lists || [])] } : {
    id: +patch.id || (media && media.id) || null, status: 'PLANNING', score: 0, hours: 0, replays: 0, platform: '', notes: '',
    startedAt: null, completedAt: null, favourite: false, lists: [], createdAt: now, updatedAt: now, media: null,
  };
  if (media) e.media = media;
  const has = k => Object.prototype.hasOwnProperty.call(patch, k);

  if (has('score')) e.score = clamp(Math.round(+patch.score || 0), 0, 100);
  if (has('notes')) e.notes = String(patch.notes || '').slice(0, 2000);
  if (has('favourite')) e.favourite = !!patch.favourite;
  if (has('lists')) e.lists = [...new Set((patch.lists || []).map(String).filter(Boolean))].slice(0, 30);
  if (has('replays')) e.replays = clamp(Math.round(+patch.replays || 0), 0, 999);
  if (has('platform')) e.platform = String(patch.platform || '').slice(0, 60);
  if (has('startedAt')) e.startedAt = patch.startedAt || null;
  if (has('completedAt')) e.completedAt = patch.completedAt || null;

  const wasStatus = prev ? prev.status : null;
  if (has('status') && STATUSES.includes(patch.status)) {
    e.status = patch.status;
    // rejouer un jeu fini : une partie de plus
    if (e.status === 'PLAYING' && DONE.includes(wasStatus) && !has('replays')) e.replays = (e.replays || 0) + 1;
  }
  if (has('hours')) {
    const h = roundHours(patch.hours);
    const grew = h > (prev ? prev.hours || 0 : 0);
    e.hours = h;
    const auto = !has('status') || patch.status === wasStatus;
    if (auto && grew && e.status === 'PLANNING') e.status = 'PLAYING';
  }
  if (['PLAYING', ...DONE].includes(e.status) && !e.startedAt && !has('startedAt') && (e.hours > 0 || e.status !== wasStatus)) e.startedAt = today(now);
  if (DONE.includes(e.status) && !DONE.includes(wasStatus) && !has('completedAt')) e.completedAt = today(now);
  e.updatedAt = now;
  return e;
}

/** Phrase du journal pour une modification (null si rien de notable). */
function describe(before, after) {
  const t = (after && after.media && after.media.title) || (before && before.media && before.media.title) || 'un jeu';
  if (!after) return before ? `A retiré ${t} de sa liste` : null;
  if (!before || before.status !== after.status) {
    switch (after.status) {
      case 'COMPLETED': return `A terminé ${t}`;
      case 'MASTERED': return `A fini ${t} à 100 %`;
      case 'PLANNING': return `Veut jouer à ${t}`;
      case 'DROPPED': return `A abandonné ${t}`;
      case 'PAUSED': return `A mis ${t} en pause`;
      case 'PLAYING': return before && DONE.includes(before.status) ? `Rejoue à ${t}` : `A commencé ${t}`;
    }
  }
  if ((after.hours || 0) > (before.hours || 0)) return `A joué à ${t} (${formatHours(after.hours)})`;
  if (after.score !== before.score && after.score) return `A noté ${t}`; // la note est jointe par l'appelant
  if (after.favourite && !before.favourite) return `A ajouté ${t} à ses favoris`;
  return null;
}

/* ----------------------------------- Notes ----------------------------------- */
// Les notes sont gardées sur 100 ; affichées sur 10 (7,5), 100 (75) ou 5 étoiles.
function formatScore(score, system = '10') {
  if (!score) return '';
  if (system === '100') return String(Math.round(score));
  if (system === '5') { const n = clamp(Math.round(score / 20), 1, 5); return '★'.repeat(n) + '☆'.repeat(5 - n); }
  const v = Math.round(score / 5) / 2; // demi-points
  return String(v).replace('.', ',');
}
function scoreSteps(system = '10') {
  if (system === '100') return null; // champ libre
  if (system === '5') return [20, 40, 60, 80, 100];
  return Array.from({ length: 20 }, (_, i) => (i + 1) * 5);
}
const formatHours = h => `${String(roundHours(h)).replace('.', ',')} h`;

/* ----------------------------------- Stats ----------------------------------- */
// Repères de la barre de progression : trois valeurs « rondes », la dernière juste au-dessus de la valeur
function milestones(value) {
  const v = Math.max(0, +value || 0);
  const steps = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000];
  const step = steps.find(s => v / s < 8) || 50000;
  let last = Math.ceil(v / step) * step;
  if (last === v) last += step;
  const first = Math.max(0, last - 2 * step);
  const ticks = [first, first + step, first + 2 * step];
  const pct = clamp(((v - first) / (2 * step)) * 100, 0, 100);
  return { ticks, pct, step };
}

function countBy(list, keysOf) {
  const out = new Map();
  for (const e of list) for (const k of keysOf(e) || []) if (k) out.set(k, (out.get(k) || 0) + 1);
  return [...out.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function stats(entries, now = Date.now()) {
  const all = (entries || []).filter(e => e && e.status);
  const seen = all.filter(e => e.status !== 'PLANNING');
  const scored = all.filter(e => e.score > 0);
  const hours = Math.round(seen.reduce((n, e) => n + (e.hours || 0), 0) * 10) / 10;
  const mean = scored.length ? scored.reduce((n, e) => n + e.score, 0) / scored.length : 0;

  const byStatus = Object.fromEntries(STATUSES.map(s => [s, 0]));
  for (const e of all) byStatus[e.status] = (byStatus[e.status] || 0) + 1;

  // Genres : nombre de jeux, note moyenne et heures (jeux commencés)
  const g = new Map();
  for (const e of seen) {
    for (const name of (e.media && e.media.genres) || []) {
      const x = g.get(name) || { name, count: 0, hours: 0, scoreSum: 0, scored: 0 };
      x.count++; x.hours += e.hours || 0;
      if (e.score) { x.scoreSum += e.score; x.scored++; }
      g.set(name, x);
    }
  }
  const genres = [...g.values()]
    .map(x => ({ name: x.name, count: x.count, hours: Math.round(x.hours * 10) / 10, mean: x.scored ? x.scoreSum / x.scored : 0 }))
    .sort((a, b) => b.count - a.count || b.hours - a.hours || a.name.localeCompare(b.name));

  const scores = {};
  for (const e of scored) { const k = Math.round(e.score / 10) * 10 || 10; scores[k] = (scores[k] || 0) + 1; }

  const years = {};
  for (const e of seen) { const y = e.media && e.media.year; if (y) years[y] = (years[y] || 0) + 1; }

  // Plateformes : celle choisie dans l'entrée, sinon rien (un jeu sort souvent sur 5 plateformes)
  const platforms = countBy(seen, e => [e.platform]).slice(0, 10);
  const developers = countBy(seen, e => [(e.media && e.media.developer) || '']).slice(0, 8);

  // Jeux terminés par mois (12 derniers mois)
  const months = [];
  const d = new Date(now);
  for (let i = 11; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    months.push({ key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, count: 0 });
  }
  for (const e of all) {
    if (!DONE.includes(e.status) || !e.completedAt) continue;
    const m = months.find(x => x.key === String(e.completedAt).slice(0, 7));
    if (m) m.count++;
  }

  return {
    total: seen.length,
    planned: byStatus.PLANNING,
    hours,
    days: Math.round((hours / 24) * 10) / 10,
    meanScore: Math.round(mean * 10) / 10,
    scoredCount: scored.length,
    completed: byStatus.COMPLETED + byStatus.MASTERED,
    mastered: byStatus.MASTERED,
    byStatus,
    genres,
    scores,
    years,
    platforms,
    developers,
    months,
    favourites: all.filter(e => e.favourite).sort((a, b) => (b.score || 0) - (a.score || 0) || (b.updatedAt || 0) - (a.updatedAt || 0)),
  };
}

module.exports = { STATUSES, STATUS_LABEL, DONE, applyUpdate, describe, formatScore, formatHours, scoreSteps, milestones, stats, today, roundHours };
// dans la page : gardé à part (d'autres scripts réutilisent `module.exports`)
if (typeof window !== 'undefined') window.GameRateList = module.exports;
