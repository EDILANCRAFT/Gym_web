import { db } from './db.js';
import { vault } from './vault.js';
import { downloadCatalog, CATEGORIES, downloadFedb, downloadEdb, mergeSources, nameTokens, nameToEs, isEnglishText, isEnglishName, muscleFix, equipFix } from './wger.js';
import { GUIDE, STRETCH_GUIDE, ZONES, ZONE_LABEL } from './guia.js';

/* ---------- utilidades ---------- */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const h = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const num = (v) => {
  if (v === '' || v === null || v === undefined) return NaN;
  return Number(String(v).replace(',', '.'));
};
const fmtNum = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });
const fmtMonth = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' });
const fmtDay = new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtLong = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });

function relDate(iso) {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (days === 0) return 'hoy';
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} días`;
  return fmtDay.format(d);
}

function fmtDur(sec) {
  sec = Math.max(0, Math.floor(sec));
  const hh = Math.floor(sec / 3600);
  const mm = Math.floor((sec % 3600) / 60);
  const ss = sec % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
}

const minutes = (sec) => `${Math.max(1, Math.round(sec / 60))} min`;
const catColor = (cat) => CATEGORIES[cat] || CATEGORIES.Otros;

// Imagen de un ejercicio: tu foto si la pusiste, si no la de wger y, si wger
// no tiene, la de Free Exercise DB.
const imgOf = (e) => (e && (e.userImage || e.image || (e.altImages && e.altImages[0]) || e.gif)) || '';

function thumb(e, cls = '') {
  const cat = e ? e.category : 'Otros';
  const name = e ? e.name : '?';
  const src = imgOf(e);
  const body = !src && e && e.id ? exerciseBody(e, { mini: true }) : '';
  if (body) return `<span class="tile body-tile ${cls}" aria-hidden="true">${body}</span>`;
  return `<span class="tile ${cls}${src ? ' has-img' : ''}" style="--cat:${catColor(cat)}" aria-hidden="true">${h(name.charAt(0))}${
    src ? `<img src="${h(src)}" alt="" loading="lazy" decoding="async">` : ''
  }</span>`;
}

// Pide las imágenes para que el service worker las guarde y se vean sin internet.
function cacheImages(exIds) {
  for (const id of exIds) {
    const e = state.exMap.get(id);
    for (const src of [e?.image, ...(e?.altImages || []), e?.gif]) {
      if (src) fetch(src, { mode: 'no-cors' }).catch(() => {});
    }
  }
}

/* ---------- estado ---------- */

const DEFAULT_SETTINGS = { unit: 'kg', rest: 120, theme: 'dark', alarm: 'both', restV2: true, splash: true, greet: '', bg: 'medium', bgAlarm: 'soft', bgAlarmV2: true };

// La bienvenida y el fondo son fijos: siempre los originales de la app.
function fixedLook(st) {
  // La alarma en segundo plano ahora no pausa la música por defecto.
  if (!st.bgAlarmV2) {
    st.bgAlarm = 'soft';
    st.bgAlarmV2 = true;
  }
  delete st.bgImg;
  delete st.splashImg;
  st.bg = 'medium';
  st.splash = true;
  return st;
}

// Imagen de la bienvenida: la tuya si la cambiaste; si no, la original.
const SPLASH_DEFAULT = 'icons/carga.jpg';
const splashImg = () => state.settings.splashImg || SPLASH_DEFAULT;
function syncSplashPrefs() {
  try {
    localStorage.setItem('serie-splash', state.settings.splash === false ? 'off' : 'on');
    localStorage.setItem('serie-greet', state.settings.greet || '');
    if (state.settings.splashImg) localStorage.setItem('serie-splash-img', state.settings.splashImg);
    else localStorage.removeItem('serie-splash-img');
  } catch {}
}

// Fondo de la app: imagen original o la tuya, con su intensidad.
const BG_OPACITY = { soft: 0.12, medium: 0.2, strong: 0.32 };
const BG_OPACITY_DARK = { soft: 0.32, medium: 0.5, strong: 0.75 }; // la imagen original es oscura
function bgOpacity(level) {
  const root = document.documentElement;
  const dark = root.dataset.theme === 'dark' || (!root.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const table = dark && !state.settings.bgImg ? BG_OPACITY_DARK : BG_OPACITY;
  return table[level] ?? 0;
}
function applyAppBg() {
  const root = document.documentElement;
  root.dataset.bg = state.settings.bg || 'medium';
  if (state.settings.bgImg) root.style.setProperty('--app-bg-img', `url("${state.settings.bgImg}")`);
  else root.style.removeProperty('--app-bg-img');
  root.toggleAttribute('data-bg-custom', !!state.settings.bgImg);
  try {
    localStorage.setItem('serie-bg', root.dataset.bg);
  } catch {}
}

// Tema: oscuro por defecto. «system» sigue el modo del celular.
function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  let meta = document.querySelector('meta[name="theme-color"]:not([media])');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = dark ? '#10151C' : '#EDF0F3';
  try {
    localStorage.setItem('serie-theme', theme);
  } catch {}
}

const state = {
  view: 'train',
  exercises: [],
  exMap: new Map(),
  routines: [],
  sessions: [],
  settings: { ...DEFAULT_SETTINGS },
  active: null,
  catalogMeta: null,
  editing: null,
  query: '',
  catFilter: '',
  eqFilter: '',
  imgOnly: false,
  period: '30',
  wPeriod: '90',
  weights: [],
  listLimit: 50,
  pick: null,
  downloading: null,
  routineOpen: {}, // rutinas abiertas o cerradas en Entrenar (solo mientras la app está abierta)
};

function setExercises(list) {
  for (const e of list) e._s = norm(`${e.name} ${e.nameEn || ''} ${(e.muscles || []).join(' ')}`);
  list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  state.exercises = list;
  state.exMap = new Map(list.map((e) => [e.id, e]));
}

const exCat = (id) => state.exMap.get(id)?.category || 'Otros';
const itemName = (it) => state.exMap.get(it.exId)?.name || it.name || 'Ejercicio';

/* ---------- inicio ---------- */

async function init() {
  const [exercises, routines, sessions, settings, active, meta] = await Promise.all([
    db.all('exercises'),
    db.all('routines'),
    db.all('sessions'),
    db.get('kv', 'settings'),
    db.get('kv', 'active'),
    db.get('kv', 'catalogMeta'),
  ]);
  setExercises(exercises);
  await spanishCatalogOnce();
  await loadedHyperOnce(active);
  state.routines = routines;
  state.weights = ((await db.all('weights')) || []).sort((a, b) => a.date.localeCompare(b.date));
  state.sessions = sessions.sort((a, b) => b.date.localeCompare(a.date));
  state.settings = fixedLook({ ...DEFAULT_SETTINGS, ...(settings || {}) });
  syncSplashPrefs();
  if (settings && !settings.restV2) {
    // El descanso por defecto pasó de 1:30 a 2:00.
    state.settings.rest = 120;
    state.settings.restV2 = true;
    await db.put('kv', state.settings, 'settings');
  }
  applyTheme(state.settings.theme);
  applyAppBg();
  state.active = active || null;
  state.catalogMeta = meta || null;

  history.replaceState({ view: 'train', d: 0 }, '');
  bindEvents();
  render();
  if (state.active) startTicker();

  // Con internet, las instrucciones en inglés de tus rutinas se traducen en segundo plano.
  setTimeout(translateInBackground, 4000);
  window.addEventListener('online', () => setTimeout(translateInBackground, 2000));

  // Sincronización cifrada entre dispositivos (solo si la activaste en Ajustes).
  db.onChange = () => vault.schedule();
  vault.start({ db, onApplied: reloadData, onStatus: syncStatus, choose: chooseData });

  if ('serviceWorker' in navigator) {
    // En la APK los archivos de la app ya están en el celular: el service worker
    // solo guarda las imágenes de los ejercicios para verlas sin internet.
    const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    navigator.serviceWorker.register(native ? './sw.js?native=1' : './sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'gym-skip-rest' && restEnd) {
        stopRest();
        toast('Descanso omitido desde la notificación.');
      }
    });
  }
}

/* ---------- render principal ---------- */

const VIEWS = {
  train: () => (state.active ? renderWorkout() : renderTrain()),
  routine: renderRoutineEdit,
  catalog: renderCatalog,
  history: renderHistory,
  weight: renderWeight,
  settings: renderSettings,
};

function render() {
  $('#main').innerHTML = VIEWS[state.view]();
  const tab = state.view === 'routine' ? 'train' : state.view;
  $$('.nav-btn').forEach((b) => {
    if (b.dataset.view === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  $('.nav-btn[data-view="train"] .nav-label').textContent = state.active ? 'Entrenando' : 'Entrenar';
  $('.nav-btn[data-view="train"]').classList.toggle('live', !!state.active);
  if (state.view === 'settings') {
    updatePersistStatus();
    updateSyncBox();
  }
}

/* ---------- navegación y botón atrás ----------
   Cada pantalla y cada ventana abierta deja una entrada en el historial del
   navegador. Así el gesto o botón atrás de Android cierra primero la ventana,
   luego vuelve a la pantalla anterior y, desde Entrenar, sale de la app.
   Entrenar es la raíz; Ejercicios, Historial, Ajustes y el editor de rutinas
   quedan un nivel por encima, de modo que atrás siempre lleva a Entrenar. */

let popWaiters = [];
const depth = () => (history.state && history.state.d) || 0;

// Retrocede una entrada y espera a que el navegador termine de hacerlo.
function popEntry() {
  return new Promise((resolve) => {
    popWaiters.push(resolve);
    history.back();
  });
}

function pushLayer(kind) {
  history.pushState({ [kind]: true, view: state.view, d: depth() + 1 }, '');
}

function go(view) {
  if (view === state.view) {
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (view === 'train' && depth() > 0) {
    history.go(-depth()); // el evento popstate dibuja Entrenar
    return;
  }
  if (state.view === 'train' || view === 'routine') history.pushState({ view, d: depth() + 1 }, '');
  else history.replaceState({ view, d: depth() }, '');
  state.view = view;
  render();
  window.scrollTo(0, 0);
}

function onPopState(ev) {
  // Retroceso pedido por la propia app (al cerrar una ventana): solo avisar.
  if (popWaiters.length) {
    const waiters = popWaiters;
    popWaiters = [];
    waiters.forEach((fn) => fn());
    return;
  }
  const ask = $('#ask');
  const dlg = $('#sheet');
  if (ask.open) {
    ask.close('cancel');
  } else if (dlg.open) {
    dlg.close();
  } else {
    const view = (ev.state && ev.state.view) || 'train';
    if (view !== state.view) {
      if (state.view === 'routine') state.editing = null;
      state.view = view;
      render();
      window.scrollTo(0, 0);
    }
  }
}

const backButton = (label = 'Volver') =>
  `<button class="icon-btn back-btn" data-action="back" aria-label="${label}">${ICON.back}</button>`;

/* ---------- Entrenar: lista de rutinas ---------- */

function catalogPrompt() {
  const d = state.downloading;
  const label = d ? (d.total ? `Descargando ${d.done} de ${d.total}…` : 'Conectando con wger…') : 'Descargar ejercicios';
  return `
    <div class="card prompt">
      <h2>Primero, descarga el catálogo</h2>
      <p>Son más de 2.500 ejercicios de wger, ExerciseDB y Free Exercise DB. Se descargan una sola vez (unos 3 MB) y quedan guardados para usarlos sin internet en el gym.</p>
      <button class="btn primary" data-action="download" ${d ? 'disabled' : ''}>${label}</button>
    </div>`;
}

function dominantCat(items) {
  const count = {};
  for (const it of items) {
    const c = exCat(it.exId);
    count[c] = (count[c] || 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Otros';
}

function routineCard(r, isNext = false) {
  const last = state.sessions.find((s) => s.routineId === r.id);
  const names = r.items.map(itemName);
  // La rutina que toca hoy se ve abierta; las demás solo con su nombre (tócalas para abrirlas).
  const open = state.routineOpen[r.id] ?? isNext;
  const fold = (up) => `
        <button class="routine-fold" data-action="toggle-routine" data-id="${r.id}" aria-expanded="${up}">
          <h2>${h(r.name)}</h2><span class="fold-chev" aria-hidden="true">${up ? ICON.up : ICON.down}</span>
        </button>`;
  if (!open) {
    return `
    <article class="card routine folded ${isNext ? 'next' : ''}" style="--cat:${catColor(dominantCat(r.items))}">
      ${isNext ? '<span class="pill">Te toca hoy</span>' : ''}${fold(false)}
    </article>`;
  }
  return `
    <article class="card routine ${isNext ? 'next' : ''}" style="--cat:${catColor(dominantCat(r.items))}">
      <div class="routine-body">
        ${isNext ? '<span class="pill">Te toca hoy</span>' : ''}${fold(true)}
        <p class="muted">${r.items.length} ${r.items.length === 1 ? 'ejercicio' : 'ejercicios'}${last ? `, la hiciste ${relDate(last.date)}` : ''}</p>
        ${names.length ? `<p class="routine-ex">${h(names.slice(0, 4).join(', '))}${names.length > 4 ? '…' : ''}</p>` : ''}
      </div>
      <div class="routine-actions">
        <button class="btn ${isNext ? 'primary' : ''}" data-action="start-routine" data-id="${r.id}" ${r.items.length ? '' : 'disabled'}>Empezar</button>
        <button class="btn ghost" data-action="edit-routine" data-id="${r.id}">Editar</button>
      </div>
    </article>`;
}

function renderTrain() {
  const weekAgo = Date.now() - 7 * 86400000;
  const thisWeek = state.sessions.filter((s) => new Date(s.date).getTime() >= weekAgo).length;
  return `
    <section class="view">
      <header class="view-head">
        <h1>Entrenar</h1>
        ${(() => {
          if (!state.sessions.length) return '';
          const rs = restStats(7);
          const rest = rs ? rs.restDays : 0;
          const now = restNow();
          return `<p class="muted">${thisWeek} ${thisWeek === 1 ? 'entrenamiento' : 'entrenamientos'} y ${rest} ${rest === 1 ? 'día' : 'días'} de descanso en los últimos 7 días</p>${
            now && ((now.kind === 'train' && now.n >= 6) || (now.kind === 'rest' && now.n >= 3)) ? `<p class="rest-now small ${now.kind === 'train' ? 'warn' : ''}">${h(restAdvice(now))}</p>` : ''
          }`;
        })()}
      </header>
      ${state.exercises.length ? '' : catalogPrompt()}
      ${state.routines.length ? '' : planCard()}
      <div class="stack">
        ${(() => {
          const next = nextRoutine();
          if (!next) return '';
          return [next, ...state.routines.filter((r) => r !== next)].map((r) => routineCard(r, r === next)).join('');
        })()}
      </div>
      <div class="actions">
        <button class="btn primary" data-action="new-routine">Nueva rutina</button>
        <button class="btn" data-action="start-free">Entrenar sin rutina</button>
      </div>
    </section>`;
}

/* ---------- tu plan de 6 días ---------- */

// [nombre en español, grupo, músculos principales, secundarios, equipo, series, repeticiones, nombres a buscar en wger]
const EX = {
  pressBancaMancuernas: ['Press de banca con mancuernas', 'Pecho', ['Pecho'], ['Tríceps', 'Hombros'], 'Mancuernas', 4, '8-10', ['dumbbell bench press', 'bench press dumbbell', 'dumbbell press']],
  pressInclinadoMancuernas: ['Press inclinado con mancuernas', 'Pecho', ['Pecho'], ['Hombros', 'Tríceps'], 'Mancuernas', 3, '8-10', ['dumbbell incline bench press', 'incline dumbbell press', 'incline dumbbell bench press', 'incline bench press dumbbell']],
  pressDeclinadoMancuernas: ['Press declinado con mancuernas', 'Pecho', ['Pecho'], ['Tríceps'], 'Mancuernas', 3, '10-12', ['dumbbell decline bench press', 'decline dumbbell bench press', 'decline dumbbell press', 'decline bench press dumbbell']],
  pressMilitar: ['Press de hombros (máquina o mancuernas)', 'Hombros', ['Hombros'], ['Tríceps'], 'Mancuernas', 4, '8-10', ['dumbbell seated shoulder press', 'dumbbell shoulder press', 'seated dumbbell press', 'shoulder press, dumbbells', 'lever shoulder press', 'machine shoulder press', 'lever seated shoulder press', 'smith shoulder press']],
  lateralesPolea: ['Elevaciones laterales en polea', 'Hombros', ['Hombros'], [], 'Polea', 3, '12-15', ['cable lateral raise', 'cable one arm lateral raise', 'one arm cable lateral raise', 'cable seated lateral raise', 'lateral raise cable']],
  aperturaInversa: ['Apertura inversa en máquina', 'Hombros', ['Hombros'], ['Trapecio'], 'Máquina', 3, '12-15', ['lever seated reverse fly', 'reverse machine flyes', 'reverse pec deck', 'rear delt machine fly', 'lever reverse fly', 'machine reverse fly']],
  facePull: ['Face pull', 'Hombros', ['Hombros'], ['Trapecio'], 'Polea', 3, '12-15', ['face pull', 'face pulls', 'cable face pull', 'cable rear delt row with rope']],
  francesTrasNuca: ['Extensión de tríceps tras nuca en polea con cuerda', 'Brazos', ['Tríceps'], [], 'Polea', 3, '10-12', ['cable rope overhead triceps extension', 'cable overhead triceps extension', 'rope overhead triceps extension', 'overhead cable triceps extension', 'cable overhead extension with rope']],
  extTricepsPolea: ['Extensión de tríceps en polea', 'Brazos', ['Tríceps'], [], 'Polea', 3, '10-12', ['cable pushdown', 'triceps pushdown', 'tricep pushdown', 'cable triceps pushdown', 'pushdown']],
  jalonNeutro: ['Jalón al pecho con agarre neutro', 'Espalda', ['Dorsales'], ['Bíceps'], 'Polea', 4, '8-10', ['neutral grip lat pulldown', 'cable neutral grip lat pulldown', 'v-bar pulldown', 'close-grip front lat pulldown', 'cable close grip front lat pulldown', 'close grip lat pulldown']],
  remo: ['Remo sentado en polea con cuerda (agarre cerrado)', 'Espalda', ['Dorsales'], ['Trapecio', 'Bíceps'], 'Polea', 4, '10-12', ['cable rope seated row', 'cable seated row', 'seated cable rows', 'cable low seated row', 'cable close grip seated row', 'seated cable row']],
  hiperextension: ['Hiperextensión lumbar', 'Espalda', ['Espalda baja'], ['Glúteos', 'Isquiotibiales'], 'Peso corporal', 3, '12-15', ['hyperextensions back extensions', 'hyperextension', 'hyperextensions', 'back extension', '45 degree hyperextension']],
  curlInclinado: ['Curl inclinado con mancuernas', 'Brazos', ['Bíceps'], [], 'Mancuernas', 3, '10-12', ['dumbbell incline curl', 'incline dumbbell curl', 'alternate incline dumbbell curl', 'incline dumbbell curls', 'dumbbell seated incline curl']],
  curlPolea: ['Curl de bíceps en polea', 'Brazos', ['Bíceps'], [], 'Polea', 3, '10-12', ['cable curl', 'cable biceps curl', 'standing biceps cable curl', 'cable standing biceps curl', 'cable bicep curl']],
  hackSquat: ['Hack squat', 'Piernas', ['Cuádriceps'], ['Glúteos'], 'Máquina', 4, '8-10', ['hack squat', 'sled hack squat', 'lever hack squat', 'machine hack squat']],
  prensaVertical: ['Prensa vertical', 'Piernas', ['Cuádriceps'], ['Glúteos'], 'Máquina', 3, '10-12', ['vertical leg press', 'lever vertical leg press', 'sled vertical leg press']],
  legExtension: ['Leg extension', 'Piernas', ['Cuádriceps'], [], 'Máquina', 3, '12-15', ['leg extensions', 'leg extension', 'lever leg extension']],
  legCurlAcostado: ['Leg curl acostado', 'Piernas', ['Isquiotibiales'], [], 'Máquina', 3, '10-12', ['lying leg curls', 'lying leg curl', 'lever lying leg curl']],
  gemelos: ['Gemelos de pie', 'Pantorrillas', ['Gemelos'], [], 'Máquina', 4, '12-15', ['standing calf raises', 'lever standing calf raise', 'standing calf raise', 'calf raises']],
  dragonFlag: ['Dragon flag', 'Abdomen', ['Abdomen'], ['Oblicuos'], 'Peso corporal', 3, '6-8', ['dragon flag', 'dragon flags']],
  crunchLateral: ['Crunch lateral', 'Abdomen', ['Oblicuos'], ['Abdomen'], 'Peso corporal', 3, '15-20', ['oblique crunches', 'oblique crunch', 'side crunch', 'oblique crunches on the floor', 'side bridge crunch']],
};

// Tu plan de 6 días: [nombre de la rutina, ejercicios en orden].
const MY_PLAN = [
  ['Día 1: Pecho, tríceps y hombro', [EX.pressBancaMancuernas, EX.pressInclinadoMancuernas, EX.pressDeclinadoMancuernas, EX.francesTrasNuca, EX.extTricepsPolea, EX.pressMilitar, EX.lateralesPolea, EX.aperturaInversa]],
  ['Día 2: Espalda y bíceps', [EX.jalonNeutro, EX.remo, EX.hiperextension, EX.curlInclinado, EX.curlPolea]],
  ['Día 3: Piernas y abdomen', [EX.hackSquat, EX.prensaVertical, EX.legExtension, EX.legCurlAcostado, EX.gemelos, EX.dragonFlag, EX.crunchLateral]],
  ['Día 4: Pecho y espalda', [EX.pressBancaMancuernas, EX.pressInclinadoMancuernas, EX.pressDeclinadoMancuernas, EX.jalonNeutro, EX.remo, EX.hiperextension]],
  ['Día 5: Bíceps, tríceps y hombro', [EX.curlInclinado, EX.curlPolea, EX.francesTrasNuca, EX.extTricepsPolea, EX.pressMilitar, EX.lateralesPolea, EX.aperturaInversa, EX.facePull]],
  ['Día 6: Piernas y abdomen', [EX.hackSquat, EX.prensaVertical, EX.legExtension, EX.legCurlAcostado, EX.gemelos, EX.dragonFlag, EX.crunchLateral]],
];

// Busca el ejercicio en tu catálogo por su nombre en español o en inglés (wger).
// Si no lo encuentra, lo crea como ejercicio propio para que el plan quede completo.
async function findOrCreateExercise(spec, created) {
  const [name, category, muscles, secondary, equipment, , , aliases] = spec;
  const want = new Set([name, ...aliases].map(norm));
  const exact = state.exercises.filter((e) => want.has(norm(e.name)) || (e.nameEn && want.has(norm(e.nameEn))));
  // Se prefiere una versión del ejercicio que tenga imagen.
  let found = exact.find(imgOf) || null;
  if (!found) {
    // Otra versión con imagen: contiene todas las palabras del nombre y usa el mismo equipo.
    let best = 0;
    for (const n of aliases) {
      const A = new Set(nameTokens(n));
      if (!A.size) continue;
      for (const e of state.exercises) {
        if (!imgOf(e) || !e.nameEn) continue;
        if (equipment !== 'Peso corporal' && e.equipment && e.equipment.length && !e.equipment.includes(equipment) && !e.equipment.includes('Otro')) continue;
        const B = new Set(nameTokens(e.nameEn));
        let inter = 0;
        for (const w of A) if (B.has(w)) inter++;
        if (inter < A.size) continue;
        const score = inter / (A.size + B.size - inter);
        if (score > best && score >= 0.5) {
          best = score;
          found = e;
        }
      }
    }
  }
  if (!found) found = exact[0] || null;
  if (found) {
    // Si wger solo lo tiene en inglés, se le pone el nombre en español del plan.
    if (found.nameEn && norm(found.name) === norm(found.nameEn)) {
      found.name = name;
      found.nameEsPlan = name;
      await saveExercise(found);
      setExercises([...state.exercises]);
    }
    return found.id;
  }
  if (created.has(norm(name))) return created.get(norm(name));
  const ex = {
    id: `c${Date.now()}${created.size}`,
    source: 'custom',
    name,
    nameEn: aliases[0] ? aliases[0].charAt(0).toUpperCase() + aliases[0].slice(1) : '',
    aliases,
    description: '',
    category,
    muscles,
    musclesSecondary: secondary,
    equipment: [equipment],
    image: '',
  };
  await db.put('exercises', ex);
  setExercises([...state.exercises, ex]);
  created.set(norm(name), ex.id);
  return ex.id;
}

async function createMyPlan() {
  const created = new Map();
  for (const [routineName, specs] of MY_PLAN) {
    const items = [];
    for (const spec of specs) {
      const exId = await findOrCreateExercise(spec, created);
      items.push({ exId, name: spec[0], sets: spec[5], reps: spec[6] });
    }
    const r = { name: routineName, createdAt: new Date().toISOString(), items };
    r.id = await db.put('routines', r);
    state.routines.push(r);
  }
  return created.size;
}

// La rutina que toca: la siguiente a la última que hiciste, en orden y volviendo al día 1.
function nextRoutine() {
  const list = state.routines;
  if (!list.length) return null;
  // Por id o, si recreaste el plan, por el nombre de la rutina.
  const dayOf = (n) => String(n || '').split(':')[0].trim(); // «Día 1», aunque cambie el resto del nombre
  const same = (r, s) => r.id === s.routineId || r.name === s.routineName || (/^Día \d/.test(r.name) && dayOf(r.name) === dayOf(s.routineName));
  const last = state.sessions.find((s) => list.some((r) => same(r, s)));
  if (!last) return list[0];
  const i = list.findIndex((r) => same(r, last));
  return list[(i + 1) % list.length];
}

function planCard() {
  return `
    <div class="card plan">
      <h2>Tu plan de ${MY_PLAN.length} días</h2>
      <ol class="plan-days">${MY_PLAN.map(([n, items]) => `<li><strong>${h(n.split(': ')[0])}</strong> ${h(n.split(': ')[1])} <span class="muted">(${items.length} ejercicios)</span></li>`).join('')}</ol>
      <p class="muted small">Crea las ${MY_PLAN.length} rutinas con ejercicios del catálogo. Luego puedes cambiar ejercicios, series y repeticiones en cada una.</p>
      <button class="btn primary" data-action="create-plan" ${state.exercises.length ? '' : 'disabled'}>Crear mis ${MY_PLAN.length} rutinas</button>
    </div>`;
}

/* ---------- editor de rutina ---------- */

function renderRoutineEdit() {
  const r = state.editing;
  return `
    <section class="view">
      <header class="view-head with-back">
        ${backButton('Volver sin guardar')}
        <h1>${r.id ? 'Editar rutina' : 'Nueva rutina'}</h1>
      </header>
      <label class="field">
        <span>Nombre</span>
        <input id="routine-name" value="${h(r.name)}" placeholder="Ej. Pierna pesada" maxlength="40" autocomplete="off">
      </label>
      <ol class="stack edit-list">
        ${r.items
          .map(
            (it, i) => `
          <li class="card edit-item" style="--cat:${catColor(exCat(it.exId))}">
            <div class="edit-top">
              <button class="edit-thumb" data-action="add-photo" data-id="${h(it.exId)}" aria-label="Poner tu foto a ${h(itemName(it))}">${thumb(
                state.exMap.get(it.exId) || { name: itemName(it), category: 'Otros' }
              )}<span class="cam" aria-hidden="true">${ICON.camera}</span></button>
              <strong>${h(itemName(it))}</strong>
              <div class="edit-move">
                <button class="icon-btn" data-action="move" data-i="${i}" data-d="-1" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>${ICON.up}</button>
                <button class="icon-btn" data-action="move" data-i="${i}" data-d="1" aria-label="Bajar" ${i === r.items.length - 1 ? 'disabled' : ''}>${ICON.down}</button>
                <button class="icon-btn" data-action="remove-item" data-i="${i}" aria-label="Quitar de la rutina">${ICON.x}</button>
              </div>
            </div>
            <div class="edit-targets">
              <label>Series <input type="number" inputmode="numeric" min="1" max="10" data-edit="sets" data-i="${i}" value="${h(it.sets)}"></label>
              <label>Repeticiones <input inputmode="text" data-edit="reps" data-i="${i}" value="${h(it.reps)}" placeholder="8-12" maxlength="7"></label>
            </div>
            <button class="alt-btn" data-action="edit-swap" data-i="${i}">${ICON.swap}Cambiar ejercicio</button>
          </li>`
          )
          .join('')}
      </ol>
      ${r.items.length ? '' : '<p class="empty">Añade los ejercicios en el orden en que los haces.</p>'}
      <div class="actions">
        <button class="btn" data-action="pick-for-routine">Añadir ejercicios</button>
        <button class="btn primary" data-action="save-routine">Guardar rutina</button>
      </div>
      ${r.id ? '<button class="btn wide dup-btn" data-action="duplicate-routine">Duplicar rutina</button>' : ''}
      ${r.id ? '<button class="btn link danger" data-action="delete-routine">Eliminar rutina</button>' : ''}
    </section>`;
}

function newRoutine(items = []) {
  state.editing = { name: '', items, createdAt: new Date().toISOString() };
  go('routine');
}

const toItem = (exId) => ({ exId, name: state.exMap.get(exId)?.name || '', sets: 3, reps: '8-12' });

/* ---------- catálogo ---------- */

function filteredExercises() {
  const q = norm(state.query.trim());
  return state.exercises.filter(
    (e) =>
      (!state.catFilter || e.category === state.catFilter) &&
      (!state.eqFilter || (e.equipment || []).includes(state.eqFilter)) &&
      (!state.imgOnly || imgOf(e)) &&
      (!q || e._s.includes(q))
  );
}

function filtersHTML() {
  const cats = Object.keys(CATEGORIES).filter((c) => state.exercises.some((e) => e.category === c));
  const eqs = [...new Set(state.exercises.flatMap((e) => e.equipment || []))].sort((a, b) => a.localeCompare(b, 'es'));
  return `
    <div class="filters">
      <input type="search" class="q-input" placeholder="Buscar por nombre o músculo" value="${h(state.query)}" aria-label="Buscar ejercicio" autocomplete="off">
      <div class="chips" role="group" aria-label="Grupo muscular">
        ${cats
          .map(
            (c) =>
              `<button class="chip" style="--cat:${catColor(c)}" data-action="cat" data-cat="${h(c)}" aria-pressed="${state.catFilter === c}">${h(c)}</button>`
          )
          .join('')}
      </div>
      <div class="filter-row">
      <select class="eq-select" aria-label="Equipo">
        <option value="">Cualquier equipo</option>
        ${eqs.map((e) => `<option ${state.eqFilter === e ? 'selected' : ''}>${h(e)}</option>`).join('')}
      </select>
      <button class="chip img-chip" data-action="img-only" aria-pressed="${state.imgOnly}">Con imagen</button>
      </div>
    </div>`;
}

function resultsHTML(mode) {
  const list = filteredExercises();
  const shown = list.slice(0, state.listLimit);
  const picking = mode === 'pick';
  return `
    ${list.length ? `<p class="muted small count">${list.length} ${list.length === 1 ? 'ejercicio' : 'ejercicios'}</p>` : ''}
    <ul class="ex-list">
      ${shown
        .map(
          (e) => `
        <li>
          <button class="ex-row" data-action="${picking ? 'toggle-pick' : 'open-ex'}" data-id="${h(e.id)}" ${
            picking ? `aria-pressed="${state.pick.selected.has(e.id)}"` : ''
          }>
            ${thumb(e)}
            <span class="ex-text">
              <span class="ex-name">${h(e.name)}</span>
              <span class="ex-meta">${h([...new Set([e.category, (e.muscles || [])[0], (e.equipment || [])[0]].filter(Boolean))].join(', '))}</span>
            </span>
            ${picking ? '<span class="check" aria-hidden="true"></span>' : ''}
          </button>
        </li>`
        )
        .join('')}
    </ul>
    ${list.length > shown.length ? `<button class="btn ghost wide" data-action="more">Mostrar ${Math.min(50, list.length - shown.length)} más</button>` : ''}
    ${list.length ? '' : '<p class="empty">Ningún ejercicio coincide. Prueba con otra palabra o quita los filtros.</p>'}`;
}

function refreshResults() {
  $$('[data-results]').forEach((el) => (el.innerHTML = resultsHTML(el.dataset.results)));
  $$('[data-action="cat"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === state.catFilter)));
  $$('[data-action="img-only"]').forEach((b) => b.setAttribute('aria-pressed', String(state.imgOnly)));
}

function renderCatalog() {
  if (!state.exercises.length) {
    return `<section class="view"><header class="view-head with-back">${backButton()}<h1>Ejercicios</h1></header>${catalogPrompt()}</section>`;
  }
  return `
    <section class="view">
      <header class="view-head with-back">${backButton()}<h1>Ejercicios</h1></header>
      ${filtersHTML()}
      <div data-results="browse">${resultsHTML('browse')}</div>
    </section>`;
}

/* ---------- historial de un ejercicio ---------- */

function exerciseHistory(exId) {
  const out = [];
  for (const s of state.sessions) {
    const entry = s.entries.find((e) => e.exId === exId && !e.kind);
    if (!entry || !entry.sets.length) continue;
    const best = Math.max(...entry.sets.map((x) => num(x.w) || 0));
    out.push({ date: s.date, sets: entry.sets, best });
  }
  return out; // del más reciente al más antiguo
}

const setsText = (sets, kind) => {
  if (kind === 'stretch') return `${sets.length} × ${sets[0]?.secs || 30} s`;
  if (kind === 'cardio') return `${fmtNum.format(sets.reduce((n, x) => n + (num(x.min) || 0), 0))} min`;
  if (kind === 'intervals') return `${sets.length} ${sets.length === 1 ? 'ronda' : 'rondas'} de 30 s + 60 s`;
  if (sets.length && sets.every((x) => !num(x.w))) return `${sets.map((x) => x.r).join(', ')} reps`;
  return sets.map((x) => (num(x.w) ? `${fmtNum.format(num(x.w))} × ${x.r}` : `${x.r} reps`)).join(', ');
};

/* ---------- ejercicios sin peso ----------
   Los de peso corporal (dragon flag, crunch, plancha, dominadas…) solo registran
   repeticiones. Se detecta por el equipo y el nombre, y se puede cambiar a mano
   en cada ejercicio (por ejemplo, si haces hiperextensiones con un disco). */
const LOAD_EQUIP = ['Mancuernas', 'Barra', 'Barra Z', 'Polea', 'Máquina', 'Kettlebell', 'Banda elástica', 'Máquina asistida', 'Disco'];
const BW_NAME = /dragon|crunch|plancha|plank|flexion|push.?up|dominad|pull.?up|chin.?up|fondos|dips?\b|burpee|abdominal|sit.?up|elevaci[oó]n(es)? de (piernas|rodillas)|leg raise|puente de gl|mountain|escalador|rueda abdominal|ab wheel|bicicleta abdominal|v.?up|tijeras|superman/i;
// Se hacen con peso aunque el catálogo diga «peso corporal» (por ejemplo, la hiperextensión con disco).
const LOADED_NAME = /hiperext|hyperext|back extension|extensi[oó]n lumbar/i;

// Guarda si el ejercicio lleva peso o solo repeticiones, y ajusta el entrenamiento en curso.
async function setLoadMode(exId, bw, name = '') {
  const e = state.exMap.get(exId);
  if (e) {
    e.load = bw ? 'bw' : 'weight';
    await saveExercise(e);
  }
  if (state.active) {
    for (const en of state.active.entries) {
      if (en.exId !== exId) continue;
      for (const x of en.sets) if (!x.done) {
        x.w = bw ? 0 : '';
        x.wAuto = false;
      }
    }
    saveActive();
  }
  render();
  toast(bw ? `${name}: solo se registran repeticiones.` : `${name}: vuelve a registrar peso.`);
}

function isBodyweight(exId, name = '') {
  const e = state.exMap.get(exId) || {};
  if (e.load === 'bw') return true;
  if (e.load === 'weight') return false;
  const eq = e.equipment || [];
  if (LOADED_NAME.test(`${e.nameEsPlan || ''} ${e.name || ''} ${e.nameEn || ''} ${name}`)) return false;
  if (eq.some((q) => LOAD_EQUIP.includes(q))) return false;
  if (eq.includes('Peso corporal')) return true;
  return BW_NAME.test(norm(e.name || name)) || BW_NAME.test(e.name || name);
}

function sparkline(values) {
  if (values.length < 2) return '';
  const W = 160;
  const H = 44;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (W - 8) + 4, H - 6 - ((v - min) / span) * (H - 12)]);
  const last = pts[pts.length - 1];
  return `
    <svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución del mejor peso en las últimas ${values.length} sesiones">
      <polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4" fill="currentColor"/>
    </svg>`;
}

/* ---------- análisis de progreso y sugerencia de peso ----------
   Doble progresión: dentro de tu rango de repeticiones (por ejemplo 8-12)
   primero subes reps con el mismo peso; cuando llegas al tope en todas las
   series, subes el peso el escalón más pequeño de ese equipo y vuelves a la
   parte baja del rango. Además se revisa: la tendencia del 1RM estimado,
   estancamientos, bajones, cuánta caída de reps hay entre series y cuánto
   tiempo pasó desde la última vez. */

function repRange(exId, hint) {
  let src = hint;
  if (!src) {
    for (const s of state.sessions) {
      const e = s.entries.find((x) => x.exId === exId && x.reps);
      if (e) {
        src = e.reps;
        break;
      }
    }
  }
  if (!src) src = state.routines.flatMap((r) => r.items || []).find((i) => i.exId === exId && i.reps)?.reps;
  const m = String(src || '').match(/(\d+)\s*(?:-|–|a)\s*(\d+)/);
  if (m) return [Math.min(+m[1], +m[2]), Math.max(+m[1], +m[2])];
  const one = String(src || '').match(/\d+/);
  if (one && +one[0] > 0) return [Math.max(1, +one[0] - 2), +one[0]];
  return [8, 12];
}

// El salto de peso más pequeño razonable para ese equipo.
function weightStep(exId) {
  const e = state.exMap.get(exId) || {};
  const eq = (e.equipment || []).join(' ');
  const lower = ['Piernas', 'Pantorrillas'].includes(e.category);
  const kg = /Mancuerna|Kettlebell/.test(eq) ? 2 : lower ? 5 : 2.5;
  if (state.settings.unit === 'lb') return kg >= 5 ? 10 : 5;
  return kg;
}

const roundTo = (x, step) => Math.max(step, Math.round(x / step) * step);
const fmtKg = (x) => `${fmtNum.format(Math.round(x * 100) / 100)} ${state.settings.unit}`;

function analyzeExercise(exId, hint) {
  const [lo, hi] = repRange(exId, hint);
  const unit = state.settings.unit;
  const S = exerciseHistory(exId)
    .map((x) => {
      const sets = x.sets.filter((z) => num(z.r) > 0);
      if (!sets.length) return null;
      const W = Math.max(...sets.map((z) => num(z.w) || 0));
      const top = sets.filter((z) => (num(z.w) || 0) === W).map((z) => num(z.r));
      return {
        date: x.date,
        W,
        top,
        reps: sets.map((z) => num(z.r)),
        e1: bestE1rm(sets),
        totalReps: sets.reduce((n, z) => n + num(z.r), 0),
        days: (Date.now() - new Date(x.date).getTime()) / 86400000,
      };
    })
    .filter(Boolean);
  if (!S.length) {
    return {
      status: 'new',
      label: 'Primera vez',
      headline: 'Encuentra tu peso de trabajo',
      why: `Elige un peso con el que llegues a ${lo}-${hi} repeticiones dejando 1 o 2 en reserva, con buena técnica.`,
      tips: [],
      range: [lo, hi],
    };
  }
  const L = S[0];
  const P = S[1];
  const bw = L.W === 0;
  const metric = (x) => (bw ? x.totalReps : x.e1); // sin peso, se mide por repeticiones
  const step = weightStep(exId);
  const res = { range: [lo, hi], last: L, sessions: S.length, tips: [], step };

  // Tendencia: la última sesión contra la de hace 3 a 6 semanas (o la más antigua).
  const ref = S.find((x) => x.days - L.days >= 21 && x.days - L.days <= 49) || (S.length >= 3 ? S[S.length - 1] : null);
  if (ref && metric(ref)) {
    res.trendPct = ((metric(L) - metric(ref)) / metric(ref)) * 100;
    res.trendWeeks = Math.max(1, Math.round((ref.days - L.days) / 7));
  }
  const recent = S.slice(0, 6);
  const bestIdx = recent.reduce((bi, x, i) => (metric(x) > metric(recent[bi]) * 1.005 ? i : bi), recent.length - 1);
  const bestAll = Math.max(...S.map(metric));
  const prevBest = S.length > 1 ? Math.max(...S.slice(1, 5).map(metric)) : 0;
  const isPR = S.length > 1 && metric(L) > Math.max(...S.slice(1).map(metric));
  const stalled = recent.length >= 4 && bestIdx >= 3; // 3 sesiones o más sin superar tu mejor marca
  const dropped = prevBest && metric(L) < prevBest * 0.93;
  const declining = S.length >= 3 && metric(S[0]) < metric(S[1]) && metric(S[1]) < metric(S[2]); // 3 sesiones bajando seguidas
  const droppedTwice = dropped && P && ((S[2] && metric(P) < Math.max(...S.slice(2, 6).map(metric)) * 0.95) || declining);
  res.e1 = L.e1;
  res.e1Best = Math.max(...S.map((x) => x.e1));
  res.isPR = isPR;

  res.label =
    S.length < 2 ? 'Pocos datos' : dropped || declining ? 'Bajando' : stalled ? 'Estancado' : isPR || (res.trendPct ?? 0) >= 1.5 ? 'Progresando' : 'Estable';
  res.tone = { 'Pocos datos': 'muted', Estancado: 'warn', Bajando: 'down', Progresando: 'up', Estable: 'muted' }[res.label];

  const allTop = L.top.every((r) => r >= hi);
  const firstLow = L.top[0] < lo;
  const prevW = P ? P.W : null;
  const justIncreased = prevW != null && L.W > prevW;

  if (L.days > 21) {
    const w = bw ? 0 : roundTo(L.W * 0.9, step);
    Object.assign(res, {
      status: 'back',
      headline: bw ? 'Vuelve con calma' : `Vuelve con ${fmtKg(w)}`,
      why: `Hace ${Math.round(L.days / 7)} semanas que no lo haces. ${bw ? 'Haz unas reps menos que la última vez' : `Empieza un 10 % por debajo de ${fmtKg(L.W)}`} y en 1 o 2 sesiones vuelves a tu nivel.`,
      suggestW: bw ? null : w,
      targetReps: L.reps.map(() => lo),
    });
  } else if (bw) {
    if (allTop) {
      Object.assign(res, {
        status: 'up',
        headline: 'Hazlo más difícil',
        why: `Llegaste a ${hi}+ reps en todas las series. Añade peso (un disco o una mancuerna), baja más lento (3 s) o haz una pausa abajo.`,
        targetReps: L.reps.map(() => lo),
      });
    } else {
      Object.assign(res, {
        status: 'reps',
        headline: 'Suma 1 rep por serie',
        why: `Hiciste ${L.reps.join(', ')}. Objetivo hoy: ${L.reps.map((r) => Math.min(hi, r + 1)).join(', ')}.`,
        targetReps: L.reps.map((r) => Math.min(hi, r + 1)),
      });
    }
  } else if (droppedTwice) {
    const w = roundTo(L.W * 0.9, step);
    Object.assign(res, {
      status: 'deload',
      headline: `Descarga: baja a ${fmtKg(w)}`,
      why: 'Tu rendimiento viene bajando varias sesiones seguidas: es señal de fatiga acumulada. Una semana más liviana y luego retomas el peso con más fuerza.',
      suggestW: w,
      targetReps: L.reps.map(() => hi),
    });
    res.tips.push('Revisa el sueño (7-9 h), comer suficiente proteína y no entrenar el mismo músculo dos días seguidos.');
  } else if (dropped) {
    Object.assign(res, {
      status: 'keep',
      headline: `Repite ${fmtKg(L.W)}`,
      why: `La última vez rendiste un ${Math.round((1 - metric(L) / prevBest) * 100)} % menos que tu nivel. Puede ser un mal día: repite el peso antes de subir.`,
      suggestW: L.W,
      targetReps: P ? P.reps.slice(0, L.reps.length) : L.reps,
    });
  } else if (stalled) {
    const w = roundTo(L.W * 0.9, step);
    Object.assign(res, {
      status: 'deload',
      headline: `Rompe el estancamiento: ${fmtKg(w)}`,
      why: `Llevas ${bestIdx} sesiones sin superar tu mejor marca. Baja un 10 %, haz ${hi} reps limpias y vuelve a subir: suele destrabar el progreso.`,
      suggestW: w,
      targetReps: L.reps.map(() => hi),
    });
    res.tips.push('Si tras la descarga sigues igual, cambia 3 o 4 semanas a un ejercicio alterno del mismo músculo.');
  } else if (allTop) {
    const w = roundTo(L.W + step, step);
    const jump = (w - L.W) / L.W;
    Object.assign(res, {
      status: 'up',
      headline: `Sube a ${fmtKg(w)}`,
      why: `Hiciste ${L.top.length} ${L.top.length === 1 ? 'serie' : 'series'} de ${hi}+ reps con ${fmtKg(L.W)}: ya dominas ese peso. Con el nuevo apunta a ${lo}-${Math.min(hi, lo + 2)} reps.`,
      suggestW: w,
      targetReps: L.reps.map(() => lo),
    });
    if (jump > 0.12) res.tips.push(`El salto es grande (+${Math.round(jump * 100)} %). Si no llegas a ${lo} reps, vuelve a ${fmtKg(L.W)} y haz ${hi + 2} reps antes de subir.`);
  } else if (firstLow) {
    Object.assign(res, {
      status: 'keep',
      headline: `Mantén ${fmtKg(L.W)}`,
      why: justIncreased
        ? `Acabas de subir el peso y aún no llegas a ${lo} reps. Es normal: mantenlo hasta hacer ${lo} en todas las series.`
        : `No llegaste a ${lo} reps en la primera serie. Mantén el peso y busca ${lo} en todas; si en 2 sesiones no lo logras, baja a ${fmtKg(roundTo(L.W - step, step))}.`,
      suggestW: L.W,
      targetReps: L.reps.map((r) => Math.max(lo, Math.min(hi, r + 1))),
    });
  } else {
    const target = L.reps.map((r) => Math.min(hi, r + 1));
    Object.assign(res, {
      status: 'reps',
      headline: `Mantén ${fmtKg(L.W)} y suma reps`,
      why: `Hiciste ${L.reps.join(', ')}. Objetivo hoy: ${target.join(', ')}. Cuando llegues a ${hi} en todas, toca subir.`,
      suggestW: L.W,
      targetReps: target,
    });
  }

  // Caída de repeticiones entre la primera y la última serie.
  const drop = L.reps[0] - L.reps[L.reps.length - 1];
  if (L.reps.length >= 3 && (drop >= 4 || L.reps[L.reps.length - 1] < L.reps[0] * 0.7)) {
    res.tips.push(`Tus reps caen mucho de la 1.ª a la última serie (${L.reps[0]} → ${L.reps[L.reps.length - 1]}). Descansa más (2:30-3 min) en este ejercicio.`);
  }
  if (L.days > 10 && L.days <= 21) res.tips.push(`Hace ${Math.round(L.days)} días que no lo haces: si hoy cuesta más de lo normal, repite el peso.`);
  if (isPR) res.tips.unshift('¡La última vez hiciste tu mejor marca en este ejercicio!');
  return res;
}

const COACH_IC = {
  up: '▲',
  reps: '+1',
  keep: '=',
  deload: '▼',
  back: '↺',
  new: '★',
};

function coachHTML(en, ei) {
  const a = analyzeExercise(en.exId, en.repsHint);
  const started = en.sets.some((x) => x.done);
  const canUse = a.suggestW != null && !started && !isBodyweight(en.exId, en.name) && !en.sets.every((x) => num(x.w) === a.suggestW);
  return `
    <div class="coach coach-${a.status}">
      <span class="coach-ic" aria-hidden="true">${COACH_IC[a.status] || '•'}</span>
      <div class="coach-txt">
        <b>${h(a.headline)}</b>
        <span class="small">${h(a.why)}</span>
        ${a.tips.length ? `<span class="small coach-tip">${h(a.tips[0])}</span>` : ''}
      </div>
      ${canUse ? `<button class="btn small" data-action="coach-apply" data-ei="${ei}">Usar</button>` : ''}
    </div>`;
}

function analysisHTML(exId) {
  const a = analyzeExercise(exId);
  if (a.status === 'new') return '';
  const unit = state.settings.unit;
  const trend =
    a.trendPct != null
      ? `<span class="delta ${a.trendPct > 0.5 ? 'up' : a.trendPct < -0.5 ? 'down' : 'same'}">${a.trendPct > 0.5 ? '▲' : a.trendPct < -0.5 ? '▼' : '='} ${fmtNum.format(Math.round(Math.abs(a.trendPct) * 10) / 10)} % en ${a.trendWeeks} ${a.trendWeeks === 1 ? 'semana' : 'semanas'}</span>`
      : '';
  return `
    <div class="analysis">
      <div class="an-head"><span class="status s-${a.tone}">${h(a.label)}</span>${trend}</div>
      <p class="an-title">${h(a.headline)}</p>
      <p class="small">${h(a.why)}</p>
      ${a.tips.length ? `<ul class="an-tips">${a.tips.map((t) => `<li>${h(t)}</li>`).join('')}</ul>` : ''}
      <div class="an-facts">
        ${a.e1 ? `<div><b>${fmtNum.format(Math.round(a.e1 * 2) / 2)}</b><span>1RM estimado (${unit})</span></div>` : ''}
        <div><b>${a.range[0]}-${a.range[1]}</b><span>tu rango de reps</span></div>
        <div><b>${a.sessions}</b><span>${a.sessions === 1 ? 'sesión' : 'sesiones'}</span></div>
      </div>
    </div>`;
}

function progressHTML(exId) {
  const hist = exerciseHistory(exId);
  if (!hist.length) return '<p class="muted">Todavía no lo has registrado en un entrenamiento.</p>';
  const unit = state.settings.unit;
  const best = Math.max(...hist.map((x) => x.best));
  const chrono = hist.slice(0, 12).reverse().map((x) => x.best);
  return `
    ${analysisHTML(exId)}
    <div class="progress">
      <div class="pr">
        ${best ? `<span class="big">${fmtNum.format(best)} <small>${unit}</small></span><span class="muted small">tu mejor peso</span>` : `<span class="big">${hist.length}</span><span class="muted small">sesiones</span>`}
        ${(() => {
          const v = Math.max(0, ...hist.map((x) => bestE1rm(x.sets)));
          return v ? `<span class="muted small">1RM estimado: ${fmtNum.format(Math.round(v * 2) / 2)} ${unit}</span>` : '';
        })()}
      </div>
      ${best ? sparkline(chrono) : ''}
    </div>
    <ul class="hist-mini">
      ${hist
        .slice(0, 5)
        .map((x) => `<li><span class="muted">${relDate(x.date)}</span> ${h(setsText(x.sets))}</li>`)
        .join('')}
    </ul>`;
}

/* ---------- hoja inferior (detalle, selector, etc.) ---------- */

function sheet(html, { tall = false } = {}) {
  const dlg = $('#sheet');
  dlg.classList.toggle('tall', tall);
  $('.sheet-body', dlg).innerHTML = html;
  if (!dlg.open) {
    dlg.showModal();
    pushLayer('sheet');
  }
  $('.sheet-body', dlg).scrollTop = 0;
}

// Cierra la hoja y espera a que se quite su entrada del historial.
function closeSheet() {
  const dlg = $('#sheet');
  if (!dlg.open) return Promise.resolve();
  const wait = history.state && history.state.sheet ? new Promise((r) => popWaiters.push(r)) : Promise.resolve();
  dlg.close();
  return wait;
}

function sheetHead(title) {
  return `<div class="sheet-head"><h2>${h(title)}</h2><button class="icon-btn" data-action="close-sheet" aria-label="Cerrar">${ICON.x}</button></div>`;
}

function exerciseImageHTML(e) {
  const anim = e.gif
    ? `<figure class="ex-figure"><img class="ex-img ex-gif" src="${h(e.gif)}" alt="Animación de ${h(e.name)}">
        <figcaption class="muted small">Animación de ExerciseDB.</figcaption></figure>`
    : '';
  if (e.userImage) {
    const mine = `<figure class="ex-figure"><img class="ex-img" src="${h(e.userImage)}" alt="Tu foto de ${h(e.name)}"><figcaption class="muted small">Tu foto</figcaption></figure>`;
    return mine + anim;
  }
  return anim + exerciseStillHTML(e, !!anim);
}

function exerciseStillHTML(e, hasAnim) {
  const own = e.userImage || e.image;
  if (own) {
    return `<figure class="ex-figure"><img class="ex-img" src="${h(own)}" alt="Demostración de ${h(e.name)}">${
      e.userImage ? '<figcaption class="muted small">Tu foto</figcaption>' : ''
    }</figure>`;
  }
  if (e.altImages && e.altImages.length) {
    const labels = ['Inicio', 'Final'];
    return `<figure class="ex-figure">
      <div class="alt-pair">${e.altImages
        .map((src, i) => `<div><img class="ex-img" src="${h(src)}" alt="${h(e.name)}: posición ${labels[i].toLowerCase()}"><span class="muted small">${labels[i]}</span></div>`)
        .join('')}</div>
      <figcaption class="muted small">Fotos de Free Exercise DB.</figcaption>
    </figure>`;
  }
  if (hasAnim) return '';
  const body = exerciseBody(e);
  if (body) {
    return `<figure class="ex-figure ex-body">${body}
      <figcaption class="muted small">Este ejercicio no tiene foto en las bases de datos. El dibujo muestra los músculos que trabaja (fuerte: principal, claro: secundario). Para ver el movimiento, usa los botones de abajo o añade tu foto.</figcaption>
    </figure>`;
  }
  return `<div class="ex-noimg" style="--cat:${catColor(e.category)}"><p>No encontramos imagen para este ejercicio. Búscalo en la web con los botones de abajo o añade una foto tuya.</p></div>`;
}

// Enlaces para ver el ejercicio en Google Imágenes y YouTube (se abren aparte).
function webSearchHTML(e) {
  const img = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(e.nameEn ? `${e.nameEn} exercise` : `${e.name} ejercicio`)}`;
  const vid = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${e.name} técnica ejercicio`)}`;
  return `<div class="web-search"><span class="muted small">Ver en la web:</span>
    <a class="btn small" href="${img}" target="_blank" rel="noopener">Imágenes</a>
    <a class="btn small" href="${vid}" target="_blank" rel="noopener">Videos</a></div>`;
}

function openExercise(id) {
  const e = state.exMap.get(id);
  if (!e) return;
  const facts = [
    ['Grupo', e.category],
    ['Músculos', (e.muscles || []).join(', ')],
    ['Secundarios', (e.musclesSecondary || []).join(', ')],
    ['Equipo', (e.equipment || []).join(', ') || 'Sin equipo'],
  ].filter(([, v]) => v);
  sheet(`
    ${sheetHead(e.name)}
    <div data-img-for="${h(e.id)}">${exerciseImageHTML(e)}</div>
    <div class="photo-actions">
      <button class="btn ghost small" data-action="add-photo" data-id="${h(id)}">${e.userImage ? 'Cambiar tu foto' : 'Añadir tu foto'}</button>
      ${e.userImage ? `<button class="btn ghost small" data-action="remove-photo" data-id="${h(id)}">Quitar tu foto</button>` : ''}
    </div>
    ${webSearchHTML(e)}
    <details class="desc" ${state.active ? 'open' : ''}><summary>Cómo se hace</summary><div class="desc-body">${zoneRowHTML(id, e.name)}${stepsHTML(id, e.name, 6)}</div></details>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${h(v)}</dd></div>`).join('')}</dl>
    <div class="load-row">
      <span><b>Registro:</b> ${isBodyweight(id, e.name) ? 'solo repeticiones (sin peso)' : 'peso y repeticiones'}</span>
      <button class="btn ghost small" data-action="ex-load" data-id="${h(id)}">${isBodyweight(id, e.name) ? 'Registrar peso' : 'Sin peso'}</button>
    </div>
    <h3>Tu progreso</h3>
    ${progressHTML(id)}
    ${state.active ? '' : `<div class="actions"><button class="btn primary wide" data-action="add-to-routine" data-id="${h(id)}">Añadir a una rutina</button></div>`}
  `);
}

function openPicker(title, onDone, opts = {}) {
  // El selector empieza sin filtros y, al cerrarse, deja los del catálogo como estaban.
  state.pick = { selected: new Set(), onDone, single: !!opts.single, saved: { query: state.query, catFilter: state.catFilter, eqFilter: state.eqFilter, imgOnly: state.imgOnly } };
  state.imgOnly = false;
  state.query = '';
  state.catFilter = '';
  state.eqFilter = '';
  state.listLimit = 50;
  if (!state.exercises.length) {
    sheet(`${sheetHead(title)}${catalogPrompt()}`);
    return;
  }
  sheet(
    `${sheetHead(title)}
     ${filtersHTML()}
     <div data-results="pick">${resultsHTML('pick')}</div>
     <div class="sheet-foot"><button class="btn primary wide" id="pick-done" data-action="pick-done" disabled>${opts.single ? 'Elige un ejercicio' : 'Elige ejercicios'}</button></div>`,
    { tall: true }
  );
}

function endPick() {
  if (!state.pick) return;
  Object.assign(state, state.pick.saved);
  state.listLimit = 50;
  state.pick = null;
}

function updatePickButton() {
  const n = state.pick.selected.size;
  const btn = $('#pick-done');
  if (!btn) return;
  btn.disabled = n === 0;
  if (state.pick.single) btn.textContent = n ? 'Cambiar por este' : 'Elige un ejercicio';
  else btn.textContent = n ? `Añadir ${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}` : 'Elige ejercicios';
}

/* ---------- entrenamiento en curso ---------- */

function lastEntryFor(exId) {
  for (const s of state.sessions) {
    const e = s.entries.find((x) => x.exId === exId && !x.kind);
    if (e && e.sets.length) return { date: s.date, sets: e.sets };
  }
  return null;
}

function makeEntry(exId, name, setsCount = 3, reps = '') {
  return {
    exId,
    name: name || state.exMap.get(exId)?.name || 'Ejercicio',
    target: reps ? `${setsCount} × ${reps}` : '',
    repsHint: reps,
    sets: Array.from({ length: Number(setsCount) || 3 }, () => ({ w: '', r: '', done: false })),
  };
}

/* ---------- ejercicios alternos ----------
   Para cuando la máquina está ocupada o no hay mancuernas: ejercicios que trabajan
   los mismos músculos, primero los que usan otro equipo y los que tienen imagen. */

const ALT_EQUIP = ['Mancuernas', 'Barra', 'Polea', 'Máquina', 'Peso corporal', 'Banda elástica', 'Kettlebell'];

function alternativesFor(exId, equipFilter = '') {
  const cur = state.exMap.get(exId);
  if (!cur) return [];
  const { primary, secondary } = regionsFor(cur);
  if (!primary.length) return [];
  const curEq = new Set(cur.equipment || []);
  const curKey = norm(cur.nameEn || cur.name);
  const out = [];
  for (const e of state.exercises) {
    if (e.id === exId || e.category === 'Estiramiento' || e.category === 'Cardio') continue;
    if (norm(e.nameEn || e.name) === curKey) continue;
    const r = regionsFor(e);
    const shared = r.primary.filter((x) => primary.includes(x)).length;
    if (!shared) continue;
    if (equipFilter && !(e.equipment || []).includes(equipFilter)) continue;
    let score = shared * 4 + r.secondary.filter((x) => secondary.includes(x)).length;
    // Mismo foco: penaliza si trabaja muchos otros músculos principales.
    score -= r.primary.filter((x) => !primary.includes(x)).length * 2;
    if (e.category === cur.category) score += 2;
    // Nombre parecido (mismo movimiento con otro equipo): «Press de banca» para «Press de banca con mancuernas».
    const words = (x) => new Set(norm(x).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !['con', 'para', 'mancuernas', 'barra', 'polea', 'maquina'].includes(w)));
    const wa = words(cur.name);
    for (const w of words(e.name)) if (wa.has(w)) score += 1.5;
    const eq = e.equipment || [];
    const otherEquip = eq.length && !eq.some((x) => curEq.has(x));
    if (otherEquip) score += 3;
    if (e.gif) score += 2;
    else if (imgOf(e)) score += 1.5;
    else score -= 3;
    out.push({ e, score, otherEquip });
  }
  out.sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name, 'es'));
  // Evita casi duplicados (mismo nombre con pequeñas variaciones).
  const seen = new Set();
  return out.filter(({ e }) => {
    const k = norm(e.name).replace(/[^a-z]/g, '').slice(0, 22);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 25);
}

function openAlternatives(ei, equipFilter = '') {
  const en = state.active.entries[ei];
  const cur = state.exMap.get(en.exId);
  const list = alternativesFor(en.exId, equipFilter);
  const inRoutine = !!state.routines.find((r) => r.id === state.active.routineId)?.items.some((it) => it.exId === en.exId);
  const done = en.sets.filter((x) => x.done).length;
  state.altFor = { ei, equipFilter };
  sheet(
    `${sheetHead('Ejercicios alternos')}
    <p class="muted alt-current">Para reemplazar <strong>${h(en.name)}</strong>${cur && cur.equipment && cur.equipment.length ? ` (${h(cur.equipment.join(', '))})` : ''}. Trabajan los mismos músculos.${
      done ? ` ${done === 1 ? 'Tu serie hecha se conserva' : `Tus ${done} series hechas se conservan`}; el alterno sigue con las que faltan.` : ''
    }</p>
    <div class="chips" role="group" aria-label="Equipo disponible">
      <button class="chip plain" data-action="alt-eq" data-eq="" aria-pressed="${!equipFilter}">Cualquier equipo</button>
      ${ALT_EQUIP.map((q) => `<button class="chip plain" data-action="alt-eq" data-eq="${h(q)}" aria-pressed="${equipFilter === q}">${h(q)}</button>`).join('')}
    </div>
    ${inRoutine ? '<label class="alt-opts"><input type="checkbox" id="alt-save"> Cambiarlo también en la rutina (para las próximas veces)</label>' : ''}
    ${
      list.length
        ? `<ul class="ex-list alt-list">${list
            .map(
              ({ e, otherEquip }) => `
          <li><button class="ex-row" data-action="alt-pick" data-id="${h(e.id)}">
            ${thumb(e)}
            <span class="ex-text">
              <span class="ex-name">${h(e.name)}${otherEquip ? '<span class="alt-tag">otro equipo</span>' : ''}</span>
              <span class="ex-meta">${h([(e.muscles || []).join(', '), (e.equipment || []).join(', ')].filter(Boolean).join(' · '))}</span>
            </span>
          </button></li>`
            )
            .join('')}</ul>`
        : `<p class="empty">${equipFilter ? `No hay alternativas con ${h(equipFilter.toLowerCase())} para estos músculos. Prueba con otro equipo.` : 'No se encontraron alternativas para este ejercicio.'}</p>`
    }`,
    { tall: true }
  );
}

// Lo mismo, pero desde el editor de la rutina: cambia el ejercicio y conserva series y repeticiones.
function openEditAlternatives(i, equipFilter = '') {
  const it = state.editing.items[i];
  if (!it) return;
  const cur = state.exMap.get(it.exId);
  const inRoutine = new Set(state.editing.items.map((x) => x.exId));
  const list = alternativesFor(it.exId, equipFilter).filter(({ e }) => !inRoutine.has(e.id));
  state.altFor = { edit: true, i, equipFilter };
  sheet(
    `${sheetHead('Cambiar ejercicio')}
    <p class="muted alt-current">Para reemplazar <strong>${h(itemName(it))}</strong>${cur && cur.equipment && cur.equipment.length ? ` (${h(cur.equipment.join(', '))})` : ''}. Se conservan sus ${h(it.sets)} series de ${h(it.reps)} repeticiones.</p>
    <button class="btn wide alt-search" data-action="edit-swap-search">${ICON.search}Buscar en todo el catálogo</button>
    <p class="muted small">O elige uno que trabaja los mismos músculos:</p>
    <div class="chips" role="group" aria-label="Equipo disponible">
      <button class="chip plain" data-action="alt-eq" data-eq="" aria-pressed="${!equipFilter}">Cualquier equipo</button>
      ${ALT_EQUIP.map((q) => `<button class="chip plain" data-action="alt-eq" data-eq="${h(q)}" aria-pressed="${equipFilter === q}">${h(q)}</button>`).join('')}
    </div>
    ${
      list.length
        ? `<ul class="ex-list alt-list">${list
            .map(
              ({ e, otherEquip }) => `
          <li><button class="ex-row" data-action="alt-pick" data-id="${h(e.id)}">
            ${thumb(e)}
            <span class="ex-text">
              <span class="ex-name">${h(e.name)}${otherEquip ? '<span class="alt-tag">otro equipo</span>' : ''}</span>
              <span class="ex-meta">${h([(e.muscles || []).join(', '), (e.equipment || []).join(', ')].filter(Boolean).join(' · '))}</span>
            </span>
          </button></li>`
            )
            .join('')}</ul>`
        : `<p class="empty">${
            cur ? (equipFilter ? `No hay alternativas con ${h(equipFilter.toLowerCase())} para estos músculos. Prueba con otro equipo o busca en el catálogo.` : 'No se encontraron alternativas. Búscalo en el catálogo.') : 'Búscalo en el catálogo.'
          }</p>`
    }`,
    { tall: true }
  );
}

function swapEditItem(i, id) {
  const it = state.editing && state.editing.items[i];
  const e = state.exMap.get(id);
  if (!it || !e) return;
  const old = itemName(it);
  if (state.editing.items.some((x, k) => k !== i && x.exId === id)) {
    toast(`«${e.name}» ya está en esta rutina.`);
    return;
  }
  it.exId = id;
  it.name = e.name;
  cacheImages([id]);
  render();
  toast(`«${old}» cambiado por «${e.name}». Toca Guardar rutina para conservarlo.`, 4000);
}

async function pickAlternative(id) {
  if (state.altFor && state.altFor.edit) {
    const { i } = state.altFor;
    await closeSheet();
    swapEditItem(i, id);
    return;
  }
  const { ei } = state.altFor || {};
  const a = state.active;
  const en = a.entries[ei];
  const alt = state.exMap.get(id);
  if (!en || !alt) return;
  const saveToRoutine = !!$('#alt-save')?.checked;
  const doneSets = en.sets.filter((x) => x.done);
  const left = Math.max(1, en.sets.length - doneSets.length);
  const next = makeEntry(id, alt.name, left, en.repsHint);
  next.target = en.target;
  next.replaces = en.name;
  const oldId = en.exId;
  if (doneSets.length) {
    en.sets = doneSets;
    a.entries.splice(ei + 1, 0, next);
  } else {
    a.entries[ei] = next;
  }
  if (saveToRoutine) {
    const r = state.routines.find((x) => x.id === a.routineId);
    const it = r && r.items.find((x) => x.exId === oldId);
    if (it) {
      it.exId = id;
      it.name = alt.name;
      await db.put('routines', r);
    }
  }
  cacheImages([id]);
  await saveActive();
  await closeSheet();
  render();
  toast(saveToRoutine ? `Cambiado por «${alt.name}», también en la rutina.` : `Cambiado por «${alt.name}» solo por hoy.`, 3500);
}

/* ---------- extras: calentamiento, intervalos y estiramientos ---------- */

// Mismo formato que los ejercicios del plan; el último campo son las zonas que estira.
const WARMUP = ['Calentamiento en bici o caminadora', 'Cardio', [], [], 'Máquina', 1, '8 min', ['bicycling stationary', 'stationary bike', 'walking treadmill', 'treadmill walking', 'stationary bike walk']];
const INTERVALS = ['Intervalos en bici estática', 'Cardio', ['Cuádriceps'], ['Gemelos'], 'Máquina', 8, '30 s + 60 s', ['bicycling stationary', 'stationary bike', 'recumbent bike', 'air bike']];
const STRETCHES = [
  [['Estiramiento de dorsales', 'Estiramiento', ['Dorsales'], [], 'Peso corporal', 2, '30 s', ['overhead lat', 'lat stretch', 'kneeling lat stretch', 'standing lat stretch', 'one arm against wall']], ['dorsales']],
  [['Postura del niño', 'Estiramiento', ['Espalda baja'], ['Dorsales'], 'Peso corporal', 2, '30 s', ["child's pose", 'childs pose', 'child pose']], ['dorsales', 'lumbar']],
  [['Gato-vaca', 'Estiramiento', ['Espalda baja'], [], 'Peso corporal', 2, '30 s', ['cat stretch', 'cat cow', 'cat camel']], ['lumbar', 'trapecio']],
  [['Estiramiento de pecho en el marco de la puerta', 'Estiramiento', ['Pecho'], ['Hombros'], 'Peso corporal', 2, '30 s', ['chest stretch', 'doorway chest stretch', 'behind head chest stretch', 'chest and front of shoulder stretch']], ['pecho']],
  [['Estiramiento de bíceps en la pared', 'Estiramiento', ['Bíceps'], [], 'Peso corporal', 2, '30 s', ['biceps stretch', 'wall biceps stretch', 'standing biceps stretch', 'seated biceps']], ['biceps']],
  [['Estiramiento de tríceps tras la cabeza', 'Estiramiento', ['Tríceps'], [], 'Peso corporal', 2, '30 s', ['triceps stretch', 'overhead triceps stretch', 'tricep stretch']], ['triceps']],
  [['Estiramiento de hombro cruzado', 'Estiramiento', ['Hombros'], [], 'Peso corporal', 2, '30 s', ['shoulder stretch', 'cross body shoulder stretch', 'cross-body shoulder stretch']], ['hombros']],
  [['Estiramiento de cuádriceps de pie', 'Estiramiento', ['Cuádriceps'], [], 'Peso corporal', 2, '30 s', ['quad stretch', 'standing quad stretch', 'quadriceps stretch']], ['cuadriceps']],
  [['Estiramiento de isquiotibiales', 'Estiramiento', ['Isquiotibiales'], [], 'Peso corporal', 2, '30 s', ['hamstring stretch', 'seated hamstring stretch', 'standing hamstring stretch']], ['isquios', '*']],
  [['Estiramiento de flexores de cadera', 'Estiramiento', ['Flexores de cadera'], ['Cuádriceps'], 'Peso corporal', 2, '30 s', ['kneeling hip flexor', 'hip flexor stretch', 'kneeling hip flexor stretch']], ['gluteos', '*']],
];

// Día corto: 6 ejercicios de fuerza o menos.
const isShortDay = (a) => {
  const n = a.entries.filter((e) => !e.kind).length;
  return n > 0 && n <= 6;
};

// Estiramientos para los músculos trabajados hoy, más cadera e isquiotibiales. Máximo 6.
function stretchesFor(a) {
  const regs = new Set();
  for (const e of a.entries) {
    if (e.kind) continue;
    const { primary, secondary } = regionsFor(e.exId);
    [...primary, ...secondary].forEach((r) => regs.add(r));
  }
  const matched = STRETCHES.filter(([, z]) => z.some((r) => regs.has(r)));
  const general = STRETCHES.filter(([, z]) => z.includes('*'));
  return [...new Set([...matched.filter(([, z]) => !z.includes('*')), ...general])].slice(0, 6).map(([spec]) => spec);
}

function makeExtraEntry(kind, exId, name) {
  if (kind === 'stretch') {
    return { kind, exId, name, target: 'Objetivo: 2 × 30 s (por lado si aplica)', sets: [{ secs: 30, done: false }, { secs: 30, done: false }] };
  }
  if (kind === 'cardio') {
    return { kind, exId, name, target: 'Objetivo: 8 min', sets: [{ min: '', done: false }] };
  }
  return { kind: 'intervals', exId, name, target: 'Objetivo: 8 rondas de 30 s fuerte + 60 s suave', sets: Array.from({ length: 8 }, () => ({ done: false })) };
}

async function addExtras(k) {
  const a = state.active;
  const created = new Map();
  if (k === 'warmup') {
    const id = await findOrCreateExercise(WARMUP, created);
    a.entries.unshift(makeExtraEntry('cardio', id, WARMUP[0]));
  } else if (k === 'intervals') {
    const id = await findOrCreateExercise(INTERVALS, created);
    // El cardio va antes de los estiramientos, que cierran la sesión.
    const firstStretch = a.entries.findIndex((e) => e.kind === 'stretch');
    const entry = makeExtraEntry('intervals', id, INTERVALS[0]);
    if (firstStretch >= 0) a.entries.splice(firstStretch, 0, entry);
    else a.entries.push(entry);
  } else if (k === 'stretch') {
    for (const spec of stretchesFor(a)) {
      const id = await findOrCreateExercise(spec, created);
      a.entries.push(makeExtraEntry('stretch', id, spec[0]));
    }
  }
  a.extras = { ...(a.extras || {}), [k]: 'added' };
  cacheImages(a.entries.map((e) => e.exId));
  await saveActive();
  render();
}

function extraOffer(k, title, text, yes) {
  return `
    <div class="card extra-offer extra-${k}">
      <h3>${title}</h3>
      <p class="muted">${text}</p>
      <div class="actions tight">
        <button class="btn primary" data-action="extra-add" data-k="${k}">${yes}</button>
        <button class="btn" data-action="extra-no" data-k="${k}">No, gracias</button>
      </div>
    </div>`;
}

async function startWorkout(routine) {
  state.active = {
    startedAt: new Date().toISOString(),
    routineId: routine ? routine.id : null,
    routineName: routine ? routine.name : '',
    entries: routine ? routine.items.map((it) => makeEntry(it.exId, itemName(it), it.sets, it.reps)) : [],
  };
  await saveActive();
  startTicker();
  keepAwake(true);
  cacheImages(state.active.entries.map((e) => e.exId));
  go('train');
  if (!routine) openPicker('Añadir ejercicios', addToWorkout);
}

async function addToWorkout(ids) {
  const r = state.routines.find((x) => x.id === state.active.routineId);
  for (const id of ids) {
    const item = r?.items.find((it) => it.exId === id);
    state.active.entries.push(item ? makeEntry(id, itemName(item), item.sets, item.reps) : makeEntry(id));
  }
  saveActive();
  cacheImages(ids);
  // Si entrenas con una rutina, los ejercicios nuevos quedan guardados en ella.
  if (r) {
    const have = new Set(r.items.map((it) => it.exId));
    const added = ids.filter((id) => !have.has(id));
    if (added.length) {
      r.items.push(...added.map(toItem));
      await db.put('routines', r);
      toast(added.length === 1 ? `También quedó guardado en «${r.name}».` : `También quedaron guardados en «${r.name}».`);
    }
  }
  render();
}

let saveTimer;
function saveActive(debounce = false) {
  clearTimeout(saveTimer);
  const doSave = () => (state.active ? db.put('kv', state.active, 'active') : db.del('kv', 'active'));
  if (debounce) {
    saveTimer = setTimeout(doSave, 400);
    return Promise.resolve();
  }
  return doSave();
}

// Apartado plegable «Cómo se hace» dentro de cada ejercicio del entrenamiento.
function howToHTML(en, ei) {
  const e = state.exMap.get(en.exId) || { name: en.name, category: 'Otros' };
  const open = !!en.showHow;
  let body = '';
  if (open) {
    let media;
    if (e.userImage) {
      media = `<img class="how-img" src="${h(e.userImage)}" alt="Tu foto de ${h(e.name)}" loading="lazy">${
        e.gif ? `<img class="how-img" src="${h(e.gif)}" alt="Animación de ${h(e.name)}" loading="lazy">` : ''
      }`;
    } else if (e.gif) {
      media = `<img class="how-img" src="${h(e.gif)}" alt="Animación de ${h(e.name)}" loading="lazy">`;
    } else if (e.userImage || e.image) {
      media = `<img class="how-img" src="${h(e.userImage || e.image)}" alt="Demostración de ${h(e.name)}" loading="lazy">`;
    } else if (e.altImages && e.altImages.length) {
      media = `<div class="how-pair">${e.altImages
        .map((src, i) => `<figure><img class="how-img" src="${h(src)}" alt="${h(e.name)}: ${i ? 'final' : 'inicio'}" loading="lazy"><figcaption class="muted small">${i ? 'Final' : 'Inicio'}</figcaption></figure>`)
        .join('')}</div>`;
    } else {
      media = `<div class="how-body">${exerciseBody(e) || ''}<p class="muted small">Sin foto en las bases de datos: se muestran los músculos que trabaja.</p></div>`;
    }
    body = `
      <div class="how-content" id="how-${ei}">
        ${media}
        ${zoneRowHTML(en.exId, en.name)}
        ${stepsHTML(en.exId, en.name, 4)}
        <div class="how-actions">
          <button class="btn ghost small" data-action="add-photo" data-id="${h(en.exId)}">${e.userImage ? 'Cambiar tu foto' : 'Añadir tu foto'}</button>
          ${e.userImage ? `<button class="btn ghost small" data-action="remove-photo" data-id="${h(en.exId)}">Quitar tu foto</button>` : ''}
          <button class="btn ghost small" data-action="open-ex" data-id="${h(en.exId)}">Ver todo el detalle</button>
        </div>
      </div>`;
  }
  return `
    <div class="howto ${open ? 'open' : ''}">
      <button class="how-toggle" data-action="toggle-how" data-ei="${ei}" aria-expanded="${open}" aria-controls="how-${ei}">
        <span>Cómo se hace</span>${ICON.down}
      </button>
      ${body}
    </div>`;
}

function extraSetsHTML(en, ei) {
  const rows = en.sets
    .map((s, si) => {
      let mid;
      if (en.kind === 'cardio') {
        mid = `<span class="extra-min"><input type="number" inputmode="numeric" min="1" data-ei="${ei}" data-si="${si}" data-f="min" value="${h(s.min ?? '')}" placeholder="8" aria-label="Minutos"><span class="muted">min</span></span>`;
      } else if (en.kind === 'stretch') {
        mid = `<span class="set-label">Mantén ${s.secs || 30} s</span>`;
      } else {
        mid = `<span class="set-label"><b>30 s fuerte</b> · 60 s suave</span>`;
      }
      return `
        <div class="set-row extra ${s.done ? 'done' : ''}">
          <span class="set-n">${si + 1}</span>${mid}
          <button class="plate" data-action="toggle-set" data-ei="${ei}" data-si="${si}" aria-pressed="${!!s.done}" aria-label="${en.kind === 'intervals' ? 'Ronda' : 'Serie'} ${si + 1} hecha">${ICON.check}</button>
        </div>`;
    })
    .join('');
  const tip = {
    stretch: 'Estira hasta sentir tensión suave, sin dolor ni rebotes. Al marcar la serie arranca un temporizador de 30 s.',
    cardio: 'Ritmo suave: puedes hablar sin ahogarte. Escribe los minutos que hiciste.',
    intervals: 'Al marcar una ronda, el temporizador te guía: 30 s fuerte (casi al máximo) y 60 s suave pedaleando lento.',
  }[en.kind];
  return `<p class="muted small entry-note">${h(en.target)}. ${tip}</p><div class="sets">${rows}</div>`;
}

const entryDone = (en) => en.sets.length > 0 && en.sets.every((x) => x.done);

// Ejercicio terminado: se muestra en una sola línea. Al tocarlo se vuelve a abrir.
function collapsedHTML(en, ei) {
  const done = en.sets.filter((x) => x.done);
  return `
    <li class="card entry collapsed" style="--cat:${catColor(en.kind === 'stretch' ? 'Estiramiento' : en.kind ? 'Cardio' : exCat(en.exId))}">
      <button class="entry-mini" data-action="expand-entry" data-ei="${ei}" aria-expanded="false" aria-label="Abrir ${h(en.name)}">
        <span class="mini-check">${ICON.check}</span>
        <span class="mini-txt"><b>${h(en.name)}</b><span class="muted small">${h(setsText(done, en.kind))}</span></span>
        <span class="mini-chev">${ICON.down}</span>
      </button>
    </li>`;
}


/* ---------- guía en español y zona que trabaja cada ejercicio ---------- */

let guideByName = null;
function guideIndex() {
  if (guideByName) return guideByName;
  guideByName = new Map();
  for (const [k, spec] of Object.entries(EX)) for (const n of [spec[0], ...(spec[7] || [])]) guideByName.set(norm(n), k);
  for (const n of [WARMUP[0], ...WARMUP[7]]) guideByName.set(norm(n), 'warmup');
  for (const n of [INTERVALS[0], ...INTERVALS[7]]) guideByName.set(norm(n), 'intervals');
  return guideByName;
}

// Zonas marcadas a mano para ese ejercicio (si es de tu plan, un estiramiento o el cardio).
function guideFor(exId, name = '') {
  const e = state.exMap.get(exId) || {};
  const names = [e.nameEsPlan, name, e.name, e.nameEn].filter(Boolean);
  for (const n of names) if (STRETCH_GUIDE[n]) return STRETCH_GUIDE[n];
  const idx = guideIndex();
  for (const n of names) {
    const k = idx.get(norm(n));
    if (k && GUIDE[k]) return GUIDE[k];
  }
  return null;
}

const MUSCLE_ZONES = {
  pecho: { pecho_med: 3, pecho_sup: 2, pecho_inf: 2 }, hombros: { delt_ant: 3, delt_lat: 2 }, biceps: { biceps: 3 }, braquial: { biceps: 3, antebrazo: 1 },
  triceps: { triceps: 3 }, antebrazos: { antebrazo: 3 }, dorsales: { dorsal: 3 }, trapecio: { trap_sup: 3, trap_med: 2 },
  'espalda baja': { lumbar: 3 }, lumbares: { lumbar: 3 }, abdomen: { abs_sup: 3, abs_inf: 2 }, oblicuos: { oblicuos: 3 }, serrato: { oblicuos: 2 },
  gluteos: { gluteo: 3 }, cuadriceps: { cuadriceps: 3 }, isquiotibiales: { isquios: 3 }, gemelos: { gemelos: 3 }, soleo: { gemelos: 3 },
  aductores: { aductores: 3 }, abductores: { gluteo_med: 3 }, 'flexores de cadera': { cuadriceps: 2, abs_inf: 1 },
};

// Zonas que trabaja: las de su guía o, si no tiene, por sus músculos y su nombre.
function zonesFor(exId, name = '') {
  const g = guideFor(exId, name);
  if (g && g.zones) return g.zones;
  const e = state.exMap.get(exId) || { name };
  const z = {};
  const add = (obj, scale = 1) => {
    for (const [k, w] of Object.entries(obj)) z[k] = Math.max(z[k] || 0, Math.round(w * scale));
  };
  for (const m of e.muscles || []) add(MUSCLE_ZONES[norm(m)] || {}, 1);
  for (const m of e.musclesSecondary || []) add(MUSCLE_ZONES[norm(m)] || {}, 1 / 3);
  if (!Object.keys(z).length) for (const r of CATEGORY_REGIONS[e.category] || []) add(MUSCLE_ZONES[r === 'isquios' ? 'isquiotibiales' : r === 'lumbar' ? 'espalda baja' : r] || {}, 1);
  const n = norm(`${e.name || ''} ${e.nameEn || ''} ${name}`);
  const set = (obj) => {
    for (const k of Object.keys(z)) delete z[k];
    add(obj);
  };
  // Afinamos la zona según el tipo de ejercicio.
  if (/inclin|incline/.test(n) && z.pecho_med) set({ pecho_sup: 3, delt_ant: 2, pecho_med: 1, triceps: 1 });
  else if (/declin|decline|fondos|dips?\b/.test(n) && (z.pecho_med || z.triceps)) set({ pecho_inf: 3, pecho_med: 2, triceps: 2 });
  else if (/agarre cerrado|close grip/.test(n) && /banca|bench/.test(n)) set({ triceps: 3, pecho_med: 2, delt_ant: 1 });
  if (/elevacion lateral|lateral raise/.test(n)) set({ delt_lat: 3, delt_ant: 1, trap_sup: 1 });
  else if (/elevacion frontal|front raise/.test(n)) set({ delt_ant: 3, pecho_sup: 1 });
  else if (/apertura inversa|reverse fly|rear delt|face pull|posterior/.test(n)) set({ delt_post: 3, trap_med: 2, delt_lat: 1 });
  else if (/remo al menton|upright row/.test(n)) set({ delt_lat: 3, trap_sup: 2 });
  else if (/encogimiento|shrug/.test(n)) set({ trap_sup: 3 });
  else if (/martillo|hammer/.test(n)) set({ antebrazo: 3, biceps: 2 });
  else if (/muneca|wrist/.test(n)) set({ antebrazo: 3 });
  else if (/talones|calf|gemelo|pantorrilla/.test(n)) set({ gemelos: 3 });
  else if (/extension de piernas|leg extension/.test(n)) set({ cuadriceps: 3, vasto_medial: 3 });
  else if (/curl femoral|leg curl|hamstring curl/.test(n)) set({ isquios: 3, gemelos: 1 });
  else if (/hip thrust|puente de gluteos|glute bridge/.test(n)) set({ gluteo: 3, isquios: 1 });
  else if (/abduc/.test(n)) set({ gluteo_med: 3 });
  else if (/aduc|adduct/.test(n)) set({ aductores: 3 });
  else if (/rumano|romanian|piernas rigidas|stiff/.test(n)) set({ isquios: 3, gluteo: 2, lumbar: 2 });
  else if (/peso muerto|deadlift/.test(n)) set({ gluteo: 3, isquios: 3, lumbar: 2, trap_sup: 1, antebrazo: 1 });
  else if (/sumo/.test(n) && /sentadilla|squat/.test(n)) set({ aductores: 3, gluteo: 3, cuadriceps: 2 });
  else if (/sentadilla|squat|zancada|lunge|prensa|leg press|step/.test(n)) set({ cuadriceps: 3, gluteo: 2, aductores: 1 });
  else if (/pullover/.test(n)) set({ dorsal: 3, pecho_med: 1, triceps: 1 });
  else if (/jalon|pulldown|dominada|pull.?up|chin/.test(n)) set({ dorsal: 3, biceps: 2, trap_med: 1 });
  else if (/\bremo\b|\brow/.test(n)) set({ dorsal: 3, trap_med: 2, delt_post: 1, biceps: 1 });
  else if (/flexion de pecho|push.?up/.test(n)) set({ pecho_med: 3, delt_ant: 2, triceps: 2 });
  else if (/elevacion de piernas|elevacion de rodillas|leg raise|knee raise|crunch inverso|reverse crunch/.test(n)) set({ abs_inf: 3, abs_sup: 1 });
  else if (/giro|twist|lenador|woodchop|oblicu|oblique|lateral/.test(n) && (z.abs_sup || z.oblicuos)) set({ oblicuos: 3, abs_sup: 1 });
  else if (/plancha|plank/.test(n)) set({ abs_sup: 2, abs_inf: 2, oblicuos: 1 });
  else if (/crunch|abdominal|sit.?up/.test(n)) set({ abs_sup: 3, abs_inf: 1 });
  return z;
}

let anatUid = 0;
// Defs compartidos de la lámina (imagen, filtros y máscaras) para no repetir la imagen.
function ensureAnatDefs() {
  if (document.getElementById('anat-defs')) return;
  const hair = [[215, 150, 115, 125], [620, 135, 115, 130]].map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff"/>`).join('');
  document.body.insertAdjacentHTML(
    'beforeend',
    `<svg id="anat-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
      <image id="anat-pic" href="${ANAT_IMG}" width="${ANAT_W}" height="${ANAT_H}"/>
      <filter id="anat-gray"><feColorMatrix type="saturate" values="0"/></filter>
      <filter id="anat-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
      <filter id="anat-blur2"><feGaussianBlur stdDeviation="12"/></filter>
      <mask id="anat-body" maskUnits="userSpaceOnUse" x="0" y="0" width="${ANAT_W}" height="${ANAT_H}" style="mask-type:alpha"><use href="#anat-pic"/></mask>
      <mask id="anat-hair" maskUnits="userSpaceOnUse" x="0" y="0" width="${ANAT_W}" height="${ANAT_H}"><g filter="url(#anat-blur2)">${hair}</g></mask>
    </defs></svg>`
  );
}

// Lámina pequeña con las zonas del ejercicio: rojo = principal, naranja = secundaria, amarillo = apoyo.
function zoneMapHTML(zones) {
  const list = Object.entries(zones).filter(([k, w]) => w > 0 && ZONES[k]);
  if (!list.length) return '';
  ensureAnatDefs();
  // Se muestra la figura (frente o espalda) donde están las zonas importantes; si una
  // zona de apoyo queda en la otra figura, igual aparece en la lista.
  const strong = list.filter(([, w]) => w >= 2);
  const pts = (strong.length ? strong : list).flatMap(([k]) => ZONES[k]);
  const front = pts.some(([x]) => x < 430);
  const back = pts.some(([x]) => x >= 430);
  const x0 = front ? 0 : 420;
  const x1 = back ? ANAT_W : 440;
  const ys = pts.flatMap(([, y, , ry]) => [y - ry, y + ry]);
  let y0 = Math.max(220, Math.min(...ys) - 150);
  let y1 = Math.min(ANAT_H, Math.max(...ys) + 150);
  if (y1 - y0 < 420) {
    const c = (y0 + y1) / 2;
    y0 = Math.max(0, c - 210);
    y1 = Math.min(ANAT_H, y0 + 420);
  }
  const W = x1 - x0;
  const H = y1 - y0;
  const cls = { 3: 'h5', 2: 'h3', 1: 'h1' };
  const shapes = list
    .sort((a, b) => a[1] - b[1])
    .map(([k, w]) => ZONES[k].map(([x, y, rx, ry]) => `<ellipse class="${cls[Math.min(3, w)]}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`).join(''))
    .join('');
  return `
    <svg class="zone-map" viewBox="${x0} ${y0} ${W} ${H}" style="aspect-ratio:${W}/${H}" role="img" aria-label="Zona que trabaja">
      <use href="#anat-pic" filter="url(#anat-gray)"/>
      <g mask="url(#anat-body)" style="mix-blend-mode:color"><g filter="url(#anat-blur)">${shapes}</g></g>
      <g mask="url(#anat-body)" style="mix-blend-mode:multiply" opacity="0.55"><g filter="url(#anat-blur)">${shapes}</g></g>
      <use href="#anat-pic" mask="url(#anat-hair)"/>
    </svg>`;
}

function zoneRowHTML(exId, name) {
  const z = zonesFor(exId, name);
  const map = zoneMapHTML(z);
  if (!map) return '';
  const rank = Object.entries(z)
    .filter(([k, w]) => w > 0 && ZONE_LABEL[k])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  const word = { 3: 'principal', 2: 'secundaria', 1: 'apoyo' };
  return `
    <div class="zone-row">
      ${map}
      <ul class="zone-list small">
        <li class="zone-title muted">Zona que trabaja</li>
        ${rank.map(([k, w]) => `<li><i class="zdot z${Math.min(3, w)}"></i><span>${h(ZONE_LABEL[k])}</span><span class="muted">${word[Math.min(3, w)]}</span></li>`).join('')}
      </ul>
    </div>`;
}

/* ---------- instrucciones traducidas al español ----------
   Se muestran las instrucciones originales del ejercicio (wger, ExerciseDB o Free Exercise DB).
   Si vienen en inglés, la app las traduce (Google Translate y, si falla, MyMemory) y guarda la
   traducción en el celular, así cada ejercicio se traduce una sola vez. Solo se envía el texto
   del ejercicio: nada tuyo. */
const TR_FAIL = new Set();
const TR_BUSY = new Map();

// Ajustes al español de Colombia.
const toColombia = (t) =>
  String(t)
    .replace(/\bcoger\b/gi, 'tomar')
    .replace(/\bcoge\b/gi, 'toma')
    .replace(/\bcogiendo\b/gi, 'tomando')
    .replace(/\bcoja\b/gi, 'tome')
    .replace(/\bvuestr[oa]s?\b/gi, 'tu')
    .replace(/\bordenador\b/gi, 'computador')
    .replace(/\bmóvil\b/gi, 'celular');

// Parte el texto en trozos de máximo n caracteres sin cortar frases.
function chunks(text, n) {
  const out = [];
  let cur = '';
  for (const sent of String(text).split(/(?<=[.!?])\s+|\n+/)) {
    if (!sent.trim()) continue;
    if ((cur + ' ' + sent).length > n && cur) {
      out.push(cur);
      cur = sent;
    } else cur = cur ? `${cur} ${sent}` : sent;
  }
  if (cur) out.push(cur);
  return out;
}

async function trGoogle(text) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`google ${res.status}`);
  const j = await res.json();
  const out = (j[0] || []).map((x) => x[0]).join('');
  if (!out.trim()) throw new Error('vacío');
  return out;
}

async function trMyMemory(text) {
  const url = `https://api.mymemory.translated.net/get?langpair=en|es&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`mymemory ${res.status}`);
  const j = await res.json();
  const t = j && j.responseData && j.responseData.translatedText;
  if (Number(j.responseStatus) !== 200 || !t || /MYMEMORY WARNING/i.test(t)) throw new Error('mymemory');
  return t;
}

// Traduce un texto en inglés (respetando los párrafos).
async function translateText(text) {
  if (!navigator.onLine) throw new Error('sin internet');
  const paras = String(text).split(/\n+/).filter((x) => x.trim());
  const out = [];
  for (const p of paras) {
    let done = null;
    try {
      const parts = [];
      for (const c of chunks(p, 1500)) parts.push(await trGoogle(c));
      done = parts.join(' ');
    } catch {
      const parts = [];
      for (const c of chunks(p, 450)) parts.push(await trMyMemory(c));
      done = parts.join(' ');
    }
    out.push(toColombia(done));
  }
  return out.join('\n\n');
}

// Traduce y guarda las instrucciones de un ejercicio (una sola vez).
function ensureSpanishSteps(exId) {
  const e = state.exMap.get(exId);
  if (!e || e.descEs || !isEnglishText(e.description)) return Promise.resolve(false);
  if (TR_BUSY.has(exId)) return TR_BUSY.get(exId);
  TR_FAIL.delete(exId);
  const p = translateText(e.description)
    .then(async (t) => {
      e.descEs = t;
      const { _s, ...clean } = e;
      await db.apply('exercises', [clean], []);
      return true;
    })
    .catch(() => {
      TR_FAIL.add(exId);
      return false;
    })
    .finally(() => TR_BUSY.delete(exId));
  TR_BUSY.set(exId, p);
  return p;
}

function stepsFor(exId) {
  const e = state.exMap.get(exId) || {};
  const split = (t) =>
    String(t || '')
      .split(/\n+/)
      .map((x) => x.trim())
      .filter(Boolean);
  if (e.descEs) return { steps: split(e.descEs), source: 'translated' };
  if (!e.description) return { steps: [], source: 'none' };
  if (!isEnglishText(e.description)) return { steps: split(e.description), source: 'db' };
  return { steps: [], source: TR_FAIL.has(exId) ? 'failed' : 'pending' };
}

function stepsHTML(exId, name, max = 6) {
  const st = stepsFor(exId);
  if (st.source === 'pending') return `<p class="muted small">Traduciendo las instrucciones al español…</p>`;
  if (st.source === 'failed')
    return `<p class="muted small">No se pudieron traducir las instrucciones ahora (revisa tu conexión).</p>
      <button class="btn ghost small" data-action="retry-translate" data-id="${h(exId)}">Volver a intentar</button>`;
  if (!st.steps.length) return `<p class="muted small">Este ejercicio no trae instrucciones en la base de datos.</p>`;
  return `<ol class="how-steps">${st.steps.slice(0, max).map((t) => `<li>${h(t.length > 260 ? t.slice(0, 257) + '…' : t)}</li>`).join('')}</ol>`;
}

// Con internet, deja traducidas desde ya las instrucciones de los ejercicios de tus rutinas
// y los nombres que siguen en inglés, para tenerlos en español aunque luego no haya señal.
let bgTranslating = false;
async function translateInBackground() {
  if (bgTranslating || !navigator.onLine) return;
  bgTranslating = true;
  try {
    const ids = new Set(state.routines.flatMap((r) => (r.items || []).map((i) => i.exId)));
    if (state.active) for (const en of state.active.entries) ids.add(en.exId);
    for (const id of ids) {
      if (!navigator.onLine) break;
      await ensureSpanishSteps(id);
    }
    await translateNames();
  } finally {
    bgTranslating = false;
  }
}

// Nombres que las reglas no lograron pasar a español: se traducen en lotes.
async function translateNames() {
  // Candidatos: nombres sin tildes que no son de wger en español (si ya están en español, la traducción los deja igual).
  const left = state.exercises.filter(
    (e) =>
      e.source !== 'custom' &&
      !e.nameEsPlan &&
      !e.nameTr &&
      !/[áéíóúñ¿¡]/i.test(e.name) &&
      (!e.nameEn || e.name === e.nameEn)
  );
  if (!left.length) return;
  const batch = [];
  let size = 0;
  const flush = async () => {
    if (!batch.length) return;
    const text = batch.map((e) => e.name).join('\n');
    let out;
    try {
      out = (await trGoogle(text)).split('\n');
    } catch {
      out = [];
    }
    const fixes = [];
    batch.forEach((e, i) => {
      const t = (out[i] || '').trim();
      e.nameTr = true; // no se vuelve a intentar
      if (t && out.length === batch.length && t.toLowerCase() !== e.name.toLowerCase()) {
        e.nameEn = e.nameEn || e.name;
        e.name = toColombia(t.charAt(0).toUpperCase() + t.slice(1));
      }
      const { _s, ...clean } = e;
      fixes.push(clean);
    });
    await db.apply('exercises', fixes, []);
    batch.length = 0;
    size = 0;
  };
  for (const e of left) {
    if (size + e.name.length > 1500) await flush();
    batch.push(e);
    size += e.name.length + 1;
  }
  await flush();
  setExercises(await db.all('exercises'));
  if (state.view === 'catalog') render();
}

// Una sola vez: la hiperextensión lumbar vuelve a registrar peso (se hace con disco).
async function loadedHyperOnce(active) {
  if (await db.get('kv', 'hyperW1')) return;
  const fixes = [];
  for (const e of state.exercises) {
    if (!LOADED_NAME.test(`${e.nameEsPlan || ''} ${e.name || ''} ${e.nameEn || ''}`) || e.load === 'weight') continue;
    const { _s, ...x } = e;
    x.load = 'weight';
    e.load = 'weight';
    fixes.push(x);
  }
  if (fixes.length) await db.apply('exercises', fixes, []);
  if (active) {
    let changed = false;
    for (const en of active.entries || []) {
      if (en.kind || !LOADED_NAME.test(`${en.name} ${(state.exMap.get(en.exId) || {}).nameEn || ''}`)) continue;
      for (const x of en.sets) if (!x.done && num(x.w) === 0) {
        x.w = '';
        changed = true;
      }
    }
    if (changed) await db.put('kv', active, 'active');
  }
  await db.rawPut('kv', true, 'hyperW1');
}

// Una sola vez: los nombres, músculos y equipos del catálogo que quedaron en inglés pasan a español.
async function spanishCatalogOnce() {
  if (await db.get('kv', 'esV1')) return;
  const fixes = [];
  for (const e of state.exercises) {
    if (e.source === 'custom') continue;
    let changed = false;
    const x = { ...e };
    delete x._s;
    if (!e.nameEsPlan && isEnglishName(e.name)) {
      const es = nameToEs(e.name);
      if (es !== e.name) {
        x.nameEn = e.nameEn || e.name;
        x.name = es;
        changed = true;
      }
    }
    const mm = (list) => (list || []).map(muscleFix);
    const m1 = mm(e.muscles);
    const m2 = mm(e.musclesSecondary);
    const q = (e.equipment || []).map(equipFix);
    if (JSON.stringify(m1) !== JSON.stringify(e.muscles || []) || JSON.stringify(m2) !== JSON.stringify(e.musclesSecondary || []) || JSON.stringify(q) !== JSON.stringify(e.equipment || [])) {
      x.muscles = m1;
      x.musclesSecondary = m2;
      x.equipment = q;
      changed = true;
    }
    if (changed) fixes.push(x);
  }
  if (fixes.length) {
    await db.apply('exercises', fixes, []);
    setExercises(await db.all('exercises'));
  }
  await db.rawPut('kv', true, 'esV1');
}

function entryHTML(en, ei) {
  const unit = state.settings.unit;
  if (en.collapsed && entryDone(en)) return collapsedHTML(en, ei);
  const minimize = entryDone(en)
    ? `<button class="btn ghost small" data-action="collapse-entry" data-ei="${ei}">Minimizar</button>`
    : '';
  if (en.kind) {
    return `
    <li class="card entry extra-entry" style="--cat:${catColor(en.kind === 'stretch' ? 'Estiramiento' : 'Cardio')}">
      <div class="entry-head">
        <button class="entry-thumb" data-action="open-ex" data-id="${h(en.exId)}" aria-label="Ver cómo se hace ${h(en.name)}">${thumb(
          state.exMap.get(en.exId) || { name: en.name, category: 'Otros' },
          'big'
        )}</button>
        <button class="entry-name" data-action="open-ex" data-id="${h(en.exId)}">${h(en.name)}<span class="muted small how">${
          en.kind === 'stretch' ? 'Estiramiento' : en.kind === 'cardio' ? 'Calentamiento' : 'Cardio de rendimiento'
        }</span></button>
        <button class="icon-btn" data-action="remove-entry" data-ei="${ei}" aria-label="Quitar ${h(en.name)}">${ICON.x}</button>
      </div>
      ${extraSetsHTML(en, ei)}
      ${howToHTML(en, ei)}
      ${minimize ? `<div class="entry-foot">${minimize}</div>` : ''}
    </li>`;
  }
  const prev = lastEntryFor(en.exId);
  const bw = isBodyweight(en.exId, en.name);
  const prevSets = prev ? prev.sets : [];
  return `
    <li class="card entry" style="--cat:${catColor(exCat(en.exId))}">
      <div class="entry-head">
        <button class="entry-thumb" data-action="open-ex" data-id="${h(en.exId)}" aria-label="Ver la técnica de ${h(en.name)}">${thumb(
          state.exMap.get(en.exId) || { name: en.name, category: 'Otros' },
          'big'
        )}</button>
        <button class="entry-name" data-action="open-ex" data-id="${h(en.exId)}">${h(en.name)}<span class="muted small how">Ver técnica</span></button>
        <button class="icon-btn" data-action="remove-entry" data-ei="${ei}" aria-label="Quitar ${h(en.name)}">${ICON.x}</button>
      </div>
      <p class="muted small entry-note">${[
        en.replaces ? `En lugar de ${h(en.replaces)}` : '',
        en.target ? `Objetivo ${h(en.target)}` : '',
        prev ? `Última vez, ${relDate(prev.date)}: ${h(setsText(prev.sets))}` : 'Primera vez',
      ]
        .filter(Boolean)
        .join('. ')}</p>
      ${coachHTML(en, ei)}
      <div class="entry-tools">
        <button class="alt-btn" data-action="alts" data-ei="${ei}">${ICON.swap}Ejercicios alternos</button>
        ${
          // Solo la primera vez que haces el ejercicio; después se cambia en su ficha (Ver técnica).
          !prev && !(state.exMap.get(en.exId) || {}).load
            ? `<button class="alt-btn load-btn" data-action="toggle-load" data-ei="${ei}" aria-pressed="${bw}">${bw ? 'Sin peso · solo reps' : 'Sin peso'}</button>`
            : ''
        }
      </div>
      <div class="sets ${bw ? 'bw' : ''}">
        <div class="set-row head"><span>Serie</span>${bw ? '' : `<span>${unit}</span>`}<span>Reps</span><span></span></div>
        ${en.sets
          .map((s, si) => {
            const p = prevSets[si] || prevSets[prevSets.length - 1] || {};
            return `
          <div class="set-row ${s.done ? 'done' : ''}">
            <span class="set-n">${si + 1}</span>
            ${
              bw
                ? ''
                : `<input type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" data-ei="${ei}" data-si="${si}" data-f="w" class="${s.wAuto && !s.done ? 'auto' : ''}" value="${h(s.w)}" placeholder="${h(p.w ?? '')}" aria-label="Peso de la serie ${si + 1}">`
            }
            <input type="number" inputmode="numeric" min="0" data-ei="${ei}" data-si="${si}" data-f="r" value="${h(s.r)}" placeholder="${h((en.targetReps && (en.targetReps[si] ?? en.targetReps[en.targetReps.length - 1])) ?? p.r ?? en.repsHint ?? '')}" aria-label="Repeticiones de la serie ${si + 1}">
            <button class="plate" data-action="toggle-set" data-ei="${ei}" data-si="${si}" aria-pressed="${!!s.done}" aria-label="Serie ${si + 1} hecha">${ICON.check}</button>
          </div>`;
          })
          .join('')}
      </div>
      ${howToHTML(en, ei)}
      <div class="entry-foot">
        <button class="btn ghost small" data-action="add-set" data-ei="${ei}">Añadir serie</button>
        ${minimize}
        ${en.sets.length > 1 ? `<button class="btn ghost small" data-action="remove-set" data-ei="${ei}">Quitar la última</button>` : ''}
      </div>
    </li>`;
}

function renderWorkout() {
  const a = state.active;
  const doneSets = a.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
  const elapsed = (Date.now() - new Date(a.startedAt).getTime()) / 1000;
  return `
    <section class="view workout">
      <header class="view-head">
        <h1>${h(a.routineName || 'Entrenamiento libre')}</h1>
        <p class="clock"><span id="elapsed">${fmtDur(elapsed)}</span><span class="muted"> transcurrido, ${doneSets} ${doneSets === 1 ? 'serie hecha' : 'series hechas'}</span></p>
      </header>
      ${(() => {
        const ex = a.extras || {};
        const started = a.entries.some((e) => !e.kind && e.sets.some((x) => x.done));
        return !ex.warmup && !started && a.entries.length
          ? extraOffer(
              'warmup',
              '¿Calentamiento de cardio?',
              '8 minutos suaves en bici o caminadora, a un ritmo en el que puedas hablar. Sube la temperatura y prepara las articulaciones sin cansarte.',
              'Sí, añadir'
            )
          : '';
      })()}
      <ol class="stack">${a.entries.map(entryHTML).join('')}</ol>
      ${a.entries.length ? '' : '<p class="empty">Añade el primer ejercicio para empezar a registrar.</p>'}
      ${(() => {
        const ex = a.extras || {};
        if (!(isShortDay(a) || a.showExtras)) {
          return a.entries.length && (!ex.stretch || !ex.intervals)
            ? '<button class="btn link extra-more" data-action="extra-show">Añadir estiramientos o cardio de rendimiento</button>'
            : '';
        }
        const n = stretchesFor(a).length;
        return (
          (ex.intervals
            ? ''
            : extraOffer(
                'intervals',
                '¿Cardio de rendimiento?',
                '8 rondas de 30 s fuerte + 60 s suave en bici (12 min). Mejora tu capacidad aeróbica y la recuperación entre series, sin el volumen que resta fuerza. No es para quemar grasa.',
                'Sí, añadir intervalos'
              )) +
          (ex.stretch
            ? ''
            : extraOffer(
                'stretch',
                '¿Estiramientos de flexibilidad?',
                `${isShortDay(a) ? 'Hoy es un día corto. ' : ''}${n} estiramientos para los músculos que trabajaste, 2 × 30 s cada uno (unos 8 min).`,
                'Sí, añadir estiramientos'
              ))
        );
      })()}
      <div class="actions">
        <button class="btn" data-action="pick-for-workout">Añadir ejercicio</button>
        <button class="btn primary" data-action="finish-workout">Terminar y guardar</button>
      </div>
      <button class="btn link danger" data-action="discard-workout">Descartar entrenamiento</button>
    </section>`;
}

/* ---------- avance automático y peso repetido ---------- */

// Copia el peso a las series siguientes que siguen vacías o que se llenaron solas.
// Se detiene en la primera serie hecha o con un peso que escribiste a mano:
// desde ahí manda ese peso.
function spreadWeight(en, si, ei) {
  const w = en.sets[si].w;
  for (let j = si + 1; j < en.sets.length; j++) {
    const o = en.sets[j];
    if (o.done || !(o.w === '' || o.w == null || o.wAuto)) break;
    o.w = w;
    o.wAuto = w !== '' && w != null;
    const inp = $(`input[data-ei="${ei}"][data-si="${j}"][data-f="w"]`);
    if (inp) {
      inp.value = w ?? '';
      inp.classList.toggle('auto', o.wAuto);
    }
  }
}

// El siguiente ejercicio sin terminar: primero los de abajo y luego los de arriba.
function nextOpenEntry(a, from) {
  const n = a.entries.length;
  for (let k = 1; k < n; k++) {
    const i = (from + k) % n;
    if (!entryDone(a.entries[i]) && !(a.entries[i].kind === 'cardio' && i < from)) return i;
  }
  return -1;
}

// ¿Terminaste todo? Cuentan las series de fuerza, los estiramientos y el cardio
// de rendimiento. El calentamiento no hace falta marcarlo.
function workoutComplete(a) {
  const main = a.entries.filter((e) => e.kind !== 'cardio');
  return main.some((e) => !e.kind) && main.every(entryDone);
}

let celebrateAfterRest = false;

function maybeCelebrate() {
  const a = state.active;
  if (!a || a.celebrated || !workoutComplete(a)) return;
  a.celebrated = true;
  saveActive();
  if (restEnd > Date.now()) celebrateAfterRest = true; // primero termina el estiramiento o la ronda
  else setTimeout(celebrate, 350);
}

function cheer() {
  if (wantsSound()) {
    ensureAudio();
    [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.16, i * 0.12, 0.22));
    beep(1319, 0.45, 0.52, 0.22);
  }
  if (wantsVibe() && navigator.vibrate) navigator.vibrate([120, 60, 120, 60, 300]);
}

function celebrate() {
  const a = state.active;
  if (!a) return;
  const strength = a.entries.filter((e) => !e.kind);
  const sets = strength.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0);
  const volume = strength.reduce((n, e) => n + e.sets.filter((x) => x.done).reduce((m, x) => m + (num(x.w) || 0) * (num(x.r) || 0), 0), 0);
  const mins = Math.round((Date.now() - new Date(a.startedAt).getTime()) / 60000);
  cheer();
  sheet(`
    <div class="celebrate" style="--cele-img:url('${h(splashImg())}')">
      <button class="icon-btn cele-x" data-action="close-sheet" aria-label="Cerrar">${ICON.x}</button>
      <div class="cele-badge" aria-hidden="true">${ICON.trophy}</div>
      <h2>¡Bien hecho, inge!</h2>
      <p>Terminaste todos los ejercicios de hoy.</p>
      <div class="cele-stats">
        <div><b>${strength.length}</b><span>ejercicios</span></div>
        <div><b>${sets}</b><span>series</span></div>
        <div><b>${fmtNum.format(Math.round(volume))}</b><span>${h(state.settings.unit)} movidos</span></div>
        <div><b>${mins}</b><span>minutos</span></div>
      </div>
      <div class="actions">
        <button class="btn primary wide" data-action="cele-finish">Terminar y guardar</button>
        <button class="btn wide" data-action="close-sheet">Seguir entrenando</button>
      </div>
    </div>`);
}

function scrollToEntry(i) {
  requestAnimationFrame(() => {
    const li = $$('.workout .stack > li')[i];
    if (!li) return;
    // Debajo del encabezado fijo (nombre de la rutina y reloj).
    const head = $('.workout .view-head');
    const top = li.getBoundingClientRect().top + window.scrollY - (head ? head.getBoundingClientRect().bottom : 0) - 10;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  });
}

let ticker;
function startTicker() {
  clearInterval(ticker);
  ticker = setInterval(() => {
    const el = $('#elapsed');
    if (el && state.active) el.textContent = fmtDur((Date.now() - new Date(state.active.startedAt).getTime()) / 1000);
  }, 1000);
}

/* ---------- temporizador de descanso ----------
   Arranca al marcar una serie. Pita en los 3 últimos segundos y, al terminar,
   suena una alarma y vibra (según Ajustes). El sonido se genera con Web Audio,
   sin archivos. */

let restEnd = 0;
let restTotal = 0;
let restTimer;
let restBeeped = 0;
let audioCtx;

function ensureAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch {
    audioCtx = null;
  }
}

function beep(freq, dur, at = 0, vol = 0.3) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime + at;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const wantsSound = () => ['both', 'sound'].includes(state.settings.alarm);
const wantsVibe = () => ['both', 'vibrate'].includes(state.settings.alarm);

function countdownBeep() {
  if (wantsSound()) beep(660, 0.12, 0, 0.18);
}

function playAlarm(vibrateOnly = false) {
  if (wantsSound() && !vibrateOnly) {
    ensureAudio();
    for (let r = 0; r < 3; r++) {
      const o = r * 0.75;
      beep(880, 0.14, o);
      beep(880, 0.14, o + 0.2);
      beep(1320, 0.3, o + 0.4);
    }
  }
  if (wantsVibe() && navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 700]);
}

/* ---------- alarma con la app en segundo plano ----------
   force: durante el descanso suena un audio (silencio con la alarma al final).
          Android mantiene la app activa mientras hay audio, aunque salgas de ella.
   soft:  la alarma se programa en el reloj de audio (no pausa tu música).
   off:   la alarma la dispara la app cuando está en pantalla. */

let bgMode = null; // 'force' | 'soft' mientras hay un descanso con alarma programada
let bgAudio = null;
let bgUrl = null;
let scheduled = [];

// WAV de 8 kHz: un ruido inaudible (para que el celular no lo trate como silencio)
// con los pitidos de cuenta atrás y la alarma.
function restWav(secs, final, sound) {
  const SR = 8000;
  const tail = final === 'alarm' ? 2.4 : 0.5;
  const n = Math.ceil((secs + tail) * SR);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, SR * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  const pcm = new Int16Array(buf, 44, n);
  for (let i = 0; i < n; i++) pcm[i] = i & 1 ? 2 : -2;
  const tone = (f, at, dur, vol) => {
    const s0 = Math.floor(at * SR);
    const len = Math.floor(dur * SR);
    for (let i = 0; i < len && s0 + i < n; i++) {
      if (s0 + i < 0) continue;
      const env = Math.min(1, i / 80, (len - i) / 160);
      const t = i / SR;
      const x = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(6 * Math.PI * f * t);
      pcm[s0 + i] = Math.max(-32767, Math.min(32767, pcm[s0 + i] + x * vol * 25000 * env));
    }
  };
  if (sound) {
    for (const k of [3, 2, 1]) if (secs - k > 0) tone(660, secs - k, 0.12, 0.45);
    if (final === 'alarm') {
      for (let r = 0; r < 3; r++) {
        const o = secs + r * 0.75;
        tone(880, o, 0.14, 0.75);
        tone(880, o + 0.2, 0.14, 0.75);
        tone(1320, o + 0.4, 0.3, 0.75);
      }
    } else tone(1320, secs, 0.35, 0.75);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function bgStop() {
  for (const o of scheduled) {
    try {
      o.stop();
    } catch {}
  }
  scheduled = [];
  if (bgAudio) {
    bgAudio.pause();
    bgAudio.removeAttribute('src');
  }
  if (bgUrl) URL.revokeObjectURL(bgUrl);
  bgUrl = null;
  bgMode = null;
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    } catch {}
  }
}

// Programa la alarma del descanso que empieza ahora y dura secs.
function bgStart(secs, final) {
  bgStop();
  const mode = state.settings.bgAlarm || 'force';
  if (mode === 'off' || !(secs > 0)) return;
  const sound = wantsSound();
  if (mode === 'soft') {
    askNotifOnce();
    ensureAudio();
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    const at = (f, when, dur, vol) => {
      if (when < 0) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = f;
      const t = t0 + when;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      scheduled.push(osc);
    };
    // Un tono grave casi inaudible durante el descanso: el navegador trata la app como
    // «con sonido» y no la congela tan pronto. No toma el control del audio: tu música sigue.
    try {
      const hum = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      hum.frequency.value = 20;
      g.gain.value = 0.004;
      hum.connect(g).connect(audioCtx.destination);
      hum.start(t0);
      hum.stop(t0 + secs + 3);
      scheduled.push(hum);
    } catch {}
    if (!sound) return; // sin sonido: solo la notificación y la vibración
    for (const k of [3, 2, 1]) at(660, secs - k, 0.12, 0.18);
    if (final === 'alarm') {
      for (let r = 0; r < 3; r++) {
        const o = secs + r * 0.75;
        at(880, o, 0.14, 0.3);
        at(880, o + 0.2, 0.14, 0.3);
        at(1320, o + 0.4, 0.3, 0.3);
      }
    } else at(1320, secs, 0.35, 0.3);
    bgMode = 'soft';
    return;
  }
  // force
  try {
    if (!bgAudio) {
      bgAudio = new Audio();
      bgAudio.addEventListener('ended', () => {
        if ('mediaSession' in navigator) {
          try {
            navigator.mediaSession.playbackState = 'none';
            navigator.mediaSession.metadata = null;
          } catch {}
        }
      });
    }
    bgUrl = URL.createObjectURL(restWav(secs, final, sound));
    bgAudio.src = bgUrl;
    bgMode = 'force';
    bgAudio.play().catch(() => {
      bgMode = null; // el navegador no dejó reproducir: suena la alarma normal
    });
    if ('mediaSession' in navigator && typeof MediaMetadata === 'function') {
      const ms = navigator.mediaSession;
      ms.metadata = new MediaMetadata({ title: restLabel, artist: 'GYM · descanso', artwork: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] });
      ms.playbackState = 'playing';
      try {
        ms.setPositionState({ duration: secs, position: 0, playbackRate: 1 });
      } catch {}
      // En la notificación, pausa = saltar el descanso.
      for (const act of ['pause', 'stop']) {
        try {
          ms.setActionHandler(act, () => stopRest());
        } catch {}
      }
    }
  } catch {
    bgMode = null;
  }
}

const notifOK = () => 'Notification' in window && Notification.permission === 'granted';
function notifLabel() {
  if (!('Notification' in window)) return 'Notificaciones no disponibles';
  if (Notification.permission === 'granted') return 'Notificación activada ✓';
  if (Notification.permission === 'denied') return 'Notificaciones bloqueadas';
  return 'Avisar también con notificación';
}

async function notifyRestEnd() {
  if (!notifOK() || document.visibilityState === 'visible' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('¡Descanso terminado!', {
      body: restEndLabel,
      tag: 'gym-rest',
      renotify: true,
      icon: 'icons/icon-192.png',
      vibrate: wantsVibe() ? [400, 150, 400, 150, 700] : undefined,
      silent: false,
      actions: [{ action: 'dismiss', title: 'Omitir' }],
    });
    // Se quita sola a los 5 s: no hace falta entrar a la app para apagarla.
    setTimeout(async () => {
      try {
        for (const n of await reg.getNotifications({ tag: 'gym-rest' })) if (n.title === '¡Descanso terminado!') n.close();
      } catch {}
    }, 5000);
  } catch {}
}

// La primera vez que descansas con este modo se pide permiso para notificar (viene de un toque).
function askNotifOnce() {
  try {
    if (!('Notification' in window) || Notification.permission !== 'default' || localStorage.getItem('gym-notif-asked')) return;
    localStorage.setItem('gym-notif-asked', '1');
    Notification.requestPermission().then((p) => {
      if (p === 'granted') toast('Listo: te avisaré con una notificación cuando termine el descanso.', 5000);
    });
  } catch {}
}

// Al salir de la app durante el descanso: notificación silenciosa con la hora a la que termina.
async function notifyRestRunning() {
  if (!notifOK() || !restEnd || restEnd <= Date.now() || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const at = new Date(restEnd).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    await reg.showNotification(`${restLabel} hasta las ${at}`, {
      body: 'Te aviso cuando termine. Toca para volver a GYM.',
      tag: 'gym-rest',
      icon: 'icons/icon-192.png',
      silent: true,
      actions: [{ action: 'skip-rest', title: 'Omitir descanso' }],
    });
  } catch {}
}

async function clearRestNotif() {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    for (const n of await reg.getNotifications({ tag: 'gym-rest' })) n.close();
  } catch {}
}

let restLabel = 'Descanso';
let restEndLabel = '¡A la siguiente serie!';
let restNext = null;

// secs: duración. opts.label: texto durante la cuenta; opts.next: fase siguiente
// ({ secs, label }), que empieza sola; opts.endLabel: texto al terminar.
function startRest(secs = Number(state.settings.rest), opts = {}) {
  if (!secs) return;
  ensureAudio(); // se activa aquí porque viene de un toque del usuario
  restLabel = opts.label || 'Descanso';
  restEndLabel = opts.endLabel || '¡A la siguiente serie!';
  restNext = opts.next || null;
  restTotal = secs;
  restEnd = Date.now() + secs * 1000;
  restBeeped = 0;
  bgStart(secs, restNext ? 'phase' : 'alarm');
  $('#rest').hidden = false;
  $('#rest').classList.remove('over');
  tickRest();
  clearInterval(restTimer);
  restTimer = setInterval(tickRest, 200);
}

function tickRest() {
  const ms = restEnd - Date.now();
  const left = Math.ceil(ms / 1000);
  const pct = restTotal ? Math.max(0, Math.min(1, ms / (restTotal * 1000))) : 0;
  $('#rest-progress').style.width = `${(pct * 100).toFixed(1)}%`;
  if (left <= 0 && restNext && ms > -10000) {
    // Cambio de fase (intervalos): pitido largo y sigue la siguiente.
    const next = restNext;
    if (wantsSound() && !bgMode) beep(1320, 0.35, 0, 0.3);
    if (wantsVibe() && navigator.vibrate) navigator.vibrate(300);
    startRest(next.secs, { label: next.label, next: next.next, endLabel: restEndLabel });
    return;
  }
  if (left <= 0) {
    clearInterval(restTimer);
    $('#rest-time').textContent = '0:00';
    $('#rest-label').textContent = restEndLabel;
    $('#rest').classList.add('over');
    // Si el celular tuvo la app en pausa mucho rato, no sonar con retraso.
    if (ms > -10000) {
      playAlarm(!!bgMode); // con la alarma programada solo falta la vibración
      notifyRestEnd();
    }
    if (celebrateAfterRest) {
      celebrateAfterRest = false;
      setTimeout(celebrate, 1200);
    }
    const end = restEnd;
    setTimeout(() => {
      if (restEnd === end) $('#rest').hidden = true;
    }, 8000);
    return;
  }
  if (left <= 3 && left !== restBeeped) {
    restBeeped = left;
    if (!bgMode) countdownBeep();
  }
  $('#rest-label').textContent = restLabel;
  $('#rest-time').textContent = fmtDur(left);
}

function addRest(secs) {
  ensureAudio();
  if (restEnd <= Date.now()) {
    startRest(secs);
    return;
  }
  restEnd += secs * 1000;
  restTotal += secs;
  restBeeped = 0;
  if (bgMode || (state.settings.bgAlarm || 'force') !== 'off') bgStart((restEnd - Date.now()) / 1000, restNext ? 'phase' : 'alarm');
  tickRest();
}

function stopRest() {
  clearInterval(restTimer);
  restEnd = 0;
  bgStop();
  clearRestNotif();
  $('#rest').hidden = true;
  if (celebrateAfterRest) {
    celebrateAfterRest = false;
    setTimeout(celebrate, 200);
  }
}

// Mantener la pantalla encendida durante el entrenamiento (si el navegador lo permite).
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

/* ---------- terminar entrenamiento ---------- */

async function finishWorkout() {
  const a = state.active;
  const entries = a.entries
    .map((e) =>
      e.kind
        ? {
            kind: e.kind,
            exId: e.exId,
            name: e.name,
            sets: e.sets
              .filter((s) => s.done)
              .map((s) => (e.kind === 'cardio' ? { min: num(s.min) || 0 } : e.kind === 'stretch' ? { secs: s.secs || 30 } : { secs: 90 })),
          }
        : {
            exId: e.exId,
            name: e.name,
            reps: e.repsHint || '',
            sets: e.sets.filter((s) => s.done).map((s) => ({ w: num(s.w) || 0, r: num(s.r) || 0 })),
          }
    )
    .filter((e) => e.sets.length);

  if (!entries.length) {
    if (await ask('No marcaste ninguna serie como hecha. ¿Descartar este entrenamiento?', 'Descartar')) await endWorkout();
    return;
  }

  // Récords: mejor peso por encima del máximo anterior.
  const records = [];
  for (const e of entries) {
    if (e.kind) continue;
    const prevBest = Math.max(0, ...exerciseHistory(e.exId).map((x) => x.best));
    const best = Math.max(...e.sets.map((s) => s.w));
    if (best > 0 && prevBest > 0 && best > prevBest) records.push({ name: e.name, best });
  }

  const end = new Date();
  const session = {
    date: a.startedAt,
    endedAt: end.toISOString(),
    durationSec: Math.round((end - new Date(a.startedAt)) / 1000),
    routineId: a.routineId,
    routineName: a.routineName || 'Entrenamiento libre',
    entries,
  };
  session.id = await db.put('sessions', session);
  state.sessions.unshift(session);
  await endWorkout();
  askPersistence();

  const { sets, volume } = sessionStats(session);
  sheet(`
    ${sheetHead('Entrenamiento guardado')}
    <div class="summary">
      <div><span class="big">${minutes(session.durationSec)}</span><span class="muted small">duración</span></div>
      <div><span class="big">${sets}</span><span class="muted small">series</span></div>
      <div><span class="big">${fmtNum.format(volume)}</span><span class="muted small">${state.settings.unit} levantados</span></div>
    </div>
    ${
      records.length
        ? `<h3>Nuevos récords</h3><ul class="records">${records
            .map((r) => `<li><span>${h(r.name)}</span><strong>${fmtNum.format(r.best)} ${state.settings.unit}</strong></li>`)
            .join('')}</ul>`
        : ''
    }
    ${
      session.routineId
        ? ''
        : `<div class="card save-as">
        <label class="field"><span>¿Guardar estos ejercicios como rutina?</span>
          <input id="new-routine-name" maxlength="40" placeholder="Ej. Full body" autocomplete="off"></label>
        <button class="btn wide" data-action="save-as-routine" data-sid="${session.id}">Guardar como rutina</button>
      </div>`
    }
    <div class="actions"><button class="btn primary wide" data-action="close-sheet">Listo</button></div>
  `);
}

async function endWorkout() {
  state.active = null;
  clearInterval(ticker);
  stopRest();
  keepAwake(false);
  await saveActive();
  render();
}

/* ---------- historial y rendimiento ---------- */

function sessionStats(s) {
  const sets = s.entries.reduce((n, e) => n + (e.kind ? 0 : e.sets.length), 0);
  const volume = s.entries.reduce((n, e) => n + e.sets.reduce((m, x) => m + (num(x.w) || 0) * (num(x.r) || 0), 0), 0);
  return { sets, volume };
}

// Fuerza estimada: fórmula de Epley, fiable hasta unas 12-15 repeticiones.
const e1rm = (w, r) => {
  w = num(w);
  r = num(r);
  if (!(w > 0) || !(r > 0) || r > 15) return 0;
  return r === 1 ? w : w * (1 + r / 30);
};
const bestE1rm = (sets) => Math.max(0, ...sets.map((x) => e1rm(x.w, x.r)));

const PERIODS = [
  ['7', '7 días', 7],
  ['30', '30 días', 30],
  ['90', '3 meses', 90],
  ['all', 'Todo', 0],
];
const periodDays = () => (PERIODS.find((p) => p[0] === state.period) || PERIODS[1])[2];

// Sesiones dentro del periodo; offset 1 da el periodo anterior, para comparar.
function sessionsIn(days, offset = 0) {
  if (!days) return offset ? [] : state.sessions;
  const end = Date.now() - offset * days * 86400000;
  const start = end - days * 86400000;
  return state.sessions.filter((s) => {
    const t = new Date(s.date).getTime();
    return t > start && t <= end;
  });
}

const REGION_OF = {
  pecho: 'pecho', hombros: 'hombros', biceps: 'biceps', braquial: 'biceps', triceps: 'triceps',
  abdomen: 'abdomen', oblicuos: 'oblicuos', serrato: 'oblicuos', dorsales: 'dorsales', trapecio: 'trapecio',
  'espalda baja': 'lumbar', lumbares: 'lumbar', gluteos: 'gluteos', cuadriceps: 'cuadriceps',
  isquiotibiales: 'isquios', gemelos: 'gemelos', soleo: 'gemelos',
};
const REGION_LABEL = {
  pecho: 'Pecho', hombros: 'Hombros', trapecio: 'Trapecio', biceps: 'Bíceps', triceps: 'Tríceps',
  abdomen: 'Abdomen', oblicuos: 'Oblicuos', dorsales: 'Dorsales', lumbar: 'Zona lumbar',
  gluteos: 'Glúteos', cuadriceps: 'Cuádriceps', isquios: 'Isquiotibiales', gemelos: 'Gemelos',
};
// Para ejercicios sin músculos definidos (por ejemplo, los creados por ti).
const CATEGORY_REGIONS = {
  Pecho: ['pecho'], Espalda: ['dorsales'], Piernas: ['cuadriceps', 'gluteos'], Hombros: ['hombros'],
  Brazos: ['biceps', 'triceps'], Abdomen: ['abdomen'], Pantorrillas: ['gemelos'],
  Cardio: ['cuadriceps', 'gemelos'],
};
const BACK_REGIONS = new Set(['dorsales', 'triceps', 'lumbar', 'gluteos', 'isquios', 'gemelos']);

// Silueta con los músculos de un ejercicio: principal en tono fuerte, secundarios en claro.
// Se usa como imagen cuando el ejercicio no tiene foto.
function exerciseBody(e, { mini = false } = {}) {
  const { primary, secondary } = regionsFor(e);
  if (!primary.length) return '';
  const load = {};
  for (const r of secondary) load[r] = 2;
  for (const r of primary) load[r] = 5;
  const backFirst = primary.filter((r) => BACK_REGIONS.has(r)).length > primary.length / 2;
  const label = `Músculos que trabaja: ${primary.map((r) => REGION_LABEL[r]).join(', ')}`;
  return bodyMap(load, { only: mini ? (backFirst ? 'back' : 'front') : null, label, plain: true });
}

function regionsFor(exOrId) {
  const e = typeof exOrId === 'object' ? exOrId : state.exMap.get(exOrId);
  if (!e) return { primary: [], secondary: [] };
  const map = (list) => [...new Set((list || []).map((m) => REGION_OF[norm(m)]).filter(Boolean))];
  let primary = map(e.muscles);
  if (!primary.length) primary = CATEGORY_REGIONS[e.category] || [];
  const secondary = map(e.musclesSecondary).filter((r) => !primary.includes(r));
  return { primary, secondary };
}

// Carga por músculo: 1 punto por serie si es músculo principal, medio si es secundario.
function muscleLoad(sessions) {
  const load = {};
  for (const s of sessions) {
    for (const e of s.entries) {
      if (e.kind) continue; // estiramientos y cardio no cuentan como trabajo de fuerza
      const n = e.sets.length;
      const { primary, secondary } = regionsFor(e.exId);
      for (const r of primary) load[r] = (load[r] || 0) + n;
      for (const r of secondary) load[r] = (load[r] || 0) + n * 0.5;
    }
  }
  return load;
}

/* Lámina de músculos (historial): el dibujo en gris y cada grupo pintado de
   amarillo a rojo según las series. Zonas medidas sobre la imagen (813 × 1087). */
const ANAT_IMG = 'icons/musculos.webp';
const ANAT_W = 813;
const ANAT_H = 1087;
const ANAT_ZONES = {
  pecho: [[165, 345, 48, 35], [265, 345, 48, 35]],
  hombros: [[90, 345, 30, 40], [340, 345, 30, 40], [500, 330, 32, 40], [740, 330, 32, 40]],
  trapecio: [[165, 290, 25, 12], [265, 290, 25, 12], [620, 330, 62, 68]],
  biceps: [[75, 425, 20, 45], [355, 425, 20, 45]],
  triceps: [[480, 430, 22, 50], [760, 430, 22, 50]],
  abdomen: [[215, 450, 40, 75]],
  oblicuos: [[150, 470, 15, 45], [280, 470, 15, 45]],
  dorsales: [[565, 430, 45, 60], [680, 430, 45, 60]],
  lumbar: [[620, 500, 30, 35]],
  gluteos: [[575, 575, 48, 52], [668, 575, 48, 52]],
  cuadriceps: [[160, 690, 42, 100], [270, 690, 42, 100]],
  isquios: [[565, 720, 40, 85], [675, 720, 40, 85]],
  gemelos: [[135, 880, 22, 65], [295, 880, 22, 65], [545, 870, 38, 70], [695, 870, 38, 70]],
};
const ANAT_HAIR = [[215, 150, 115, 125], [620, 135, 115, 130]];

function anatomyMap(load) {
  const max = Math.max(0, ...Object.values(load));
  const level = (k) => (load[k] ? Math.max(1, Math.ceil((5 * load[k]) / max)) : 0);
  state.lastLoad = load;
  const heat = (blurId) => `
    <svg viewBox="0 0 ${ANAT_W} ${ANAT_H}" aria-hidden="true"><defs><filter id="${blurId}"><feGaussianBlur stdDeviation="9"/></filter></defs>
      <g filter="url(#${blurId})">${Object.entries(ANAT_ZONES)
        .filter(([k]) => level(k))
        .map(([k, list]) => list.map(([x, y, rx, ry]) => `<ellipse class="h${level(k)}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`).join(''))
        .join('')}</g></svg>`;
  const hit = Object.entries(ANAT_ZONES)
    .map(([k, list]) =>
      list.map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" data-action="muscle-info" data-k="${k}"><title>${REGION_LABEL[k]}</title></ellipse>`).join('')
    )
    .join('');
  const worked = Object.keys(ANAT_ZONES).filter(level).map((k) => REGION_LABEL[k]);
  return `
    <div class="anat" role="img" aria-label="Músculos trabajados: ${h(worked.join(', ') || 'ninguno')}">
      <img class="anat-base" src="${ANAT_IMG}" alt="" decoding="async">
      <div class="anat-heat">${heat('anatB1')}</div>
      <div class="anat-heat anat-heat2">${heat('anatB2')}</div>
      <svg class="anat-hair" viewBox="0 0 ${ANAT_W} ${ANAT_H}" aria-hidden="true"><defs><filter id="anatHB"><feGaussianBlur stdDeviation="12"/></filter><mask id="anatHM" maskUnits="userSpaceOnUse" x="0" y="0" width="${ANAT_W}" height="${ANAT_H}"><g filter="url(#anatHB)">${ANAT_HAIR.map(
        ([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff"/>`
      ).join('')}</g></mask></defs><image href="${ANAT_IMG}" width="${ANAT_W}" height="${ANAT_H}" mask="url(#anatHM)"/></svg>
      <svg class="anat-hit" viewBox="0 0 ${ANAT_W} ${ANAT_H}">${hit}</svg>
    </div>
    <div class="anat-sides" aria-hidden="true"><span>Frente</span><span>Espalda</span></div>`;
}

function bodyMap(load, { only = null, label = 'Mapa del cuerpo con los músculos más trabajados', plain = false } = {}) {
  const max = Math.max(0, ...Object.values(load));
  const level = (k) => (load[k] ? Math.max(1, Math.ceil((5 * load[k]) / max)) : 0);
  const tip = (k) =>
    plain ? `${REGION_LABEL[k]}${load[k] === 5 ? ': principal' : load[k] ? ': secundario' : ''}` : `${REGION_LABEL[k]}: ${load[k] ? `${fmtNum.format(load[k])} series` : 'sin trabajar'}`;
  const m = (k, shapes) => `<g class="m h${level(k)}"><title>${tip(k)}</title>${shapes}</g>`;
  const E = (x, y, rx, ry) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
  const both = (f) => f(-1) + f(1);

  const figure = (cx, back) => {
    const base = `<g class="base">
      <circle cx="${cx}" cy="22" r="13"/>
      <rect x="${cx - 6}" y="32" width="12" height="12" rx="3"/>
      <path d="M${cx - 27},47 Q${cx},40 ${cx + 27},47 L${cx + 24},122 Q${cx},128 ${cx - 24},122 Z"/>
      <path d="M${cx - 24},118 L${cx + 24},118 L${cx + 23},142 Q${cx},150 ${cx - 23},142 Z"/>
      ${both(
        (s) =>
          E(cx + s * 34, 76, 8.5, 21) +
          E(cx + s * 38, 113, 6.5, 18) +
          `<circle cx="${cx + s * 40}" cy="135" r="5"/>` +
          E(cx + s * 12, 170, 11.5, 31) +
          E(cx + s * 12, 228, 7.5, 27) +
          E(cx + s * 13, 258, 7, 4)
      )}
    </g>`;
    if (!back) {
      return (
        base +
        m('trapecio', both((s) => `<path d="M${cx + s * 5},41 L${cx + s * 21},47 L${cx + s * 6},47 Z"/>`)) +
        m('hombros', both((s) => E(cx + s * 31, 57, 9, 10))) +
        m('pecho', both((s) => `<path d="M${cx + s * 2},51 L${cx + s * 22},50 Q${cx + s * 27},63 ${cx + s * 20},73 Q${cx + s * 10},77 ${cx + s * 2},73 Z"/>`)) +
        m('biceps', both((s) => E(cx + s * 34, 81, 6, 13))) +
        m('abdomen', `<rect x="${cx - 9}" y="79" width="18" height="40" rx="5"/>`) +
        m('oblicuos', both((s) => `<path d="M${cx + s * 12},80 L${cx + s * 21},79 L${cx + s * 21},110 L${cx + s * 12},116 Z"/>`)) +
        m('cuadriceps', both((s) => E(cx + s * 12, 167, 9.5, 26)))
      );
    }
    return (
      base +
      m('trapecio', `<path d="M${cx - 5},37 L${cx + 5},37 L${cx + 22},48 L${cx},86 L${cx - 22},48 Z"/>`) +
      m('dorsales', both((s) => `<path d="M${cx + s * 22},54 Q${cx + s * 25},82 ${cx + s * 13},106 L${cx + s * 4},98 L${cx + s * 4},80 L${cx + s * 16},60 Z"/>`)) +
      m('hombros', both((s) => E(cx + s * 31, 57, 9, 10))) +
      m('triceps', both((s) => E(cx + s * 34, 81, 6, 13))) +
      m('lumbar', `<rect x="${cx - 9}" y="99" width="18" height="19" rx="5"/>`) +
      m('gluteos', both((s) => E(cx + s * 11, 133, 11, 11))) +
      m('isquios', both((s) => E(cx + s * 12, 172, 9.5, 24))) +
      m('gemelos', both((s) => E(cx + s * 12, 223, 7, 18)))
    );
  };

  if (only) {
    return `<svg class="body-map mini" viewBox="${only === 'back' ? '160 2 100 270' : '20 2 100 270'}" role="img" aria-label="${h(label)}">${figure(
      only === 'back' ? 210 : 70,
      only === 'back'
    )}</svg>`;
  }
  return `
    <svg class="body-map" viewBox="0 0 280 290" role="img" aria-label="${h(label)}">
      ${figure(70, false)}
      ${figure(210, true)}
      <text x="70" y="284" text-anchor="middle">Frente</text>
      <text x="210" y="284" text-anchor="middle">Espalda</text>
    </svg>`;
}

function deltaHTML(now, before, unit = '%') {
  if (!before) return '';
  const pct = Math.round(((now - before) / before) * 100);
  if (!pct) return '<span class="delta same">igual que antes</span>';
  return `<span class="delta ${pct > 0 ? 'up' : 'down'}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}${unit}</span>`;
}

function weeklyVolume(weeks = 8) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // lunes de esta semana
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const from = new Date(start.getTime() - i * 7 * 86400000);
    const to = from.getTime() + 7 * 86400000;
    const value = state.sessions
      .filter((s) => {
        const t = new Date(s.date).getTime();
        return t >= from.getTime() && t < to;
      })
      .reduce((n, s) => n + sessionStats(s).volume, 0);
    out.push({ from, value, current: i === 0 });
  }
  return out;
}

function weeklyChart(data) {
  const max = Math.max(...data.map((d) => d.value));
  if (!max) return '<p class="muted small">Aún no hay volumen registrado en las últimas semanas.</p>';
  const W = 320;
  const H = 130;
  const top = 18;
  const bottom = 22;
  const gap = 8;
  const bw = (W - gap * (data.length - 1)) / data.length;
  const fmtShort = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
  return `
    <svg class="week-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Volumen levantado por semana en las últimas ${data.length} semanas">
      <line class="axis" x1="0" y1="${H - bottom}" x2="${W}" y2="${H - bottom}"/>
      ${data
        .map((d, i) => {
          const x = i * (bw + gap);
          const bh = Math.max(d.value ? 3 : 0, ((H - top - bottom) * d.value) / max);
          const y = H - bottom - bh;
          return `
          <g class="${d.current ? 'cur' : ''}">
            <title>Semana del ${fmtShort.format(d.from)}: ${fmtNum.format(d.value)} ${state.settings.unit}</title>
            <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4"/>
            ${d.value === max ? `<text class="val" x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle">${fmtNum.format(Math.round(d.value / 100) / 10)} t</text>` : ''}
            <text class="lbl" x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${i === data.length - 1 ? 'Esta' : h(fmtShort.format(d.from).replace('.', ''))}</text>
          </g>`;
        })
        .join('')}
    </svg>`;
}

// Mejor 1RM estimado de cada ejercicio en el periodo, comparado con la primera sesión del periodo.
function strengthRows(days) {
  const since = days ? Date.now() - days * 86400000 : 0;
  const rows = new Map();
  for (const s of state.sessions) {
    const t = new Date(s.date).getTime();
    for (const e of s.entries) {
      const v = bestE1rm(e.sets);
      if (!v) continue;
      const r = rows.get(e.exId) || { exId: e.exId, name: e.name, now: 0, first: 0, count: 0 };
      if (t >= since) {
        r.now = Math.max(r.now, v);
        r.first = v; // las sesiones van de la más reciente a la más antigua
        r.count++;
      }
      rows.set(e.exId, r);
    }
  }
  return [...rows.values()]
    .filter((r) => r.now)
    .sort((a, b) => b.count - a.count || b.now - a.now)
    .slice(0, 6);
}

/* ---------- días de descanso ----------
   Todo día del calendario sin ningún entrenamiento registrado cuenta como descanso.
   Hoy no cuenta todavía (aún puedes entrenar), ni los días antes de tu primer registro. */
const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const day0 = (t) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d;
};
const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const daysBetween = (a, b) => Math.round((day0(b) - day0(a)) / 86400000);

// Días del periodo con su estado: 'train', 'rest' o 'today' (hoy, aún sin registro).
function restStats(days, offset = 0) {
  if (!state.sessions.length) return null;
  const trained = new Set(state.sessions.map((x) => dayKey(x.date)));
  const today = day0(Date.now());
  const first = day0(Math.min(...state.sessions.map((x) => new Date(x.date).getTime())));
  const end = addDays(today, -offset * (days || 0));
  let start = days ? addDays(end, -(days - 1)) : first;
  if (start < first) start = first;
  if (end < start) return null;
  const list = [];
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const k = dayKey(d);
    list.push({ date: new Date(d), status: trained.has(k) ? 'train' : +d === +today ? 'today' : 'rest' });
  }
  const trainDays = list.filter((x) => x.status === 'train').length;
  const restDays = list.filter((x) => x.status === 'rest').length;
  // Rachas más largas dentro del periodo.
  let run = 0;
  let longestTrain = 0;
  let restRun = 0;
  let longestRest = 0;
  for (const x of list) {
    run = x.status === 'train' ? run + 1 : 0;
    restRun = x.status === 'rest' ? restRun + 1 : 0;
    longestTrain = Math.max(longestTrain, run);
    longestRest = Math.max(longestRest, restRun);
  }
  // Cuántos días seguidos entrenas, en promedio, antes de descansar.
  const runs = [];
  let r = 0;
  for (const x of list) {
    if (x.status === 'train') r++;
    else if (r) {
      if (x.status === 'rest') runs.push(r);
      r = 0;
    }
  }
  const avgRun = runs.length ? runs.reduce((n, g) => n + g, 0) / runs.length : null;
  const counted = trainDays + restDays;
  return { list, trainDays, restDays, longestTrain, longestRest, avgRun, perWeek: counted ? (restDays / counted) * 7 : 0, counted };
}

// Cómo vas hoy: días seguidos entrenando o descansando.
function restNow() {
  if (!state.sessions.length) return null;
  const trained = new Set(state.sessions.map((x) => dayKey(x.date)));
  const today = day0(Date.now());
  const trainedToday = trained.has(dayKey(today));
  let d = trainedToday ? today : addDays(today, -1);
  if (trained.has(dayKey(d))) {
    let n = 0;
    while (trained.has(dayKey(d))) {
      n++;
      d = addDays(d, -1);
    }
    return { kind: 'train', n, today: trainedToday };
  }
  const first = day0(Math.min(...state.sessions.map((x) => new Date(x.date).getTime())));
  let n = 0;
  while (!trained.has(dayKey(d)) && d >= first) {
    n++;
    d = addDays(d, -1);
  }
  return { kind: 'rest', n, today: false };
}

function restAdvice(now) {
  if (!now) return '';
  const next = nextRoutine();
  if (now.kind === 'train' && now.n >= 6) return `Llevas ${now.n} días seguidos entrenando. Tómate un día de descanso: el músculo crece mientras se recupera.`;
  if (now.kind === 'train') return now.today ? `Hoy entrenaste${now.n > 1 ? ` (${now.n} días seguidos)` : ''}.` : `Ayer entrenaste${now.n > 1 ? ` (${now.n} días seguidos)` : ''}. Hoy aún no hay registro.`;
  if (now.n >= 3) return `Llevas ${now.n} días de descanso. Buen momento para volver${next ? `: te toca ${next.name}` : ''}.`;
  return `${now.n === 1 ? 'Ayer fue día de descanso' : `Llevas ${now.n} días de descanso`}: el músculo necesita 48-72 h para recuperarse.`;
}

const WD = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const RS_LABEL = { train: 'entrenaste', rest: 'descanso', today: 'hoy, sin registro aún' };
// Clase de cada día (no se usa «rest»: ya es la barra del temporizador).
const rsCls = (st) => (st === 'rest' ? 'off' : st);

// Calendario del periodo: una fila para 7 días; semanas en columnas para periodos largos.
function restCalendar(rs, days) {
  const fmt = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });
  const cell = (x) => `<i class="rd ${rsCls(x.status)}" title="${h(fmt.format(x.date))}: ${RS_LABEL[x.status]}"></i>`;
  if (days === 7 && rs.list.length <= 7) {
    return `<div class="rest-strip">${rs.list
      .map((x) => `<div class="rs ${rsCls(x.status)}"><span class="small">${WD[x.date.getDay()]}</span>${cell(x)}<span class="small">${x.date.getDate()}</span></div>`)
      .join('')}</div>`;
  }
  return weeksCalendar(rs);
}

// Periodos largos: solo las últimas 3 semanas (de lunes a domingo), para que no se alargue.
// Los totales de arriba sí cuentan todo el periodo.
function weeksCalendar(rs) {
  const fmt = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });
  const today = day0(Date.now());
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const from = addDays(monday, -14);
  const list = rs.list.filter((x) => x.date >= from);
  if (!list.length) return '';
  const lead = (list[0].date.getDay() + 6) % 7; // la semana empieza en lunes
  const cells = [
    ...Array(lead).fill('<i class="rd blank"></i>'),
    ...list.map((x) => `<i class="rd ${rsCls(x.status)}" title="${h(fmt.format(x.date))}: ${RS_LABEL[x.status]}"><b>${x.date.getDate()}</b></i>`),
  ];
  return `
    <div class="rest-cal" style="--cell:36px">
      <div class="rest-cal-head small">${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="rest-cal-grid">${cells.join('')}</div>
    </div>
    ${rs.list.length > list.length ? '<p class="muted small cal-note">El calendario muestra las últimas 3 semanas; los totales cuentan todo el periodo.</p>' : ''}`;
}

// Periodos largos: un mes a la vez, con flechas para ir a los meses anteriores.
function monthCalendar(rs) {
  const fmtM = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' });
  const fmt = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });
  const byKey = new Map(rs.list.map((x) => [dayKey(x.date), x.status]));
  const first = rs.list[0].date;
  const today = day0(Date.now());
  const months = (today.getFullYear() - first.getFullYear()) * 12 + today.getMonth() - first.getMonth() + 1;
  const idx = Math.max(0, Math.min(months - 1, state.restMonth ?? months - 1));
  const m0 = new Date(first.getFullYear(), first.getMonth() + idx, 1);
  const lead = (m0.getDay() + 6) % 7; // la semana empieza en lunes
  const dim = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate();
  let t = 0;
  let r = 0;
  const cells = [...Array(lead).fill('<i class="rd blank"></i>')];
  for (let n = 1; n <= dim; n++) {
    const d = new Date(m0.getFullYear(), m0.getMonth(), n);
    const st = byKey.get(dayKey(d));
    if (st === 'train') t++;
    if (st === 'rest') r++;
    const cls = st ? rsCls(st) : d > today ? 'future' : 'out';
    const label = st ? RS_LABEL[st] : d > today ? 'aún no llega' : 'fuera del periodo';
    cells.push(`<i class="rd ${cls}" title="${h(fmt.format(d))}: ${label}"><b>${n}</b></i>`);
  }
  const name = fmtM.format(m0);
  return `
    <div class="rest-cal" style="--cell:36px">
      <div class="rest-month">
        <button class="icon-btn" data-action="rest-month" data-d="-1" aria-label="Mes anterior" ${idx === 0 ? 'disabled' : ''}>${ICON.back}</button>
        <div><strong>${h(name.charAt(0).toUpperCase() + name.slice(1))}</strong><span class="muted small">${t} ${t === 1 ? 'entrenado' : 'entrenados'} · ${r} de descanso</span></div>
        <button class="icon-btn flip" data-action="rest-month" data-d="1" aria-label="Mes siguiente" ${idx === months - 1 ? 'disabled' : ''}>${ICON.back}</button>
      </div>
      <div class="rest-cal-head small">${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="rest-cal-grid">${cells.join('')}</div>
    </div>`;
}

function restCardHTML(days) {
  const rs = restStats(days);
  if (!rs) return '';
  const prev = days ? restStats(days, 1) : null;
  const now = restNow();
  const fmt1 = (x) => fmtNum.format(Math.round(x * 10) / 10);
  return `
      <h2 class="section">Entrenamiento y descanso</h2>
      <div class="card rest-card">
        <div class="rest-top">
          <div><span class="big">${rs.trainDays}</span><span class="muted small">${rs.trainDays === 1 ? 'día entrenado' : 'días entrenados'}</span>${prev ? deltaHTML(rs.trainDays, prev.trainDays) : ''}</div>
          <div><span class="big">${rs.restDays}</span><span class="muted small">${rs.restDays === 1 ? 'día de descanso' : 'días de descanso'}</span></div>
        </div>
        ${restCalendar(rs, days)}
        <div class="rest-legend small"><span><i class="rd train"></i>Entrenaste</span><span><i class="rd off"></i>Descanso</span><span><i class="rd today"></i>Hoy</span></div>
        <ul class="rest-facts small">
          ${rs.counted >= 7 ? `<li>Descansas unos <b>${fmt1(rs.perWeek)} ${Math.round(rs.perWeek * 10) === 10 ? 'día' : 'días'} por semana</b>.</li>` : ''}
          ${rs.avgRun != null ? `<li>Sueles entrenar <b>${fmt1(rs.avgRun)} ${Math.round(rs.avgRun * 10) === 10 ? 'día' : 'días'} seguidos</b> antes de descansar.</li>` : ''}
          ${rs.longestTrain > 1 ? `<li>Racha más larga sin descansar: <b>${rs.longestTrain} días</b>.</li>` : ''}
          ${rs.longestRest > 1 ? `<li>Descanso más largo: <b>${rs.longestRest} días seguidos</b>.</li>` : ''}
        </ul>
        ${now ? `<p class="rest-now ${now.kind === 'train' && now.n >= 6 ? 'warn' : ''}">${h(restAdvice(now))}</p>` : ''}
        <p class="muted small">Cuenta como descanso todo día sin un entrenamiento registrado. Hoy se cuenta cuando termine el día.</p>
      </div>`;
}

function renderHistory() {
  if (!state.sessions.length) {
    return `
      <section class="view">
        <header class="view-head with-back">${backButton()}<h1>Historial</h1></header>
        <p class="empty">Cuando termines tu primer entrenamiento aparecerá aquí, con tu rendimiento y los músculos que más trabajaste.</p>
      </section>`;
  }
  const days = periodDays();
  const unit = state.settings.unit;
  const cur = sessionsIn(days);
  const prev = sessionsIn(days, 1);
  const sum = (list) =>
    list.reduce(
      (acc, s) => {
        const st = sessionStats(s);
        acc.sets += st.sets;
        acc.volume += st.volume;
        acc.time += s.durationSec || 0;
        return acc;
      },
      { sets: 0, volume: 0, time: 0 }
    );
  const a = sum(cur);
  const b = sum(prev);
  const load = muscleLoad(cur);
  const ranked = Object.entries(load).sort((x, y) => y[1] - x[1]);
  const untouched = Object.keys(REGION_LABEL).filter((k) => !load[k]);
  const strength = strengthRows(days);
  const prevLabel = days ? `vs los ${days === 90 ? '3 meses' : `${days} días`} anteriores` : '';

  const groups = new Map();
  for (const s of state.sessions) {
    const key = fmtMonth.format(new Date(s.date));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }

  return `
    <section class="view">
      <header class="view-head with-back">${backButton()}<h1>Historial</h1></header>

      <div class="chips period" role="group" aria-label="Periodo">
        ${PERIODS.map(([k, label]) => `<button class="chip plain" data-action="period" data-p="${k}" aria-pressed="${state.period === k}">${label}</button>`).join('')}
      </div>

      <div class="card stats">
        <div><span class="big">${cur.length}</span><span class="muted small">entrenamientos</span>${deltaHTML(cur.length, prev.length)}</div>
        <div><span class="big">${a.sets}</span><span class="muted small">series</span>${deltaHTML(a.sets, b.sets)}</div>
        <div><span class="big">${fmtNum.format(Math.round(a.volume))}</span><span class="muted small">${unit} de volumen</span>${deltaHTML(a.volume, b.volume)}</div>
        <div><span class="big">${Math.round(a.time / 3600) || '<1'}</span><span class="muted small">horas entrenando</span>${deltaHTML(a.time, b.time)}</div>
        ${prevLabel && prev.length ? `<p class="muted small stats-note">Las flechas comparan ${prevLabel}.</p>` : ''}
      </div>

      <h2 class="section">Músculos trabajados</h2>
      <div class="card muscles">
        ${
          cur.length
            ? `
          ${anatomyMap(load)}
          <div class="legend" aria-hidden="true"><span>Menos</span>${[1, 2, 3, 4, 5].map((n) => `<i class="h${n}"></i>`).join('')}<span>Más</span></div>
          <ol class="rank">
            ${ranked
              .slice(0, 5)
              .map(([k, v]) => `<li><span>${REGION_LABEL[k]}</span><span class="bar"><i style="width:${Math.round((v / ranked[0][1]) * 100)}%"></i></span><strong>${fmtNum.format(v)}</strong></li>`)
              .join('')}
          </ol>
          <p class="muted small">Series por músculo: 1 si es el músculo principal del ejercicio, 0,5 si trabaja como secundario.</p>
          ${untouched.length ? `<p class="untouched"><strong>Sin trabajar:</strong> ${untouched.map((k) => REGION_LABEL[k]).join(', ')}.</p>` : ''}`
            : '<p class="muted">No entrenaste en este periodo. Elige uno más largo para ver tu mapa.</p>'
        }
      </div>

      ${restCardHTML(days)}

      <h2 class="section">Volumen por semana</h2>
      <div class="card">${weeklyChart(weeklyVolume())}</div>

      <h2 class="section">Fuerza estimada</h2>
      <div class="card">
        ${
          strength.length
            ? `<ul class="strength">
            ${strength
              .map(
                (r) => `
              <li><button data-action="open-ex" data-id="${h(r.exId)}">
                <span class="s-name">${h(r.name)}</span>
                <strong>${fmtNum.format(Math.round(r.now * 2) / 2)} ${unit}</strong>
                ${r.count > 1 ? deltaHTML(r.now, r.first) : '<span class="delta same">una sola sesión</span>'}
              </button></li>`
              )
              .join('')}
          </ul>
          <p class="muted small">Es el peso que podrías levantar una vez (1RM), calculado con tus series de 1 a 15 repeticiones. La flecha compara tu mejor marca del periodo con la primera sesión del periodo.</p>`
            : '<p class="muted">Registra series con peso para ver tu fuerza estimada.</p>'
        }
      </div>

      ${(() => {
        const seen = new Map();
        for (const ss of cur) for (const e of ss.entries) if (!e.kind && e.sets.length && !seen.has(e.exId)) seen.set(e.exId, e.name);
        const rows = [...seen].slice(0, 10).map(([id, name]) => ({ id, name, a: analyzeExercise(id) }));
        if (!rows.length) return '';
        const count = (t) => rows.filter((r) => r.a.label === t).length;
        return `
      <h2 class="section">Tu progreso y siguiente paso</h2>
      <div class="card">
        <p class="small prog-sum">${[
          [count('Progresando'), 'progresando', 'progresando', 'up'],
          [count('Estable'), 'estable', 'estables', 'muted'],
          [count('Estancado'), 'estancado', 'estancados', 'warn'],
          [count('Bajando'), 'bajando', 'bajando', 'down'],
        ]
          .filter(([n]) => n)
          .map(([n, one, many, tone]) => `<span class="status s-${tone}">${n} ${n === 1 ? one : many}</span>`)
          .join(' ')}</p>
        <ul class="next-steps">
          ${rows
            .map(
              (r) => `
            <li><button data-action="open-ex" data-id="${h(r.id)}">
              <span class="ns-top"><span class="s-name">${h(r.name)}</span><span class="status s-${r.a.tone || 'muted'}">${h(r.a.label)}</span></span>
              <span class="ns-next">${COACH_IC[r.a.status] || '•'} ${h(r.a.headline)}</span>
            </button></li>`
            )
            .join('')}
        </ul>
        <p class="muted small">Toca un ejercicio para ver el análisis completo. La sugerencia también aparece en cada ejercicio cuando entrenas.</p>
      </div>`;
      })()}

      <h2 class="section">Entrenamientos</h2>
      ${[...groups]
        .map(
          ([month, list]) => `
        <h3 class="month">${h(month.charAt(0).toUpperCase() + month.slice(1))}</h3>
        <ul class="stack">
          ${list
            .map((s) => {
              const st = sessionStats(s);
              const d = new Date(s.date);
              // Días de descanso entre este entrenamiento y el siguiente (o hasta hoy).
              const i = state.sessions.indexOf(s);
              const newer = i > 0 ? state.sessions[i - 1] : null;
              const gap = newer ? daysBetween(s.date, newer.date) - 1 : daysBetween(s.date, Date.now()) - 1;
              return `${
                gap > 0
                  ? `<li class="rest-gap"><span>${ICON.moon}</span>${gap} ${gap === 1 ? 'día' : 'días'} de descanso${newer ? '' : ' hasta hoy'}</li>`
                  : ''
              }
            <li>
              <button class="card hist-row" data-action="open-session" data-id="${s.id}">
                <span class="hist-date"><span class="day">${d.getDate()}</span><span class="small">${h(new Intl.DateTimeFormat('es', { weekday: 'short' }).format(d))}</span></span>
                <span class="hist-text">
                  <strong>${h(s.routineName)}</strong>
                  <span class="muted small">${minutes(s.durationSec)}, ${st.sets} series${st.volume ? `, ${fmtNum.format(st.volume)} ${unit}` : ''}</span>
                </span>
              </button>
            </li>`;
            })
            .join('')}
        </ul>`
        )
        .join('')}
    </section>`;
}

function openSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  const st = sessionStats(s);
  const unit = state.settings.unit;
  // Sesión anterior de la misma rutina, para comparar.
  const prev = s.routineId ? state.sessions.find((x) => x.routineId === s.routineId && x.date < s.date) : null;
  const prevSt = prev ? sessionStats(prev) : null;
  sheet(`
    ${sheetHead(s.routineName)}
    <p class="muted sub">${h(fmtLong.format(new Date(s.date)))}, ${minutes(s.durationSec)}</p>
    <div class="summary">
      <div><span class="big">${st.sets}</span><span class="muted small">series</span></div>
      <div><span class="big">${fmtNum.format(st.volume)}</span><span class="muted small">${unit} levantados</span>${prevSt ? deltaHTML(st.volume, prevSt.volume) : ''}</div>
    </div>
    ${prevSt ? `<p class="muted small">Comparado con la vez anterior que hiciste esta rutina (${relDate(prev.date)}).</p>` : ''}
    <ul class="session-list">
      ${s.entries
        .map((e) => {
          const v = e.kind ? 0 : bestE1rm(e.sets);
          return `
        <li style="--cat:${catColor(exCat(e.exId))}">
          <strong>${h(e.name)}</strong>
          <span>${h(setsText(e.sets, e.kind))}</span>
          ${v ? `<span class="muted small">1RM estimado ${fmtNum.format(Math.round(v * 2) / 2)} ${unit}</span>` : ''}
        </li>`;
        })
        .join('')}
    </ul>
    <button class="btn link danger" data-action="delete-session" data-id="${s.id}">Eliminar este entrenamiento</button>
  `);
}

/* ---------- peso corporal ----------
   Un registro por día, guardado en kg. Se muestra en la unidad de Ajustes.
   El promedio de 7 días marca la tendencia; el peso de un día varía 1-2 kg
   por agua y comida. */

const LB = 2.20462;
const toUnit = (kg) => (state.settings.unit === 'lb' ? kg * LB : kg);
const fromUnit = (v) => (state.settings.unit === 'lb' ? v / LB : v);
const fmtW = (kg) => fmtNum.format(Math.round(toUnit(kg) * 10) / 10);
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayMs = (iso) => new Date(`${iso}T12:00:00`).getTime();
const fmtShortDate = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });

const W_PERIODS = [
  ['30', '30 días', 30],
  ['90', '3 meses', 90],
  ['365', '1 año', 365],
  ['all', 'Todo', 0],
];

// Promedio de los registros de los 7 días que terminan en cada fecha.
function movingAvg(list) {
  return list.map((p) => {
    const t = dayMs(p.date);
    const win = list.filter((q) => dayMs(q.date) <= t && dayMs(q.date) > t - 7 * 86400000);
    return win.reduce((n, q) => n + q.kg, 0) / win.length;
  });
}

// Registro más cercano a «hace N días» (como mucho 3 días de diferencia).
function weightAgo(days) {
  const target = Date.now() - days * 86400000;
  let best = null;
  for (const p of state.weights) {
    const diff = Math.abs(dayMs(p.date) - target);
    if (diff <= 3 * 86400000 && (!best || diff < best.diff)) best = { ...p, diff };
  }
  return best;
}

function weightDelta(nowKg, thenKg) {
  if (thenKg == null) return '<span class="delta same">sin dato</span>';
  const d = toUnit(nowKg) - toUnit(thenKg);
  const r = Math.round(d * 10) / 10;
  if (!r) return '<span class="delta same">igual</span>';
  const goal = state.settings.goalKg;
  // Con meta, el color dice si vas hacia ella; sin meta, el cambio es neutro.
  const cls = goal ? ((goal > thenKg) === (d > 0) ? 'up' : 'down') : 'neutral';
  return `<span class="delta ${cls}">${d > 0 ? '+' : '−'}${fmtNum.format(Math.abs(r))} ${state.settings.unit}</span>`;
}

function weightChart(points) {
  if (points.length < 2) return '<p class="muted small">Registra tu peso al menos dos días para ver la gráfica.</p>';
  const W = 340;
  const H = 190;
  const L = 36;
  const R = 10;
  const T = 12;
  const B = 24;
  const avg = movingAvg(points);
  const vals = [...points.map((p) => toUnit(p.kg)), ...avg.map(toUnit)];
  const goal = state.settings.goalKg ? toUnit(state.settings.goalKg) : null;
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (goal != null && goal >= min - 3 && goal <= max + 3) {
    min = Math.min(min, goal);
    max = Math.max(max, goal);
  }
  const pad = Math.max(0.5, (max - min) * 0.12);
  min = Math.floor((min - pad) * 2) / 2;
  max = Math.ceil((max + pad) * 2) / 2;
  const t0 = dayMs(points[0].date);
  const t1 = dayMs(points[points.length - 1].date);
  const x = (iso) => L + ((dayMs(iso) - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - min) / (max - min || 1)) * (H - T - B);
  const ticks = [min, (min + max) / 2, max];
  const path = (vs) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(points[i].date).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const lastAvg = toUnit(avg[avg.length - 1]);
  return `
    <svg class="w-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Peso desde ${fmtShortDate.format(new Date(t0))}: promedio de 7 días ${fmtNum.format(Math.round(lastAvg * 10) / 10)} ${state.settings.unit}">
      ${ticks
        .map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="lbl" x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${fmtNum.format(Math.round(v * 10) / 10)}</text>`)
        .join('')}
      ${goal != null && goal >= min && goal <= max ? `<line class="goal" x1="${L}" x2="${W - R}" y1="${y(goal).toFixed(1)}" y2="${y(goal).toFixed(1)}"/><text class="goal-lbl" x="${W - R}" y="${(y(goal) - 4).toFixed(1)}" text-anchor="end">Meta</text>` : ''}
      ${points.map((p) => `<circle class="dot" cx="${x(p.date).toFixed(1)}" cy="${y(toUnit(p.kg)).toFixed(1)}" r="2.6"><title>${fmtShortDate.format(new Date(dayMs(p.date)))}: ${fmtW(p.kg)} ${state.settings.unit}</title></circle>`).join('')}
      <path class="avg" d="${path(avg.map(toUnit))}"/>
      <circle class="end" cx="${x(points[points.length - 1].date).toFixed(1)}" cy="${y(lastAvg).toFixed(1)}" r="4.5"/>
      <text class="lbl" x="${L}" y="${H - 6}">${fmtShortDate.format(new Date(t0))}</text>
      <text class="lbl" x="${W - R}" y="${H - 6}" text-anchor="end">${fmtShortDate.format(new Date(t1))}</text>
    </svg>
    <div class="w-legend muted small"><span><i class="k-dot"></i>Cada registro</span><span><i class="k-line"></i>Promedio de 7 días</span>${goal != null ? '<span><i class="k-goal"></i>Meta</span>' : ''}</div>`;
}

function renderWeight() {
  const unit = state.settings.unit;
  const list = state.weights;
  const last = list[list.length - 1];
  const today = todayISO();
  const todayEntry = list.find((p) => p.date === today);
  const days = (W_PERIODS.find((p) => p[0] === state.wPeriod) || W_PERIODS[1])[2];
  const shown = days ? list.filter((p) => dayMs(p.date) > Date.now() - days * 86400000) : list;
  const avgNow = list.length ? movingAvg(list)[list.length - 1] : null;
  const goal = state.settings.goalKg;
  const w7 = weightAgo(7);
  const w30 = weightAgo(30);
  return `
    <section class="view">
      <header class="view-head with-back">${backButton()}<h1>Peso</h1></header>

      <form class="card w-form" id="w-form">
        <div class="w-inputs">
          <label class="field"><span>Peso (${unit})</span>
            <input id="w-input" type="text" inputmode="decimal" autocomplete="off" placeholder="${last ? fmtW(last.kg) : unit === 'lb' ? '160' : '72'}" value="${todayEntry ? fmtW(todayEntry.kg).replace(',', '.') : ''}" required></label>
          <label class="field"><span>Fecha</span><input id="w-date" type="date" value="${today}" max="${today}" required></label>
        </div>
        <button class="btn primary wide" type="submit">${todayEntry ? 'Actualizar el peso de hoy' : 'Guardar peso'}</button>
        <p class="muted small">Pésate a la misma hora, idealmente al despertar. El peso de un día varía 1-2 ${unit === 'lb' ? '(2-4 lb)' : 'kg'} por agua y comida: fíjate en el promedio de 7 días.</p>
      </form>

      ${
        list.length
          ? `
      <div class="card stats w-stats">
        <div><span class="big">${fmtW(last.kg)}</span><span class="muted small">${unit}, ${relDate(`${last.date}T12:00:00`)}</span></div>
        <div><span class="big">${fmtW(avgNow)}</span><span class="muted small">promedio 7 días</span></div>
        <div><span class="muted small">Últimos 7 días</span>${weightDelta(last.kg, w7 && w7.kg)}</div>
        <div><span class="muted small">Últimos 30 días</span>${weightDelta(last.kg, w30 && w30.kg)}</div>
        <div><span class="muted small">Desde el primer registro</span>${list.length > 1 ? weightDelta(last.kg, list[0].kg) : '<span class="delta same">—</span>'}</div>
        <div><span class="muted small">Registros</span><strong class="w-count">${list.length}</strong></div>
      </div>

      <div class="chips period" role="group" aria-label="Periodo de la gráfica">
        ${W_PERIODS.map(([k, label]) => `<button class="chip plain" data-action="w-period" data-p="${k}" aria-pressed="${(state.wPeriod || '90') === k}">${label}</button>`).join('')}
      </div>
      <div class="card">${weightChart(shown)}</div>`
          : '<p class="empty">Registra tu peso de hoy para empezar a ver tu avance.</p>'
      }

      <h2 class="section">Meta</h2>
      <form class="card w-goal" id="w-goal-form">
        <label class="field"><span>Peso objetivo (${unit}, opcional)</span>
          <input id="w-goal" type="text" inputmode="decimal" autocomplete="off" value="${goal ? fmtW(goal).replace(',', '.') : ''}" placeholder="Sin meta"></label>
        <button class="btn" type="submit">Guardar meta</button>
        ${
          goal && avgNow
            ? `<p class="w-goal-msg">${
                Math.abs(toUnit(avgNow) - toUnit(goal)) < 0.3
                  ? 'Estás en tu meta.'
                  : `Te ${toUnit(goal) > toUnit(avgNow) ? 'faltan' : 'sobran'} <strong>${fmtNum.format(Math.round(Math.abs(toUnit(goal) - toUnit(avgNow)) * 10) / 10)} ${unit}</strong> según tu promedio de 7 días.`
              }</p>`
            : ''
        }
      </form>

      ${
        list.length
          ? `
      <h2 class="section">Registros</h2>
      <ul class="card w-list">
        ${list
          .slice()
          .reverse()
          .slice(0, 30)
          .map(
            (p) => `<li><span>${h(new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(dayMs(p.date))))}</span><strong>${fmtW(p.kg)} ${unit}</strong><button class="icon-btn" data-action="w-del" data-date="${p.date}" aria-label="Borrar el registro del ${p.date}">${ICON.x}</button></li>`
          )
          .join('')}
      </ul>`
          : ''
      }
    </section>`;
}

async function saveWeight(form) {
  const v = num($('#w-input', form).value);
  const date = $('#w-date', form).value || todayISO();
  const kg = fromUnit(v);
  if (!(kg >= 20 && kg <= 400)) {
    toast('Escribe un peso válido.');
    $('#w-input', form).focus();
    return;
  }
  if (date > todayISO()) {
    toast('La fecha no puede ser futura.');
    return;
  }
  const entry = { date, kg: Math.round(kg * 100) / 100 };
  await db.put('weights', entry);
  state.weights = [...state.weights.filter((p) => p.date !== date), entry].sort((a, b) => a.date.localeCompare(b.date));
  render();
  toast(`Peso guardado: ${fmtW(entry.kg)} ${state.settings.unit}.`);
}

async function saveGoal(form) {
  const raw = $('#w-goal', form).value.trim();
  if (!raw) {
    delete state.settings.goalKg;
  } else {
    const kg = fromUnit(num(raw));
    if (!(kg >= 20 && kg <= 400)) {
      toast('Escribe una meta válida o déjala vacía.');
      return;
    }
    state.settings.goalKg = Math.round(kg * 100) / 100;
  }
  await db.put('kv', state.settings, 'settings');
  render();
  toast(raw ? 'Meta guardada.' : 'Meta quitada.');
}

/* ---------- ajustes ---------- */

/* ---------- sincronización cifrada ---------- */

// Vuelve a leer los datos después de recibir cambios de otro dispositivo.
async function reloadData() {
  const [exercises, routines, sessions, settings, weights] = await Promise.all([
    db.all('exercises'),
    db.all('routines'),
    db.all('sessions'),
    db.get('kv', 'settings'),
    db.all('weights'),
  ]);
  setExercises(exercises);
  state.routines = routines;
  state.sessions = sessions.sort((a, b) => b.date.localeCompare(a.date));
  state.weights = (weights || []).sort((a, b) => a.date.localeCompare(b.date));
  state.settings = fixedLook({ ...DEFAULT_SETTINGS, ...(settings || {}) });
  syncSplashPrefs();
  applyTheme(state.settings.theme);
  applyAppBg();
  // No se redibuja si estás escribiendo en la pantalla: se verá al cambiar de pantalla.
  const f = document.activeElement;
  if (f && $('#main').contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;
  render();
}

function syncStatus(kind, info) {
  if (kind === 'error' && info) toast(info, 6000);
  if (kind === 'done' && state.view === 'settings') updateSyncBox();
}

const fmtWhen = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

async function updateSyncBox() {
  const box = $('#sync-box');
  if (!box) return;
  const st = await vault.status();
  if (!st.on) {
    box.innerHTML = `
      <p>Ten los mismos datos en todos tus dispositivos. Se cifran aquí, con tu contraseña, antes de salir del celular, y se guardan en un repositorio <b>privado</b> tuyo de GitHub. Nadie más puede leerlos, ni siquiera GitHub.</p>
      <p class="muted small">La contraseña se pide una sola vez en cada dispositivo. Si la olvidas no hay forma de recuperar la copia de la nube.</p>
      <div class="actions tight">
        <button class="btn" data-action="sync-setup">Activar en este dispositivo</button>
        <button class="btn" data-action="sync-link">Vincular con un código</button>
      </div>
      <button class="btn link" data-action="sync-help">Cómo crear el repositorio y el token</button>`;
    return;
  }
  if (st.needsPassword) {
    box.innerHTML = `
      <p><b>La contraseña cambió en otro dispositivo.</b> Escríbela una vez aquí para seguir sincronizando.</p>
      <div class="actions tight"><button class="btn primary" data-action="sync-unlock">Escribir contraseña</button></div>
      <button class="btn link danger" data-action="sync-unlink">Desvincular este dispositivo</button>`;
    return;
  }
  box.innerHTML = `
    <p>Sincronización activa con <b>${h(st.repo)}</b>. Tus datos viajan cifrados.</p>
    <p class="muted small">${st.lastSync ? `Última sincronización: ${h(fmtWhen.format(new Date(st.lastSync)))}.` : 'Aún no se ha sincronizado.'}${
      st.lastError ? ` Último problema: ${h(st.lastError)}` : ''
    }</p>
    <div class="actions tight">
      <button class="btn" data-action="sync-now">Sincronizar ahora</button>
      <button class="btn" data-action="sync-code">Vincular otro dispositivo</button>
      <button class="btn" data-action="sync-pass">Cambiar contraseña</button>
      <button class="btn" data-action="sync-token">Actualizar token</button>
    </div>
    <button class="btn link danger" data-action="sync-unlink">Desvincular este dispositivo</button>`;
}

const pwField = (name, label, auto = 'new-password') =>
  `<label class="field"><span>${label}</span><input name="${name}" type="password" required autocomplete="${auto}" autocapitalize="off" spellcheck="false" maxlength="200"></label>`;
const tokenField = () =>
  `<label class="field"><span>Token de GitHub</span><input name="token" type="password" required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="github_pat_…"></label>`;
const formFoot = (label) => `<p class="form-error" role="alert" hidden></p><button class="btn primary wide" type="submit">${label}</button>`;

function openSyncSetup() {
  sheet(`
    ${sheetHead('Activar sincronización')}
    <form id="sync-setup-form" class="form" autocomplete="off">
      <p class="muted small">Necesitas un repositorio privado y un token que solo tenga acceso a ese repositorio. <button type="button" class="btn link inline" data-action="sync-help">Ver cómo</button></p>
      <label class="field"><span>Repositorio privado</span><input name="repo" required autocapitalize="off" spellcheck="false" maxlength="140" placeholder="usuario/serie-datos"></label>
      ${tokenField()}
      ${pwField('password', `Contraseña (mínimo ${vault.MIN_PW} caracteres)`)}
      ${pwField('password2', 'Repite la contraseña')}
      <p class="muted small">Si la nube ya tiene datos de GYM, escribe la contraseña que usaste allí.</p>
      ${formFoot('Activar')}
    </form>`);
}

function openSyncLink() {
  sheet(`
    ${sheetHead('Vincular este dispositivo')}
    <form id="sync-link-form" class="form" autocomplete="off">
      <p class="muted small">En el dispositivo donde ya está activa, entra a Ajustes → Vincular otro dispositivo, copia el código y pégalo aquí.</p>
      <label class="field"><span>Código</span><textarea name="code" required rows="3" autocapitalize="off" spellcheck="false" placeholder="SERIE1.…"></textarea></label>
      ${pwField('password', 'Contraseña', 'current-password')}
      ${formFoot('Vincular')}
    </form>`);
}

function openSyncHelp() {
  sheet(`
    ${sheetHead('Repositorio y token')}
    <ol class="steps">
      <li>En GitHub toca <b>+ → New repository</b>. Nombre: <b>serie-datos</b>. Marca <b>Private</b> y toca <b>Create repository</b>.</li>
      <li>Ve a tu foto → <b>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</b>.</li>
      <li>Nombre: <b>GYM</b>. En <b>Expiration</b> elige la fecha más lejana que te deje.</li>
      <li>En <b>Repository access</b> elige <b>Only select repositories</b> y marca solo <b>serie-datos</b>.</li>
      <li>En <b>Permissions → Repository permissions</b>, pon <b>Contents</b> en <b>Read and write</b>.</li>
      <li>Toca <b>Generate token</b> y copia el token (empieza por <b>github_pat_</b>). Pégalo en GYM. No lo compartas con nadie.</li>
    </ol>
    <p class="muted small">El token solo puede tocar ese repositorio. Aunque alguien lo obtuviera, solo vería datos cifrados.</p>`);
}

let choiceResolve = null;
// Este dispositivo y la nube tienen entrenamientos: tú decides cuáles se quedan.
function chooseData(local, cloud) {
  const pl = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const n = (s) => `${pl((s.sessions || []).length, 'entrenamiento', 'entrenamientos')}, ${pl((s.weights || []).length, 'registro de peso', 'registros de peso')}`;
  sheet(`
    ${sheetHead('¿Qué datos conservar?')}
    <p>Este dispositivo y la nube ya tienen datos distintos.</p>
    <p><b>Nube:</b> ${n(cloud)}.<br><b>Este dispositivo:</b> ${n(local)}.</p>
    <div class="actions">
      <button class="btn primary wide" data-action="sync-choice" data-v="cloud">Usar los de la nube</button>
      <button class="btn wide" data-action="sync-choice" data-v="local">Usar los de este dispositivo</button>
    </div>
    <p class="muted small">La opción que no elijas se reemplaza. Si tienes dudas, exporta antes una copia.</p>`);
  return new Promise((resolve) => (choiceResolve = resolve));
}

async function syncForm(form, run, done) {
  const btn = $('button[type="submit"]', form);
  const err = $('.form-error', form);
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Verificando…';
  err.hidden = true;
  try {
    const result = await run(Object.fromEntries(new FormData(form)));
    $$('input, textarea', form).forEach((i) => (i.value = ''));
    if ($('#sheet').open) await closeSheet();
    if (result && result.error) toast(`Quedó activo, pero no se pudo sincronizar: ${result.error.message}`, 6000);
    else toast(done, 4000);
  } catch (e) {
    const shown = $('.form-error', form);
    if (shown && form.isConnected) {
      shown.textContent = e.message || 'No se pudo completar.';
      shown.hidden = false;
      btn.disabled = false;
      btn.textContent = label;
    } else {
      if ($('#sheet').open) await closeSheet();
      toast(e.message || 'No se pudo completar.', 6000);
    }
  }
  updateSyncBox();
}

function renderSettings() {
  const s = state.settings;
  const meta = state.catalogMeta;
  const custom = state.exercises.filter((e) => e.source === 'custom').length;
  return `
    <section class="view">
      <header class="view-head with-back">${backButton()}<h1>Ajustes</h1></header>
      <div class="card settings">
        <label class="row"><span>Tema</span>
          <select data-setting="theme">
            <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Oscuro</option>
            <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Claro</option>
            <option value="system" ${s.theme === 'system' ? 'selected' : ''}>Igual que el celular</option>
          </select>
        </label>
        <label class="row"><span>Unidad de peso</span>
          <select data-setting="unit">
            <option value="kg" ${s.unit === 'kg' ? 'selected' : ''}>Kilogramos (kg)</option>
            <option value="lb" ${s.unit === 'lb' ? 'selected' : ''}>Libras (lb)</option>
          </select>
        </label>
        <label class="row"><span>Descanso entre series</span>
          <select data-setting="rest">
            ${[0, 60, 90, 120, 150, 180, 240, 300]
              .map((v) => `<option value="${v}" ${Number(s.rest) === v ? 'selected' : ''}>${v ? fmtDur(v) + ' min' : 'Sin temporizador'}</option>`)
              .join('')}
          </select>
        </label>
      </div>

      <div class="card settings alarm-card">
        <label class="row"><span>Alarma al terminar el descanso</span>
          <select data-setting="alarm">
            <option value="both" ${s.alarm === 'both' ? 'selected' : ''}>Sonido y vibración</option>
            <option value="sound" ${s.alarm === 'sound' ? 'selected' : ''}>Solo sonido</option>
            <option value="vibrate" ${s.alarm === 'vibrate' ? 'selected' : ''}>Solo vibración</option>
            <option value="off" ${s.alarm === 'off' ? 'selected' : ''}>Ninguna</option>
          </select>
        </label>
        <label class="row"><span>Con la app en segundo plano</span>
          <select data-setting="bgAlarm">
            <option value="soft" ${s.bgAlarm !== 'force' && s.bgAlarm !== 'off' ? 'selected' : ''}>Sin pausar tu música</option>
            <option value="force" ${s.bgAlarm === 'force' ? 'selected' : ''}>Sonar siempre (pausa la música)</option>
            <option value="off" ${s.bgAlarm === 'off' ? 'selected' : ''}>Solo con la app abierta</option>
          </select>
        </label>
        <p class="muted small">${
          s.bgAlarm !== 'force' && s.bgAlarm !== 'off'
            ? 'Tu música sigue sonando. Al salir de la app verás en las notificaciones a qué hora termina el descanso, y al terminar te llega una notificación con vibración y los pitidos suenan encima de tu música. Activa las notificaciones con el botón de abajo.'
            : s.bgAlarm === 'off'
              ? 'La alarma solo suena si la app está en pantalla.'
              : 'Durante el descanso la app reproduce un audio silencioso con la alarma al final, así sigue activa aunque salgas o apagues la pantalla. Verás el descanso en las notificaciones. Si escuchas música, se pausa mientras dura el descanso.'
        }</p>
        <div class="actions tight">
          <button class="btn" data-action="test-alarm">Probar alarma</button>
          <button class="btn" data-action="notif-perm" id="notif-btn">${notifLabel()}</button>
        </div>
        <p class="muted small">Suena con el volumen multimedia. La notificación hace vibrar el celular aunque no estés en la app.</p>
      </div>

      <h2 class="section">Catálogo de ejercicios</h2>
      <div class="card">
        <p>${
          meta
            ? `${state.exercises.length} ejercicios guardados${custom ? `, ${custom} creados por ti` : ''}. Actualizado ${relDate(meta.date)}.`
            : 'Aún no has descargado el catálogo.'
        }</p>
        <div class="actions tight">
          <button class="btn" data-action="download" ${state.downloading ? 'disabled' : ''}>${
            state.downloading ? `Descargando ${state.downloading.done || ''}…` : meta ? 'Actualizar catálogo' : 'Descargar catálogo'
          }</button>
          <button class="btn" data-action="custom-ex">Crear ejercicio propio</button>
        </div>
      </div>

      <h2 class="section">Tu plan de ${MY_PLAN.length} días</h2>
      <div class="card">
        <p>Vuelve a crear las ${MY_PLAN.length} rutinas con los ejercicios por defecto. Tus rutinas actuales se reemplazan; tu historial de entrenamientos se conserva.</p>
        <div class="actions tight"><button class="btn" data-action="reset-plan" ${state.exercises.length ? '' : 'disabled'}>Volver a crear mi plan</button></div>
      </div>

      <h2 class="section">Sincronizar entre dispositivos</h2>
      <div class="card" id="sync-box"><p class="muted">Cargando…</p></div>

      <h2 class="section">Tus datos</h2>
      <div class="card">
        <p>Todo se guarda solo en este celular. Exporta una copia de vez en cuando y guárdala en Drive o envíatela por correo.</p>
        <div class="actions tight">
          <button class="btn" data-action="export">Exportar copia</button>
          <button class="btn" data-action="import">Importar copia</button>
          <input type="file" id="import-file" accept="application/json,.json" hidden>
        </div>
        <p class="muted small" id="persist-status"></p>
      </div>

      <p class="muted small credits">Ejercicios e imágenes de <a href="https://wger.de" target="_blank" rel="noopener">wger.de</a>, publicados con licencias Creative Commons por su comunidad. Más ejercicios y fotos de <a href="https://github.com/yuhonas/free-exercise-db" target="_blank" rel="noopener">Free Exercise DB</a> (dominio público). Más ejercicios y animaciones de <a href="https://exercisedb.dev" target="_blank" rel="noopener">ExerciseDB</a> (versión gratuita, uso no comercial).</p>
    </section>`;
}

async function updatePersistStatus() {
  const el = $('#persist-status');
  if (!el || !navigator.storage || !navigator.storage.persisted) return;
  const persisted = await navigator.storage.persisted();
  el.textContent = persisted
    ? 'El navegador protege tus datos: no los borrará para liberar espacio.'
    : 'Instala la app en tu pantalla de inicio para que el navegador proteja tus datos.';
}

function askPersistence() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

function openCustomExercise() {
  sheet(`
    ${sheetHead('Crear ejercicio propio')}
    <form id="custom-form" class="form">
      <label class="field"><span>Nombre</span><input name="name" required maxlength="60" placeholder="Ej. Prensa en máquina Hammer"></label>
      <label class="field"><span>Grupo</span>
        <select name="category">${Object.keys(CATEGORIES)
          .map((c) => `<option>${c}</option>`)
          .join('')}</select>
      </label>
      <label class="field"><span>Equipo (opcional)</span><input name="equipment" maxlength="40" placeholder="Ej. Máquina"></label>
      <button class="btn primary wide" type="submit">Crear ejercicio</button>
    </form>
  `);
}

async function createCustomExercise(form) {
  const data = new FormData(form);
  const name = String(data.get('name')).trim();
  if (!name) return;
  const eq = String(data.get('equipment') || '').trim();
  const ex = {
    id: 'c' + Date.now(),
    source: 'custom',
    name,
    nameEn: '',
    description: '',
    category: String(data.get('category')),
    muscles: [],
    musclesSecondary: [],
    equipment: eq ? [eq] : [],
    image: '',
  };
  await db.put('exercises', ex);
  setExercises([...state.exercises, ex]);
  closeSheet();
  render();
  toast(`Creado «${name}». Ya puedes añadirlo a tus rutinas.`);
}

/* ---------- fotos propias ---------- */

async function saveExercise(e) {
  const { _s, ...clean } = e;
  await db.put('exercises', clean);
}

// Reduce la foto a 720 px y la guarda como JPEG (unos 60-90 KB).
function shrinkImage(file, max = 720) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('formato no compatible'));
    };
    img.src = url;
  });
}

// Tras cambiar una foto: actualiza la pantalla y, si está abierto, el detalle del ejercicio.
function refreshAfterPhoto(id) {
  const scroll = window.scrollY;
  render();
  window.scrollTo(0, scroll);
  const dlg = $('#sheet');
  if (dlg.open && $(`#sheet [data-img-for="${CSS.escape(id)}"]`)) openExercise(id);
}

async function setPhoto(id, file) {
  const e = state.exMap.get(id);
  if (!e) return;
  try {
    e.userImage = await shrinkImage(file);
  } catch (err) {
    toast(`No se pudo usar esa imagen (${err.message}). Prueba con una foto JPG o PNG.`);
    return;
  }
  await saveExercise(e);
  refreshAfterPhoto(id);
  toast('Foto guardada en este ejercicio.');
}

/* ---------- copia de seguridad ---------- */

async function exportData() {
  const payload = {
    app: 'serie',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    routines: state.routines,
    sessions: state.sessions,
    weights: state.weights,
    customExercises: state.exercises.filter((e) => e.source === 'custom').map(({ _s, ...e }) => e),
    photos: Object.fromEntries(state.exercises.filter((e) => e.userImage && e.source !== 'custom').map((e) => [e.id, e.userImage])),
  };
  const json = JSON.stringify(payload, null, 1);
  const fileName = `gym-copia-${new Date().toISOString().slice(0, 10)}.json`;
  // En la APK no hay descargas: se guarda en el celular y se abre el menú Compartir.
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.Filesystem && cap.Plugins.Share) {
    try {
      const { uri } = await cap.Plugins.Filesystem.writeFile({ path: fileName, data: json, directory: 'CACHE', encoding: 'utf8' });
      await cap.Plugins.Share.share({ title: 'Copia de GYM', dialogTitle: 'Guardar la copia de GYM', files: [uri] });
    } catch (err) {
      if (!/cancel/i.test(String(err && err.message))) toast(`No se pudo exportar la copia (${err.message}).`, 5000);
    }
    return;
  }
  // En iPhone las descargas desde la app instalada no funcionan bien: se usa el menú Compartir.
  if (isIOS() && typeof File === 'function' && navigator.canShare) {
    const file = new File([json], fileName, { type: 'application/json' });
    if (navigator.canShare({ files: [file] })) {
      pendingShare = file;
      try {
        await shareBackup();
      } catch (err) {
        // Safari a veces pide un segundo toque para abrir el menú Compartir.
        sheet(`
          ${sheetHead('Copia lista')}
          <p>Toca el botón y elige <b>Guardar en Archivos</b> (o envíatela por correo o WhatsApp).</p>
          <div class="actions"><button class="btn primary wide" data-action="share-backup">Guardar copia</button></div>`);
      }
      return;
    }
  }
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Copia exportada. Búscala en Descargas.');
}

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let pendingShare = null;
async function shareBackup() {
  if (!pendingShare) return;
  try {
    await navigator.share({ files: [pendingShare], title: 'Copia de GYM' });
    pendingShare = null;
    toast('Copia lista. Si elegiste «Guardar en Archivos», está en la app Archivos.', 5000);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      pendingShare = null;
      return;
    }
    throw err;
  }
}

async function importData(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast('Ese archivo no es una copia válida de GYM.');
    return;
  }
  if (data.app !== 'serie' || !Array.isArray(data.routines) || !Array.isArray(data.sessions)) {
    toast('Ese archivo no es una copia válida de GYM.');
    return;
  }
  if (!(await ask(`La copia tiene ${data.routines.length} rutinas y ${data.sessions.length} entrenamientos. Reemplazará los datos actuales.`, 'Importar copia'))) return;
  await db.clear('routines');
  await db.clear('sessions');
  await db.bulkPut('routines', data.routines);
  await db.bulkPut('sessions', data.sessions);
  if (Array.isArray(data.weights)) {
    await db.clear('weights');
    await db.bulkPut('weights', data.weights.filter((p) => p && p.date && p.kg > 0));
    state.weights = data.weights.filter((p) => p && p.date && p.kg > 0).sort((a, b) => a.date.localeCompare(b.date));
  }
  if (Array.isArray(data.customExercises) && data.customExercises.length) {
    await db.bulkPut('exercises', data.customExercises);
    const ids = new Set(data.customExercises.map((e) => e.id));
    setExercises([...state.exercises.filter((e) => !ids.has(e.id)), ...data.customExercises]);
  }
  if (data.photos && typeof data.photos === 'object') {
    for (const [id, img] of Object.entries(data.photos)) {
      const e = state.exMap.get(id);
      if (e && typeof img === 'string' && img.startsWith('data:image/')) {
        e.userImage = img;
        await saveExercise(e);
      }
    }
  }
  if (data.settings) {
    state.settings = fixedLook({ ...DEFAULT_SETTINGS, ...data.settings });
    applyTheme(state.settings.theme);
    applyAppBg();
    await db.put('kv', state.settings, 'settings');
  }
  state.routines = data.routines;
  state.sessions = data.sessions.sort((a, b) => b.date.localeCompare(a.date));
  render();
  toast('Copia importada.');
}

/* ---------- descarga del catálogo ---------- */

async function runDownload() {
  if (state.downloading) return;
  state.downloading = { done: 0, total: 0 };
  render();
  refreshSheetPrompt();
  try {
    const list = await downloadCatalog((done, total) => {
      state.downloading = { done, total };
      $$('[data-action="download"]').forEach((b) => (b.textContent = `Descargando ${done} de ${total}…`));
    });
    if (!list.length) throw new Error('wger no devolvió ejercicios');
    const setLabel = (t) => $$('[data-action="download"]').forEach((b) => (b.textContent = t));
    // Más ejercicios con imagen. Si una fuente falla, se sigue con las demás.
    let fedb = [];
    let edb = [];
    try {
      setLabel('Descargando fotos (Free Exercise DB)…');
      fedb = await downloadFedb();
    } catch (err) {
      console.warn('Free Exercise DB no disponible:', err);
    }
    try {
      setLabel('Descargando animaciones (ExerciseDB)…');
      edb = await downloadEdb((n) => setLabel(`Descargando animaciones (${n})…`));
    } catch (err) {
      console.warn('ExerciseDB no disponible:', err);
    }
    setLabel('Uniendo el catálogo…');
    const custom = state.exercises.filter((e) => e.source === 'custom');
    const { list: all } = mergeSources(list, fedb, edb, custom);
    for (const e of custom) await saveExercise(e);
    await db.syncWgerExercises(all);
    const meta = { date: new Date().toISOString(), count: all.length };
    await db.put('kv', meta, 'catalogMeta');
    await db.del('kv', 'altIndex');
    await db.del('kv', 'gifIndex');
    state.catalogMeta = meta;
    setExercises([...all, ...custom]);
    state.downloading = null;
    render();
    if (state.pick && $('#sheet').open) openPicker('Añadir ejercicios', state.pick.onDone);
    const withImg = all.filter(imgOf).length;
    const missing = [fedb.length ? '' : 'Free Exercise DB', edb.length ? '' : 'ExerciseDB'].filter(Boolean);
    toast(
      `Listo: ${all.length} ejercicios, ${withImg} con imagen.${missing.length ? ` No se pudo conectar con ${missing.join(' ni con ')}; inténtalo más tarde desde Ajustes.` : ''}`,
      6000
    );
    translateInBackground();
  } catch (err) {
    state.downloading = null;
    render();
    refreshSheetPrompt();
    toast(`No se pudo descargar el catálogo (${err.message}). Revisa tu conexión e inténtalo de nuevo.`, 6000);
  }
}

function refreshSheetPrompt() {
  const prompt = $('#sheet .prompt');
  if (prompt) prompt.outerHTML = catalogPrompt();
}

/* ---------- confirmaciones ---------- */

// Diálogo propio en lugar del confirm del navegador: se ve como el resto de la app.
function ask(message, okLabel) {
  const dlg = $('#ask');
  $('#ask-text').textContent = message;
  $('#ask-ok').textContent = okLabel;
  dlg.returnValue = '';
  dlg.showModal();
  pushLayer('ask');
  $('#ask-cancel').focus();
  return new Promise((resolve) => {
    dlg.addEventListener(
      'close',
      async () => {
        const ok = dlg.returnValue === 'ok';
        if (history.state && history.state.ask) await popEntry();
        resolve(ok);
      },
      { once: true }
    );
  });
}

/* ---------- avisos ---------- */

let toastTimer;
function toast(msg, ms = 3200) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

/* ---------- acciones ---------- */

const actions = {
  async download() {
    runDownload();
  },
  'close-sheet': closeSheet,
  'new-routine': () => newRoutine(),
  'edit-routine'(el) {
    const r = state.routines.find((x) => x.id === Number(el.dataset.id));
    state.editing = structuredClone(r);
    go('routine');
  },
  'cancel-edit'() {
    state.editing = null;
    go('train');
  },
  back() {
    history.back();
  },
  move(el) {
    const i = Number(el.dataset.i);
    const j = i + Number(el.dataset.d);
    const items = state.editing.items;
    [items[i], items[j]] = [items[j], items[i]];
    render();
  },
  'remove-item'(el) {
    state.editing.items.splice(Number(el.dataset.i), 1);
    render();
  },
  'pick-for-routine'() {
    openPicker('Añadir a la rutina', (ids) => {
      const have = new Set(state.editing.items.map((i) => i.exId));
      state.editing.items.push(...ids.filter((id) => !have.has(id)).map(toItem));
      render();
    });
  },
  async 'save-routine'() {
    const r = state.editing;
    r.name = r.name.trim();
    if (!r.name) {
      toast('Ponle un nombre a la rutina.');
      $('#routine-name').focus();
      return;
    }
    r.items = r.items.map((it) => ({
      ...it,
      name: itemName(it),
      sets: Math.min(10, Math.max(1, parseInt(it.sets, 10) || 3)),
      reps: String(it.reps || '').trim() || '8-12',
    }));
    r.id = await db.put('routines', r);
    cacheImages(r.items.map((it) => it.exId));
    const idx = state.routines.findIndex((x) => x.id === r.id);
    if (idx >= 0) state.routines[idx] = r;
    else state.routines.push(r);
    state.editing = null;
    go('train');
    toast('Rutina guardada.');
  },
  async 'duplicate-routine'() {
    const r = state.editing;
    // «Día 3: Piernas…» se duplica como el siguiente día libre: «Día 6: Piernas…».
    const m = /^Día \d+:\s*(.*)$/.exec(r.name.trim());
    let name;
    if (m) {
      const maxDay = Math.max(0, ...state.routines.map((x) => Number((/^Día (\d+)/.exec(x.name) || [])[1]) || 0));
      name = `Día ${maxDay + 1}: ${m[1]}`;
    } else {
      name = `${r.name.trim()} (copia)`;
    }
    const copy = {
      name,
      createdAt: new Date().toISOString(),
      items: r.items.map((it) => ({ ...it, name: itemName(it) })),
    };
    copy.id = await db.put('routines', copy);
    state.routines.push(copy);
    state.editing = structuredClone(copy);
    render();
    window.scrollTo(0, 0);
    toast(`Creada «${name}». Puedes cambiarle el nombre o los ejercicios aquí.`, 4500);
  },
  async 'delete-routine'() {
    const r = state.editing;
    if (!(await ask(`¿Eliminar la rutina «${r.name}»? Tu historial se conserva.`, 'Eliminar rutina'))) return;
    await db.del('routines', r.id);
    state.routines = state.routines.filter((x) => x.id !== r.id);
    state.editing = null;
    go('train');
  },
  'start-routine'(el) {
    startWorkout(state.routines.find((x) => x.id === Number(el.dataset.id)));
  },
  'start-free'() {
    startWorkout(null);
  },
  'open-ex'(el) {
    openExercise(el.dataset.id);
    // Si las instrucciones están en inglés, se traducen y se actualiza la ficha.
    const id = el.dataset.id;
    if (stepsFor(id).source === 'pending') ensureSpanishSteps(id).then(() => $('#sheet').open && openExercise(id));
  },
  'add-to-routine'(el) {
    const id = el.dataset.id;
    if (!state.routines.length) {
      closeSheet().then(() => newRoutine([toItem(id)]));
      return;
    }
    sheet(`
      ${sheetHead('¿A qué rutina?')}
      <ul class="stack">
        ${state.routines
          .map((r) => `<li><button class="card pick-routine" data-action="add-to-this" data-rid="${r.id}" data-id="${h(id)}">${h(r.name)}</button></li>`)
          .join('')}
        <li><button class="btn wide" data-action="add-to-new" data-id="${h(id)}">Crear rutina nueva</button></li>
      </ul>`);
  },
  async 'add-to-this'(el) {
    const r = state.routines.find((x) => x.id === Number(el.dataset.rid));
    if (!r.items.some((i) => i.exId === el.dataset.id)) {
      r.items.push(toItem(el.dataset.id));
      await db.put('routines', r);
    }
    closeSheet();
    render();
    toast(`Añadido a «${r.name}».`);
  },
  async 'add-to-new'(el) {
    await closeSheet();
    newRoutine([toItem(el.dataset.id)]);
  },
  cat(el) {
    state.catFilter = state.catFilter === el.dataset.cat ? '' : el.dataset.cat;
    state.listLimit = 50;
    refreshResults();
  },
  more() {
    state.listLimit += 50;
    refreshResults();
  },
  'toggle-pick'(el) {
    const id = el.dataset.id;
    const sel = state.pick.selected;
    if (sel.has(id)) sel.delete(id);
    else {
      if (state.pick.single) {
        sel.clear();
        $$('[data-action="toggle-pick"][aria-pressed="true"]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      }
      sel.add(id);
    }
    el.setAttribute('aria-pressed', String(sel.has(id)));
    updatePickButton();
  },
  async 'pick-done'() {
    const ids = [...state.pick.selected];
    const fn = state.pick.onDone;
    endPick();
    await closeSheet();
    fn(ids);
  },
  'pick-for-workout'() {
    openPicker('Añadir ejercicios', addToWorkout);
  },
  'toggle-set'(el) {
    const ei = Number(el.dataset.ei);
    const a = state.active;
    const en = a.entries[ei];
    const s = en.sets[Number(el.dataset.si)];
    if (s.done) {
      s.done = false;
      a.celebrated = false;
      saveActive();
      render();
      return;
    }
    let restOpts = null; // descanso normal entre series de fuerza
    if (en.kind) {
      s.done = true;
      if (en.kind === 'cardio') {
        const inp = $('input', el.closest('.set-row'));
        s.min = s.min !== '' && s.min != null ? num(s.min) : num(inp.placeholder) || 8;
      } else if (en.kind === 'stretch') {
        startRest(s.secs || 30, { label: 'Mantén el estiramiento', endLabel: 'Estiramiento listo' });
      } else {
        startRest(30, { label: '¡Fuerte!', next: { secs: 60, label: 'Suave' }, endLabel: 'Ronda terminada' });
      }
    } else {
      const row = el.closest('.set-row');
      const bw = isBodyweight(en.exId, en.name);
      const rIn = $('input[data-f="r"]', row);
      const wIn = $('input[data-f="w"]', row);
      const w = bw ? 0 : s.w !== '' ? num(s.w) : num(wIn && wIn.placeholder);
      const r = s.r !== '' ? num(s.r) : num(rIn.placeholder);
      if (!(r > 0)) {
        toast('Escribe cuántas repeticiones hiciste.');
        rIn.focus();
        return;
      }
      s.w = bw ? 0 : Number.isFinite(w) ? w : '';
      s.wAuto = false;
      s.r = r;
      s.done = true;
      spreadWeight(en, Number(el.dataset.si), ei);
      restOpts = {};
    }
    // Ejercicio terminado: se minimiza y se abre el siguiente (el descanso se respeta).
    let next = -1;
    if (entryDone(en)) {
      en.collapsed = true;
      next = nextOpenEntry(a, ei);
      if (next >= 0) {
        a.entries[next].collapsed = false;
        if (restOpts) {
          const nx = a.entries[next].name;
          restOpts = { label: `Sigue: ${nx}`, endLabel: `¡A por ${nx}!` };
        }
      }
    }
    const finished = workoutComplete(a) && !a.celebrated;
    if (restOpts && !finished) startRest(undefined, restOpts);
    else if (restOpts && finished) stopRest();
    saveActive();
    render();
    if (next >= 0) scrollToEntry(next);
    maybeCelebrate();
  },
  async 'share-backup'() {
    try {
      await shareBackup();
      if ($('#sheet').open) closeSheet();
    } catch (err) {
      toast(`No se pudo compartir la copia (${err.message}).`, 5000);
    }
  },
  'coach-apply'(el) {
    const ei = Number(el.dataset.ei);
    const en = state.active.entries[ei];
    const a = analyzeExercise(en.exId, en.repsHint);
    if (a.suggestW == null) return;
    for (const x of en.sets) {
      if (x.done) continue;
      x.w = a.suggestW;
      x.wAuto = true;
    }
    if (en.sets[0] && !en.sets[0].done) en.sets[0].wAuto = false;
    en.targetReps = a.targetReps || null;
    saveActive();
    render();
    toast(`Peso de hoy: ${fmtKg(a.suggestW)}. Puedes cambiarlo en cualquier serie.`);
  },
  async 'toggle-load'(el) {
    const en = state.active.entries[Number(el.dataset.ei)];
    await setLoadMode(en.exId, !isBodyweight(en.exId, en.name), en.name);
  },
  async 'ex-load'(el) {
    const id = el.dataset.id;
    const e = state.exMap.get(id);
    await setLoadMode(id, !isBodyweight(id, e && e.name), e && e.name);
    openExercise(id);
  },
  'expand-entry'(el) {
    const en = state.active.entries[Number(el.dataset.ei)];
    en.collapsed = false;
    saveActive();
    render();
  },
  'collapse-entry'(el) {
    const en = state.active.entries[Number(el.dataset.ei)];
    en.collapsed = true;
    saveActive();
    render();
  },
  async 'cele-finish'() {
    await closeSheet();
    finishWorkout();
  },
  'w-period'(el) {
    state.wPeriod = el.dataset.p;
    render();
  },
  async 'w-del'(el) {
    const date = el.dataset.date;
    const p = state.weights.find((x) => x.date === date);
    if (!p || !(await ask(`¿Borrar el registro de ${fmtW(p.kg)} ${state.settings.unit} del ${date}?`, 'Borrar'))) return;
    await db.del('weights', date);
    state.weights = state.weights.filter((x) => x.date !== date);
    render();
  },
  'extra-add'(el) {
    el.disabled = true;
    addExtras(el.dataset.k);
  },
  'extra-no'(el) {
    state.active.extras = { ...(state.active.extras || {}), [el.dataset.k]: 'no' };
    saveActive();
    render();
  },
  'extra-show'() {
    state.active.showExtras = true;
    const ex = state.active.extras || {};
    if (ex.stretch === 'no') delete ex.stretch;
    if (ex.intervals === 'no') delete ex.intervals;
    saveActive();
    render();
  },
  'retry-translate'(el) {
    const id = el.dataset.id;
    TR_FAIL.delete(id);
    const inSheet = !!el.closest('#sheet');
    el.closest('div, details').querySelectorAll('.how-steps, p, button[data-action="retry-translate"]').forEach((x) => x.remove());
    ensureSpanishSteps(id).then(() => {
      if (inSheet && $('#sheet').open) openExercise(id);
      else render();
    });
  },
  'toggle-how'(el) {
    const ei = Number(el.dataset.ei);
    const en = state.active.entries[ei];
    en.showHow = !en.showHow;
    saveActive();
    const card = el.closest('.entry');
    const redraw = () => {
      const tmp = document.createElement('div');
      tmp.innerHTML = howToHTML(en, ei);
      const cur = card.querySelector('.howto');
      if (cur) cur.replaceWith(tmp.firstElementChild);
    };
    redraw();
    // Si las instrucciones están en inglés, se traducen y se redibuja al terminar.
    if (en.showHow) ensureSpanishSteps(en.exId).then(() => card.isConnected && redraw());
  },
  'add-set'(el) {
    const en = state.active.entries[Number(el.dataset.ei)];
    const last = en.sets[en.sets.length - 1] || {};
    en.sets.push({ w: last.w ?? '', wAuto: last.w !== '' && last.w != null, r: '', done: false });
    en.collapsed = false;
    state.active.celebrated = false;
    saveActive();
    render();
  },
  'remove-set'(el) {
    const en = state.active.entries[Number(el.dataset.ei)];
    if (en.sets.length > 1) en.sets.pop();
    saveActive();
    render();
  },
  async 'remove-entry'(el) {
    const ei = Number(el.dataset.ei);
    const en = state.active.entries[ei];
    if (en.sets.some((s) => s.done) && !(await ask(`¿Quitar ${en.name} y sus series hechas?`, 'Quitar'))) return;
    state.active.entries.splice(ei, 1);
    saveActive();
    render();
  },
  'finish-workout': finishWorkout,
  async 'discard-workout'() {
    if (await ask('¿Descartar este entrenamiento? Las series registradas no se guardarán.', 'Descartar')) await endWorkout();
  },
  'rest-add'(el) {
    addRest(Number(el.dataset.s) || 30);
  },
  async 'notif-perm'(el) {
    if (!('Notification' in window)) {
      toast('Este navegador no permite notificaciones.');
      return;
    }
    if (Notification.permission === 'denied') {
      toast('Las notificaciones están bloqueadas. Actívalas en los ajustes del celular para esta app.', 6000);
      return;
    }
    if (Notification.permission !== 'granted') await Notification.requestPermission();
    el.textContent = notifLabel();
    toast(notifOK() ? 'Listo: al terminar el descanso te llegará una notificación si no estás en la app.' : 'No se activaron las notificaciones.', 5000);
  },
  'muscle-info'(el) {
    const k = el.dataset.k;
    const v = (state.lastLoad || {})[k] || 0;
    toast(`${REGION_LABEL[k]}: ${v ? `${fmtNum.format(v)} series en este período` : 'sin trabajar en este período'}`);
  },
  'test-alarm'() {
    ensureAudio();
    playAlarm();
    if (state.settings.alarm === 'off') toast('La alarma está desactivada.');
  },
  'rest-skip': stopRest,
  'open-session'(el) {
    openSession(Number(el.dataset.id));
  },
  async 'delete-session'(el) {
    if (!(await ask('¿Eliminar este entrenamiento del historial? No se puede deshacer.', 'Eliminar'))) return;
    const id = Number(el.dataset.id);
    await db.del('sessions', id);
    state.sessions = state.sessions.filter((s) => s.id !== id);
    closeSheet();
    render();
  },
  'custom-ex': openCustomExercise,
  'sync-setup': openSyncSetup,
  'sync-link': openSyncLink,
  'sync-help': openSyncHelp,
  'sync-choice'(el) {
    const r = choiceResolve;
    choiceResolve = null;
    $('#sheet .sheet-body').innerHTML = `${sheetHead('Sincronizando')}<p>Un momento…</p>`;
    if (r) r(el.dataset.v);
  },
  async 'sync-now'(el) {
    el.disabled = true;
    el.textContent = 'Sincronizando…';
    const r = await vault.sync({ quiet: false });
    if (r && r.ok) toast(r.changedLocal ? 'Sincronizado. Llegaron cambios de otro dispositivo.' : 'Sincronizado.');
    else if (r && r.needsPassword) toast('La contraseña cambió en otro dispositivo. Escríbela en Ajustes.', 5000);
    updateSyncBox();
  },
  async 'sync-code'() {
    let code;
    try {
      code = await vault.linkCode();
    } catch (e) {
      toast(e.message);
      return;
    }
    sheet(`
      ${sheetHead('Vincular otro dispositivo')}
      <p>En el otro dispositivo abre GYM → Ajustes → <b>Vincular con un código</b>, pega este código y escribe tu contraseña.</p>
      <textarea class="code-box" readonly rows="4">${h(code)}</textarea>
      <div class="actions"><button class="btn primary wide" data-action="copy-code">Copiar código</button></div>
      <p class="muted small">El código va cifrado con tu contraseña: sin ella no sirve. Aun así, envíatelo solo a ti mismo.</p>`);
  },
  async 'copy-code'() {
    const t = $('#sheet .code-box');
    try {
      await navigator.clipboard.writeText(t.value);
      toast('Código copiado.');
    } catch {
      t.select();
      toast('Mantén presionado el código y elige Copiar.');
    }
  },
  'sync-unlock'() {
    sheet(`
      ${sheetHead('Escribe tu contraseña')}
      <form id="sync-unlock-form" class="form">
        ${pwField('password', 'Contraseña actual', 'current-password')}
        ${formFoot('Continuar')}
      </form>`);
  },
  'sync-pass'() {
    sheet(`
      ${sheetHead('Cambiar contraseña')}
      <form id="sync-pass-form" class="form">
        ${pwField('current', 'Contraseña actual', 'current-password')}
        ${pwField('password', `Nueva contraseña (mínimo ${vault.MIN_PW} caracteres)`)}
        ${pwField('password2', 'Repite la nueva contraseña')}
        <p class="muted small">Tus otros dispositivos te pedirán la nueva contraseña una vez.</p>
        ${formFoot('Cambiar contraseña')}
      </form>`);
  },
  'sync-token'() {
    sheet(`
      ${sheetHead('Actualizar token')}
      <form id="sync-token-form" class="form" autocomplete="off">
        <p class="muted small">Úsalo si el token venció. Crea uno nuevo con los mismos permisos. <button type="button" class="btn link inline" data-action="sync-help">Ver cómo</button></p>
        ${tokenField()}
        ${formFoot('Guardar token')}
      </form>`);
  },
  async 'sync-unlink'() {
    if (!(await ask('Este dispositivo dejará de sincronizar. Tus datos se quedan aquí y en la nube. Para volver a vincularlo necesitarás un código y tu contraseña.', 'Desvincular'))) return;
    await vault.unlinkDevice();
    updateSyncBox();
    toast('Dispositivo desvinculado.');
  },
  async 'reset-plan'(el) {
    if (state.active) {
      toast('Termina o descarta el entrenamiento en curso antes de cambiar el plan.');
      return;
    }
    const n = state.routines.length;
    if (n && !(await ask(`Se reemplazarán tus ${n} rutinas por las ${MY_PLAN.length} del plan. Tu historial se conserva.`, 'Volver a crear'))) return;
    el.disabled = true;
    await db.clear('routines');
    state.routines = [];
    const created = await createMyPlan();
    cacheImages(state.routines.flatMap((r) => r.items.map((it) => it.exId)));
    go('train');
    toast(created ? `Plan creado. ${created} ejercicios no estaban en el catálogo y se crearon como propios.` : `Plan creado: tus ${MY_PLAN.length} rutinas están listas.`, 5000);
  },
  async 'create-plan'(el) {
    el.disabled = true;
    const created = await createMyPlan();
    cacheImages(state.routines.flatMap((r) => r.items.map((it) => it.exId)));
    render();
    toast(created ? `Plan creado. ${created} ejercicios no estaban en wger y se crearon como propios.` : `Plan creado: tus ${MY_PLAN.length} rutinas están listas.`, 5000);
  },
  period(el) {
    state.period = el.dataset.p;
    state.restMonth = null; // el calendario vuelve al mes actual
    render();
  },
  'rest-month'(el) {
    const rs = restStats(periodDays());
    if (!rs) return;
    const first = rs.list[0].date;
    const today = new Date();
    const months = (today.getFullYear() - first.getFullYear()) * 12 + today.getMonth() - first.getMonth() + 1;
    const cur = state.restMonth ?? months - 1;
    state.restMonth = Math.max(0, Math.min(months - 1, cur + Number(el.dataset.d)));
    render();
  },
  async 'save-as-routine'(el) {
    const input = $('#new-routine-name');
    const name = input.value.trim();
    if (!name) {
      toast('Ponle un nombre a la rutina.');
      input.focus();
      return;
    }
    const s = state.sessions.find((x) => x.id === Number(el.dataset.sid));
    const commonReps = (sets) => {
      const count = {};
      for (const x of sets) count[x.r] = (count[x.r] || 0) + 1;
      return String(Object.entries(count).sort((a, b) => b[1] - a[1])[0][0]);
    };
    const r = {
      name,
      createdAt: new Date().toISOString(),
      items: s.entries.map((e) => ({ exId: e.exId, name: e.name, sets: Math.min(10, e.sets.length), reps: commonReps(e.sets) })),
    };
    r.id = await db.put('routines', r);
    state.routines.push(r);
    s.routineId = r.id;
    s.routineName = name;
    await db.put('sessions', s);
    closeSheet();
    render();
    toast(`Rutina «${name}» guardada.`);
  },
  'bg-img'() {
    $('#bg-file').click();
  },
  async 'bg-reset'() {
    delete state.settings.bgImg;
    await db.put('kv', state.settings, 'settings');
    applyAppBg();
    render();
    toast('Se usa el fondo original.');
  },
  'splash-img'() {
    $('#splash-file').click();
  },
  async 'splash-reset'() {
    delete state.settings.splashImg;
    await db.put('kv', state.settings, 'settings');
    syncSplashPrefs();
    render();
    toast('Se usa la imagen original.');
  },
  alts(el) {
    openAlternatives(Number(el.dataset.ei));
  },
  'alt-eq'(el) {
    if (state.altFor.edit) openEditAlternatives(state.altFor.i, el.dataset.eq);
    else openAlternatives(state.altFor.ei, el.dataset.eq);
  },
  'toggle-routine'(el) {
    const id = Number(el.dataset.id);
    const next = nextRoutine();
    const open = state.routineOpen[id] ?? (next && next.id === id);
    state.routineOpen[id] = !open;
    render();
  },
  'edit-swap'(el) {
    openEditAlternatives(Number(el.dataset.i));
  },
  'edit-swap-search'() {
    const i = state.altFor.i;
    openPicker('Cambiar ejercicio', (ids) => ids[0] && swapEditItem(i, ids[0]), { single: true });
  },
  'alt-pick'(el) {
    pickAlternative(el.dataset.id);
  },
  'img-only'() {
    state.imgOnly = !state.imgOnly;
    state.listLimit = 50;
    refreshResults();
  },
  'add-photo'(el) {
    const input = $('#photo-file');
    input.dataset.id = el.dataset.id;
    input.click();
  },
  async 'remove-photo'(el) {
    const e = state.exMap.get(el.dataset.id);
    delete e.userImage;
    await saveExercise(e);
    refreshAfterPhoto(e.id);
    toast('Foto quitada.');
  },
  export: exportData,
  import() {
    $('#import-file').click();
  },
};

function bindEvents() {
  // Si una imagen no carga (sin internet y sin guardar), queda la inicial de color.
  document.addEventListener(
    'error',
    (ev) => {
      const t = ev.target;
      if (t.tagName !== 'IMG') return;
      // Free Exercise DB: si la ruta corta no existe, probar la de la carpeta dist.
      if (t.src.includes('/free-exercise-db/main/exercises/') && !t.dataset.retry) {
        t.dataset.retry = '1';
        t.src = t.src.replace('/main/exercises/', '/main/dist/exercises/');
        return;
      }
      const tile = t.closest('.tile');
      if (tile) {
        tile.classList.remove('has-img');
        t.remove();
      } else if (t.classList.contains('ex-img')) {
        const fig = t.closest('.ex-figure');
        const cell = t.closest('.alt-pair > div');
        if (cell) cell.remove();
        if (fig && !fig.querySelector('img')) fig.remove();
      }
    },
    true
  );

  document.addEventListener('click', (ev) => {
    const nav = ev.target.closest('.nav-btn');
    if (nav) {
      if (state.view === 'routine' && nav.dataset.view !== 'train') state.editing = null;
      if ($('#sheet').open) closeSheet().then(() => go(nav.dataset.view));
      else go(nav.dataset.view);
      return;
    }
    const el = ev.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.action];
    if (fn) fn(el, ev);
  });

  document.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.classList.contains('q-input')) {
      state.query = t.value;
      state.listLimit = 50;
      $$('[data-results]').forEach((el) => (el.innerHTML = resultsHTML(el.dataset.results)));
      $$('.q-input').forEach((q) => q !== t && (q.value = t.value));
    } else if (t.id === 'routine-name') {
      state.editing.name = t.value;
    } else if (t.dataset.edit) {
      state.editing.items[Number(t.dataset.i)][t.dataset.edit] = t.value;
    } else if (t.dataset.f && state.active) {
      const ei = Number(t.dataset.ei);
      const si = Number(t.dataset.si);
      const en = state.active.entries[ei];
      const s = en.sets[si];
      s[t.dataset.f] = t.value;
      if (t.dataset.f === 'w' && !en.kind) {
        s.wAuto = false; // lo escribiste tú
        t.classList.remove('auto');
        spreadWeight(en, si, ei);
      }
      saveActive(true);
    }
  });

  document.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (t.classList.contains('eq-select')) {
      state.eqFilter = t.value;
      state.listLimit = 50;
      refreshResults();
      $$('.eq-select').forEach((s) => (s.value = t.value));
    } else if (t.dataset.setting) {
      const key = t.dataset.setting;
      state.settings[key] = key === 'rest' ? Number(t.value) : key === 'splash' ? t.value !== 'off' : t.value;
      if (key === 'splash') syncSplashPrefs();
      if (key === 'bg') {
        applyAppBg();
        const prev = $('.bg-prev i');
        if (prev) prev.style.opacity = bgOpacity(t.value);
      }
      if (t.dataset.setting === 'theme') applyTheme(t.value);
      await db.put('kv', state.settings, 'settings');
      if (key === 'bgAlarm') render();
      toast('Ajuste guardado.');
    } else if (t.id === 'greet-name') {
      state.settings.greet = t.value.trim();
      await db.put('kv', state.settings, 'settings');
      syncSplashPrefs();
      $('.splash-prev span').textContent = state.settings.greet ? 'Bienvenido ' + state.settings.greet : 'Bienvenido';
      toast('Nombre guardado.');
    } else if (t.id === 'bg-file' && t.files[0]) {
      try {
        state.settings.bgImg = await shrinkImage(t.files[0], 1000);
      } catch (err) {
        toast(`No se pudo usar esa imagen (${err.message}).`);
        t.value = '';
        return;
      }
      t.value = '';
      if (state.settings.bg === 'off') state.settings.bg = 'medium';
      await db.put('kv', state.settings, 'settings');
      applyAppBg();
      render();
      toast('Fondo cambiado.');
    } else if (t.id === 'splash-file' && t.files[0]) {
      try {
        state.settings.splashImg = await shrinkImage(t.files[0], 900);
      } catch (err) {
        toast(`No se pudo usar esa imagen (${err.message}).`);
        t.value = '';
        return;
      }
      t.value = '';
      await db.put('kv', state.settings, 'settings');
      syncSplashPrefs();
      render();
      toast('Imagen de bienvenida cambiada.');
    } else if (t.id === 'photo-file' && t.files[0]) {
      await setPhoto(t.dataset.id, t.files[0]);
      t.value = '';
    } else if (t.id === 'import-file' && t.files[0]) {
      await importData(t.files[0]);
      t.value = '';
    }
  });

  document.addEventListener('submit', (ev) => {
    if (ev.target.id === 'w-form') {
      ev.preventDefault();
      saveWeight(ev.target);
      return;
    }
    if (ev.target.id === 'w-goal-form') {
      ev.preventDefault();
      saveGoal(ev.target);
      return;
    }
    if (ev.target.id === 'custom-form') {
      ev.preventDefault();
      createCustomExercise(ev.target);
    }
    const syncForms = {
      'sync-setup-form': [(d) => vault.setup(d), 'Sincronización activada.'],
      'sync-link-form': [(d) => vault.link(d), 'Dispositivo vinculado. Tus datos ya están aquí.'],
      'sync-unlock-form': [(d) => vault.unlock(d.password), 'Listo. La sincronización sigue activa.'],
      'sync-pass-form': [(d) => vault.changePassword(d), 'Contraseña cambiada.'],
      'sync-token-form': [(d) => vault.updateToken(d.token), 'Token actualizado.'],
    };
    const sf = syncForms[ev.target.id];
    if (sf) {
      ev.preventDefault();
      syncForm(ev.target, sf[0], sf[1]);
    }
  });

  // Hoja inferior: el botón "atrás" de Android la cierra.
  const dlg = $('#sheet');
  dlg.addEventListener('close', () => {
    if (dlg.open) return; // se volvió a abrir con otro contenido
    if (choiceResolve) {
      choiceResolve('cancel');
      choiceResolve = null;
    }
    if (history.state && history.state.sheet) history.back();
    endPick();
  });
  // Esc o el gesto atrás sobre la confirmación cuentan como «Cancelar».
  $('#ask').addEventListener('cancel', () => ($('#ask').returnValue = 'cancel'));
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) closeSheet(); // toque fuera de la hoja
  });
  window.addEventListener('popstate', onPopState);

  // Guardar al salir de la app (por si el celular la cierra).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.active) saveActive();
    if (document.visibilityState === 'hidden' && restEnd > Date.now()) notifyRestRunning();
    if (document.visibilityState === 'visible') {
      if (state.active) keepAwake(true);
      if (restEnd) tickRest();
      clearRestNotif();
      // Si el celular congeló la app, no dejar pitidos atrasados.
      if (bgMode === 'soft' && restEnd && Date.now() - restEnd > 10000) bgStop();
    }
  });
}

/* ---------- iconos ---------- */

const svg = (d, extra = '') =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const ICON = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  up: svg('<path d="M6 14l6-6 6 6"/>'),
  down: svg('<path d="M6 10l6 6 6-6"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  trophy: svg('<path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>'),
  swap: svg('<path d="M7 7h12l-3-3M17 17H5l3 3"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  camera: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
};

// La bienvenida dura 2 s desde que se abre la app y luego se desvanece.
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  setTimeout(() => {
    el.classList.add('hide');
    setTimeout(() => el.remove(), 600);
  }, Math.max(0, 2000 - performance.now()));
}

init().then(hideSplash, (err) => {
  hideSplash();
  throw err;
}).catch((err) => {
  console.error(err);
  $('#main').innerHTML = `<p class="empty">No se pudo abrir la base de datos del navegador (${h(err.message)}). Si usas modo incógnito, abre la app en una ventana normal.</p>`;
});
