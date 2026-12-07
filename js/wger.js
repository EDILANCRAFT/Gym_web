// Descarga del catálogo de ejercicios desde wger (https://wger.de).
// Se ejecuta una sola vez (o cuando el usuario pide actualizar) y el
// resultado se guarda en el celular para usarlo sin internet.

const BASE = 'https://wger.de/api/v2';
const LANG_ES = 4;
const LANG_EN = 2;
const PAGE = 100;

export const CATEGORIES = {
  Pecho: '#C7362F',
  Espalda: '#1F4FD1',
  Piernas: '#D99A0B',
  Hombros: '#1E8E57',
  Brazos: '#7A4FC8',
  Abdomen: '#0F8A8A',
  Pantorrillas: '#9A6630',
  Cardio: '#D2557F',
  Estiramiento: '#0EA5E9',
  Otros: '#6B7686',
};

const CATEGORY_ES = {
  Abs: 'Abdomen',
  Arms: 'Brazos',
  Back: 'Espalda',
  Calves: 'Pantorrillas',
  Cardio: 'Cardio',
  Chest: 'Pecho',
  Legs: 'Piernas',
  Shoulders: 'Hombros',
};

const EQUIPMENT_ES = {
  Barbell: 'Barra',
  'SZ-Bar': 'Barra Z',
  Dumbbell: 'Mancuernas',
  'Gym mat': 'Colchoneta',
  'Swiss Ball': 'Balón suizo',
  'Pull-up bar': 'Barra de dominadas',
  'none (bodyweight exercise)': 'Peso corporal',
  Bench: 'Banco',
  'Incline bench': 'Banco inclinado',
  Kettlebell: 'Kettlebell',
  'Resistance band': 'Banda elástica',
  Cable: 'Polea',
  Machine: 'Máquina',
};

const MUSCLE_ES = {
  biceps: 'Bíceps',
  'biceps brachii': 'Bíceps',
  shoulders: 'Hombros',
  'anterior deltoid': 'Hombros',
  chest: 'Pecho',
  'pectoralis major': 'Pecho',
  triceps: 'Tríceps',
  'triceps brachii': 'Tríceps',
  abs: 'Abdomen',
  'rectus abdominis': 'Abdomen',
  calves: 'Gemelos',
  gastrocnemius: 'Gemelos',
  glutes: 'Glúteos',
  'gluteus maximus': 'Glúteos',
  lats: 'Dorsales',
  'latissimus dorsi': 'Dorsales',
  hamstrings: 'Isquiotibiales',
  'biceps femoris': 'Isquiotibiales',
  quads: 'Cuádriceps',
  'quadriceps femoris': 'Cuádriceps',
  obliques: 'Oblicuos',
  'obliquus externus abdominis': 'Oblicuos',
  brachialis: 'Braquial',
  soleus: 'Sóleo',
  trapezius: 'Trapecio',
  'serratus anterior': 'Serrato',
};

const langId = (l) => (l && typeof l === 'object' ? l.id : l);

function muscleName(m) {
  const en = (m.name_en || '').trim();
  const latin = (m.name || '').trim();
  return MUSCLE_ES[en.toLowerCase()] || MUSCLE_ES[latin.toLowerCase()] || en || latin;
}

function htmlToText(html) {
  if (!html) return '';
  const withBreaks = String(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div|h\d)>/gi, '\n');
  const doc = new DOMParser().parseFromString(withBreaks, 'text/html');
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

const uniq = (arr) => [...new Set(arr.filter(Boolean))];

// Convierte un registro de /exerciseinfo/ al formato interno de la app.
// wger ha usado "translations" y, en versiones anteriores, "exercises"
// para la lista de nombres por idioma; se aceptan ambos.
export function normalizeExercise(raw) {
  const translations = raw.translations || raw.exercises || [];
  const named = translations.filter((t) => t && t.name && t.name.trim());
  const es = named.find((t) => langId(t.language) === LANG_ES);
  const en = named.find((t) => langId(t.language) === LANG_EN);
  const main = es || en;
  if (!main) return null;

  const images = raw.images || [];
  const image = (images.find((i) => i.is_main) || images[0] || {}).image || '';
  const categoryRaw = raw.category && raw.category.name;

  return {
    id: 'w' + raw.id,
    source: 'wger',
    name: main.name.trim(),
    nameEn: en ? en.name.trim() : '',
    description: htmlToText((es && es.description) || (en && en.description) || ''),
    category: CATEGORY_ES[categoryRaw] || 'Otros',
    muscles: uniq((raw.muscles || []).map(muscleName)),
    musclesSecondary: uniq((raw.muscles_secondary || []).map(muscleName)),
    equipment: uniq((raw.equipment || []).map((e) => EQUIPMENT_ES[e.name] || e.name)),
    image: image.replace(/^http:/, 'https:'),
  };
}

export async function downloadCatalog(onProgress) {
  let url = `${BASE}/exerciseinfo/?limit=${PAGE}&offset=0`;
  const out = [];
  let processed = 0;
  let total = 0;

  while (url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`wger respondió con el código ${res.status}`);
    const page = await res.json();
    total = page.count || total;
    for (const raw of page.results || []) {
      processed++;
      const ex = normalizeExercise(raw);
      if (ex) out.push(ex);
    }
    if (onProgress) onProgress(processed, total);
    url = page.next ? page.next.replace(/^http:/, 'https:') : null;
  }

  // Quitar duplicados por nombre (wger tiene algunas variantes repetidas).
  const seen = new Set();
  return out.filter((e) => {
    const key = e.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* ---------- más ejercicios con imagen: Free Exercise DB y ExerciseDB ----------
   Free Exercise DB: unos 870 ejercicios de dominio público, cada uno con dos fotos
   (inicio y final). https://github.com/yuhonas/free-exercise-db
   ExerciseDB V1 (versión gratuita): unos 1.500 ejercicios, cada uno con su GIF
   animado. Uso no comercial y con atribución. https://exercisedb.dev
   Sus ejercicios se suman al catálogo; las imágenes son de ese ejercicio concreto. */

const FEDB_JSON = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json';
export const FEDB_IMG = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';
const EDB_API = 'https://oss.exercisedb.dev/api/v1/exercises';

const STOP = new Set(['with', 'the', 'a', 'an', 'on', 'and', 'of', 'to', 'in', 'for', 'version', 'exercise']);

// Palabras clave de un nombre en inglés, en singular y sin palabras de relleno.
export function nameTokens(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/([a-z])-([a-z])/g, '$1$2') // pull-ups y pullups son lo mismo
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

// Clave de comparación: las mismas palabras, sin importar el orden.
export const nameKey = (s) => [...new Set(nameTokens(s))].sort().join(' ');

const cap = (s) => {
  s = String(s || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
};
const uniqNE = (arr) => [...new Set(arr.filter(Boolean))];

const MUSCLE_EN = {
  abdominals: 'Abdomen', abs: 'Abdomen', obliques: 'Oblicuos', chest: 'Pecho', pectorals: 'Pecho',
  shoulders: 'Hombros', delts: 'Hombros', 'rear deltoids': 'Hombros', deltoids: 'Hombros',
  biceps: 'Bíceps', triceps: 'Tríceps', forearms: 'Antebrazos', wrists: 'Antebrazos',
  lats: 'Dorsales', 'latissimus dorsi': 'Dorsales', 'middle back': 'Dorsales', 'upper back': 'Dorsales', back: 'Dorsales',
  traps: 'Trapecio', trapezius: 'Trapecio', 'lower back': 'Espalda baja', spine: 'Espalda baja',
  glutes: 'Glúteos', quadriceps: 'Cuádriceps', quads: 'Cuádriceps', hamstrings: 'Isquiotibiales',
  calves: 'Gemelos', soleus: 'Sóleo', adductors: 'Aductores', abductors: 'Abductores',
  'serratus anterior': 'Serrato', neck: 'Cuello', 'hip flexors': 'Flexores de cadera',
  'cardiovascular system': '', 'levator scapulae': 'Trapecio',
};
const muscleEs = (m) => {
  const k = String(m || '').toLowerCase().trim();
  return k in MUSCLE_EN ? MUSCLE_EN[k] : cap(k);
};

const EQUIP_EN = {
  barbell: 'Barra', 'olympic barbell': 'Barra', dumbbell: 'Mancuernas', cable: 'Polea', rope: 'Polea',
  machine: 'Máquina', 'leverage machine': 'Máquina', 'sled machine': 'Máquina', 'smith machine': 'Máquina Smith',
  'body weight': 'Peso corporal', 'body only': 'Peso corporal', weighted: 'Peso corporal', assisted: 'Máquina asistida',
  kettlebell: 'Kettlebell', kettlebells: 'Kettlebell', band: 'Banda elástica', bands: 'Banda elástica',
  'resistance band': 'Banda elástica', 'ez barbell': 'Barra Z', 'e-z curl bar': 'Barra Z', 'trap bar': 'Barra hexagonal',
  'stability ball': 'Balón suizo', 'exercise ball': 'Balón suizo', 'medicine ball': 'Balón medicinal',
  'bosu ball': 'Bosu', 'foam roll': 'Rodillo', roller: 'Rodillo', tire: 'Neumático', hammer: 'Martillo', other: 'Otro',
};
const equipEs = (e) => EQUIP_EN[String(e || '').toLowerCase().trim()] || cap(e);

// Palabra de equipo en un nombre inglés y el equipo en español que le corresponde.
const EQUIP_TOKEN = {
  barbell: 'Barra', dumbbell: 'Mancuernas', cable: 'Polea', lever: 'Máquina', machine: 'Máquina', smith: 'Máquina Smith',
  band: 'Banda elástica', kettlebell: 'Kettlebell', ez: 'Barra Z', bodyweight: 'Peso corporal',
};

const CAT_FROM_MUSCLE = {
  Pecho: 'Pecho', Hombros: 'Hombros', Bíceps: 'Brazos', Tríceps: 'Brazos', Antebrazos: 'Brazos',
  Dorsales: 'Espalda', Trapecio: 'Espalda', 'Espalda baja': 'Espalda', Abdomen: 'Abdomen', Oblicuos: 'Abdomen',
  Serrato: 'Abdomen', Glúteos: 'Piernas', Cuádriceps: 'Piernas', Isquiotibiales: 'Piernas', Aductores: 'Piernas',
  Abductores: 'Piernas', 'Flexores de cadera': 'Piernas', Gemelos: 'Pantorrillas', Sóleo: 'Pantorrillas',
};
const CAT_FROM_BODYPART = {
  chest: 'Pecho', back: 'Espalda', shoulders: 'Hombros', 'upper arms': 'Brazos', 'lower arms': 'Brazos',
  'upper legs': 'Piernas', 'lower legs': 'Pantorrillas', waist: 'Abdomen', cardio: 'Cardio', neck: 'Otros',
};

const stepsText = (list) =>
  (Array.isArray(list) ? list : [])
    .map((x) => String(x).replace(/^step\s*:?\s*\d+\s*[:.)-]?\s*/i, '').trim())
    .filter(Boolean)
    .join('\n\n');

export async function downloadFedb() {
  const res = await fetch(FEDB_JSON, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Free Exercise DB respondió con el código ${res.status}`);
  const raw = await res.json();
  return raw
    .filter((x) => x && x.name && Array.isArray(x.images) && x.images.length)
    .map((x) => {
      const muscles = uniqNE((x.primaryMuscles || []).map(muscleEs));
      return {
        id: 'f' + String(x.id || x.name).replace(/\W+/g, '_'),
        source: 'fedb',
        name: cap(x.name),
        nameEn: cap(x.name),
        description: stepsText(x.instructions),
        category: x.category === 'cardio' ? 'Cardio' : CAT_FROM_MUSCLE[muscles[0]] || 'Otros',
        muscles,
        musclesSecondary: uniqNE((x.secondaryMuscles || []).map(muscleEs)).filter((m) => !muscles.includes(m)),
        equipment: x.equipment ? [equipEs(x.equipment)] : [],
        image: '',
        altImages: x.images.slice(0, 2).map((p) => FEDB_IMG + p),
        altName: x.name,
      };
    });
}

export async function downloadEdb(onProgress) {
  const out = [];
  const seen = new Set();
  const limit = 100;
  for (let offset = 0; offset < 3000; offset += limit) {
    const res = await fetch(`${EDB_API}?offset=${offset}&limit=${limit}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`ExerciseDB respondió con el código ${res.status}`);
    const body = await res.json();
    const page = Array.isArray(body) ? body : body.data || [];
    let added = 0;
    for (const x of page) {
      const key = x && (x.exerciseId || x.name);
      if (!x || !x.name || !x.gifUrl || seen.has(key)) continue;
      seen.add(key);
      const muscles = uniqNE((x.targetMuscles || []).map(muscleEs));
      out.push({
        id: 'e' + String(x.exerciseId || x.name).replace(/\W+/g, '_'),
        source: 'edb',
        name: cap(x.name),
        nameEn: cap(x.name),
        description: stepsText(x.instructions),
        category: CAT_FROM_BODYPART[String((x.bodyParts || [])[0] || '').toLowerCase()] || CAT_FROM_MUSCLE[muscles[0]] || 'Otros',
        muscles,
        musclesSecondary: uniqNE((x.secondaryMuscles || []).map(muscleEs)).filter((m) => !muscles.includes(m)),
        equipment: uniqNE((x.equipments || []).map(equipEs)),
        image: '',
        gif: String(x.gifUrl).replace(/^http:/, 'https:'),
        gifName: x.name,
      });
      added++;
    }
    if (onProgress) onProgress(out.length);
    const meta = body && body.metadata;
    if (!page.length || !added || (meta && 'nextPage' in meta && !meta.nextPage)) break;
  }
  return out;
}

function fillMissing(t, x) {
  if (!t.description && x.description) t.description = x.description;
  if (!(t.muscles && t.muscles.length) && x.muscles.length) {
    t.muscles = x.muscles;
    t.musclesSecondary = x.musclesSecondary;
  }
  if (!(t.equipment && t.equipment.length) && x.equipment.length) t.equipment = x.equipment;
}

function attach(t, x) {
  if (x.gif && !t.gif) {
    t.gif = x.gif;
    t.gifName = x.gifName;
  }
  if (x.altImages && !t.image && !(t.altImages && t.altImages.length)) {
    t.altImages = x.altImages;
    t.altName = x.altName;
  }
}

// Une wger, ExerciseDB y Free Exercise DB en un solo catálogo.
// - Si dos ejercicios tienen exactamente las mismas palabras clave, son el mismo: se unen.
// - Si uno de wger o tuyo no tiene imagen, toma la de otro que se llama igual más una
//   palabra de equipo que coincide con el suyo («Bench Press» con barra = «Barbell bench press»).
// Nunca se usa una imagen por parecido suelto de palabras.
export function mergeSources(base, fedb, edb, extra = []) {
  for (const e of [...base, ...extra]) {
    delete e.altImages;
    delete e.altName;
    delete e.gif;
    delete e.gifName;
    delete e.webImages;
    delete e.webIndex;
    delete e.webTried;
  }
  const out = [...base];
  const byKey = new Map();
  for (const e of base) {
    const k = nameKey(e.nameEn || e.name);
    if (k && !byKey.has(k)) byKey.set(k, e);
  }
  const others = new Map(); // clave -> ejercicio de ExerciseDB o Free Exercise DB
  let merged = 0;
  let added = 0;
  for (const x of [...edb, ...fedb]) {
    const k = nameKey(x.nameEn);
    if (!k) continue;
    if (!others.has(k)) others.set(k, x);
    else attach(others.get(k), x);
    const t = byKey.get(k);
    if (t) {
      attach(t, x);
      fillMissing(t, x);
      merged++;
    } else {
      out.push(x);
      byKey.set(k, x);
      added++;
    }
  }
  // Segunda pasada: misma frase más el equipo correcto.
  for (const e of [...out, ...extra]) {
    if (e.source === 'edb' || e.source === 'fedb') continue;
    const needsImg = !e.image && !(e.altImages && e.altImages.length);
    if (!needsImg && e.gif) continue;
    const names = [e.nameEn, ...(e.aliases || [])].filter(Boolean);
    for (const n of names) {
      const toks = nameTokens(n);
      if (!toks.length) continue;
      for (const [tok, eq] of Object.entries(EQUIP_TOKEN)) {
        if (toks.includes(tok)) continue;
        if (e.equipment && e.equipment.length && !e.equipment.includes(eq)) continue;
        const x = others.get(nameKey([...toks, tok].join(' ')));
        if (x) attach(e, x);
      }
      const x = others.get(nameKey(n));
      if (x) attach(e, x);
    }
  }
  return { list: out, merged, added };
}
