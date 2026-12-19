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
    name: es ? main.name.trim() : nameToEs(main.name.trim()),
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
  return k in MUSCLE_EN ? MUSCLE_EN[k] : MUSCLE_FIX[k] || cap(k);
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
const equipEs = (e) => EQUIP_EN[String(e || '').toLowerCase().trim()] || EQUIP_FIX[String(e || '').toLowerCase().trim()] || cap(e);

/* ---------- nombres y textos en español ----------
   Las bases de ejercicios vienen casi todas en inglés. Los nombres se traducen
   con reglas (equipo + variante + movimiento); los textos largos se traducen en
   el celular cuando este lo permite, y si no, la app muestra su guía en español. */

const EN_WORDS = /\b(the|and|with|your|you|keep|hold|slowly|back|position|starting|start|lower|raise|repeat|until|while|arms?|legs?|feet|hands?|knees?|elbows?|shoulders?|chest|bench|floor|grip|weight|push|pull|press|curl|squat|lunge|row|stretch|raise)\b/gi;
const ES_WORDS = /\b(el|la|los|las|con|tu|tus|de|del|y|hasta|mant[eé]n|baja|sube|hacia|para|que|una?|brazos?|piernas?|pies|manos|rodillas|codos|hombros|pecho|banco|piso|agarre|peso)\b/gi;

// ¿El texto está en inglés? Compara palabras frecuentes de cada idioma.
export function isEnglishText(t) {
  const s = String(t || '');
  if (!s.trim()) return false;
  if (/[áéíóúñ¿¡]/i.test(s)) return false;
  const en = (s.match(EN_WORDS) || []).length;
  const es = (s.match(ES_WORDS) || []).length;
  return en > es;
}

const NAME_EQUIP = [
  [/\b(smith machine|smith)\b/, 'en máquina Smith'],
  [/\b(ez[- ]?bar|ez[- ]?barbell|ez[- ]?curl bar|e-z curl bar|ez)\b/, 'con barra Z'],
  [/\b(trap bar|hex bar)\b/, 'con barra hexagonal'],
  [/\b(dumbbells?|db)\b/, 'con mancuernas'],
  [/\b(barbell|olympic barbell)\b/, 'con barra'],
  [/\b(cables?)\b/, 'en polea'],
  [/\b(lever|machine|sled|leverage)\b/, 'en máquina'],
  [/\b(resistance bands?|bands?)\b/, 'con banda'],
  [/\b(kettlebells?)\b/, 'con kettlebell'],
  [/\b(medicine ball)\b/, 'con balón medicinal'],
  [/\b(stability ball|exercise ball|swiss ball)\b/, 'en balón suizo'],
  [/\b(bosu ball|bosu)\b/, 'en bosu'],
  [/\b(suspension|trx)\b/, 'en TRX'],
  [/\b(weighted)\b/, 'con peso'],
  [/\b(assisted)\b/, 'asistido'],
  [/\b(body ?weight|body only)\b/, ''],
];

// Movimientos: [patrón, nombre, femenino].
const NAME_BASE = [
  [/\bclose[- ]grip bench press\b/, 'press de banca agarre cerrado'],
  [/\bbench press\b/, 'press de banca'],
  [/\b(military press|overhead press|shoulder press)\b/, 'press de hombros'],
  [/\barnold press\b/, 'press Arnold'],
  [/\bchest press\b/, 'press de pecho'],
  [/\bfloor press\b/, 'press en el piso'],
  [/\bleg press\b/, 'prensa de piernas', true],
  [/\bpush[- ]?press\b/, 'push press'],
  [/\bhack squat\b/, 'sentadilla hack', true],
  [/\bfront squat\b/, 'sentadilla frontal', true],
  [/\bgoblet squat\b/, 'sentadilla goblet', true],
  [/\bsplit squat\b/, 'sentadilla dividida', true],
  [/\bsquats?\b/, 'sentadilla', true],
  [/\bplie\b/, 'sentadilla plié', true],
  [/\blunges?\b/, 'zancada', true],
  [/\bstep[- ]?ups?\b/, 'subida al cajón', true],
  [/\b(romanian deadlift|rdl)\b/, 'peso muerto rumano'],
  [/\b(stiff[- ]leg(ged)? deadlift)\b/, 'peso muerto con piernas rígidas'],
  [/\bdeadlifts?\b/, 'peso muerto'],
  [/\bgood mornings?\b/, 'buenos días'],
  [/\bhip thrusts?\b/, 'hip thrust'],
  [/\bside bridges?\b/, 'plancha lateral', true],
  [/\b(glute bridge|hip bridge|bridge)\b/, 'puente de glúteos'],
  [/\bcalf raises?\b/, 'elevación de talones', true],
  [/\bshrugs?\b/, 'encogimiento de hombros'],
  [/\bupright rows?\b/, 'remo al mentón'],
  [/\blateral raises?\b/, 'elevación lateral', true],
  [/\bfront raises?\b/, 'elevación frontal', true],
  [/\b(rear delt(oid)? (fly|flye|raise|row)s?|reverse (fly|flye)s?)\b/, 'apertura inversa', true],
  [/\bface pulls?\b/, 'face pull'],
  [/\bpec deck\b/, 'pec deck'],
  [/\b(fly|flye|flyes|flys)\b/, 'apertura', true],
  [/\bcrossovers?\b/, 'cruce de poleas'],
  [/\bpull[- ]?overs?\b/, 'pullover'],
  [/\bhammer curls?\b/, 'curl martillo'],
  [/\bpreacher curls?\b/, 'curl en banco Scott'],
  [/\bconcentration curls?\b/, 'curl concentrado'],
  [/\bspider curls?\b/, 'curl araña'],
  [/\bwrist curls?\b/, 'curl de muñeca'],
  [/\b(leg curl|hamstring curl)s?\b/, 'curl femoral'],
  [/\bcurls?\b/, 'curl'],
  [/\bleg extensions?\b/, 'extensión de piernas', true],
  [/\b(skull ?crushers?|lying triceps extensions?)\b/, 'rompecráneos'],
  [/\b(push ?downs?|press ?downs?)\b/, 'extensión de tríceps hacia abajo', true],
  [/\b(triceps?|tricep) extensions?\b/, 'extensión de tríceps', true],
  [/\bkick ?backs?\b/, 'patada', true],
  [/\b(back extensions?|hyperextensions?)\b/, 'hiperextensión', true],
  [/\bextensions?\b/, 'extensión', true],
  [/\b(lat )?pull ?downs?\b/, 'jalón al pecho'],
  [/\bchin[- ]?ups?\b/, 'dominada supina', true],
  [/\bpull[- ]?ups?\b/, 'dominada', true],
  [/\bpush[- ]?ups?\b/, 'flexión de pecho', true],
  [/\bdips?\b/, 'fondos'],
  [/\brows?\b/, 'remo'],
  [/\b(sit[- ]?ups?)\b/, 'abdominal'],
  [/\breverse crunch(es)?\b/, 'crunch inverso'],
  [/\bcrunch(es)?\b/, 'crunch'],
  [/\b(hanging )?leg raises?\b/, 'elevación de piernas', true],
  [/\bknee raises?\b/, 'elevación de rodillas', true],
  [/\bside planks?\b/, 'plancha lateral', true],
  [/\bplanks?\b/, 'plancha', true],
  [/\brussian twists?\b/, 'giro ruso'],
  [/\b(wood ?chop(per)?s?)\b/, 'leñador'],
  [/\b(ab )?(roll ?outs?|wheel|roller)\b/, 'rueda abdominal', true],
  [/\bair bike\b/, 'bicicleta de aire', true],
  [/\bmountain climbers?\b/, 'escalador'],
  [/\bburpees?\b/, 'burpee'],
  [/\bjumping jacks?\b/, 'jumping jacks'],
  [/\bfarmers? walk\b/, 'caminata de granjero', true],
  [/\bcleans?\b/, 'cargada', true],
  [/\bsnatch(es)?\b/, 'arranque'],
  [/\bthrusters?\b/, 'thruster'],
  [/\bswings?\b/, 'swing'],
  [/\badduct(ion|or)s?\b/, 'aducción', true],
  [/\babduct(ion|or)s?\b/, 'abducción', true],
  [/\brotations?\b/, 'rotación', true],
  [/\btwists?\b/, 'giro'],
  [/\bstretch(es)?\b/, 'estiramiento'],
  [/\bpress\b/, 'press'],
  [/\braises?\b/, 'elevación', true],
  [/\bwalk(ing)?\b/, 'caminata', true],
  [/\b(run|running|jog|jogging)\b/, 'trote'],
  [/\b(bike|bicycle|cycling|bicycling)\b/, 'bicicleta', true],
];

// Variantes: [patrón, masculino, femenino].
const NAME_MOD = [
  [/\b(close|narrow)[- ]grip\b/, 'agarre cerrado', 'agarre cerrado', 'grip'],
  [/\bwide[- ]grip\b/, 'agarre abierto', 'agarre abierto', 'grip'],
  [/\b(neutral|parallel|hammer)[- ]grip\b/, 'agarre neutro', 'agarre neutro', 'grip'],
  [/\b(underhand|supinated|reverse)[- ]grip\b/, 'agarre supino', 'agarre supino', 'grip'],
  [/\b(overhand|pronated)[- ]grip\b/, 'agarre prono', 'agarre prono', 'grip'],
  [/\bincline\b/, 'inclinado', 'inclinada'],
  [/\bdecline\b/, 'declinado', 'declinada'],
  [/\breverse\b/, 'inverso', 'inversa'],
  [/\balternat(e|ing)\b/, 'alterno', 'alterna'],
  [/\bside\b/, 'lateral', 'lateral'],
  [/\bfront\b/, 'frontal', 'frontal'],
  [/\brear\b/, 'posterior', 'posterior'],
  [/\boblique\b/, 'oblicuo', 'oblicua'],
  [/\bsumo\b/, 'sumo', 'sumo'],
  [/\bbulgarian\b/, 'búlgaro', 'búlgara'],
  [/\bisometric\b/, 'isométrico', 'isométrica'],
  [/\bpartial\b/, 'parcial', 'parcial'],
  [/\b(one|single)[- ]arm\b/, 'a una mano', 'a una mano'],
  [/\b(one|single)[- ]leg\b/, 'a una pierna', 'a una pierna'],
  [/\boverhead\b/, 'sobre la cabeza', 'sobre la cabeza'],
  [/\bbehind (the )?(neck|head)\b/, 'tras nuca', 'tras nuca'],
  [/\bbent[- ]over\b/, 'inclinado hacia adelante', 'inclinada hacia adelante'],
  [/\bwith rope\b|\brope\b/, 'con cuerda', 'con cuerda'],
  [/\bpause[d]?\b/, 'con pausa', 'con pausa'],
  [/\b(jump|jumping)\b/, 'con salto', 'con salto'],
  [/\bseated\b/, 'sentado', 'sentado', 'pose'],
  [/\bstanding\b/, 'de pie', 'de pie', 'pose'],
  [/\blying\b/, 'acostado', 'acostado', 'pose'],
  [/\bkneeling\b/, 'de rodillas', 'de rodillas', 'pose'],
  [/\bhanging\b/, 'colgado', 'colgado', 'pose'],
  [/\bwalking\b/, 'caminando', 'caminando', 'pose'],
];

// Convierte un nombre en inglés a español. Si no reconoce el movimiento, lo deja igual.
export function nameToEs(name) {
  const raw = String(name || '').trim();
  if (!raw || !isEnglishName(raw)) return raw;
  let t = ' ' + raw.toLowerCase().replace(/[()\[\],]/g, ' ').replace(/\s+-\s+/g, ' ').replace(/\s+/g, ' ') + ' ';
  let equip = '';
  for (const [re, es] of NAME_EQUIP) {
    if (re.test(t)) {
      if (!equip && es) equip = es;
      t = t.replace(re, ' ');
    }
  }
  let base = '';
  let fem = false;
  for (const [re, es, f] of NAME_BASE) {
    if (re.test(t)) {
      base = es;
      fem = !!f;
      t = t.replace(re, ' ');
      break;
    }
  }
  const mods = [];
  for (const [re, m, f, kind] of NAME_MOD) {
    if (re.test(t)) {
      mods.push([m, f, kind || 'mod']);
      t = t.replace(re, ' ');
    }
  }
  if (!base) return raw; // movimiento desconocido: mejor el nombre original que uno inventado
  const rest = t.replace(/\b(the|a|an|on|with|to|of|and|for|in|at|position|exercise|variation|version|v\. ?\d|medium|grip)\b/g, ' ').trim().replace(/\s+/g, ' ');
  const pick = (kind) => mods.filter((x) => x[2] === kind).map(([m, f]) => (fem ? f : m));
  // Orden: movimiento, variante, postura, equipo y, al final, el agarre.
  const parts = [base, ...pick('mod'), ...pick('pose')];
  if (equip && !base.includes(equip.split(' ').pop().slice(0, 5))) parts.push(equip);
  let out = parts.join(' ').replace(/\s+/g, ' ').trim();
  const grips = pick('grip');
  if (grips.length) out += `, ${grips.join(', ')}`;
  if (rest && rest.length <= 18 && !/\d{2,}/.test(rest)) out += ` (${rest})`;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

// Un nombre está en inglés si no tiene tildes y usa palabras inglesas típicas de ejercicios.
export function isEnglishName(n) {
  const s = String(n || '').toLowerCase();
  if (/[áéíóúñ]/.test(s)) return false;
  if (/\b(de|con|en|la|el|los|las|al|del|para|sobre|tras|sentado|polea|mancuernas|barra|prensa|remo|sentadilla|zancada|estiramiento|apertura)\b/.test(s)) return false;
  return /\b(?:dumbbell|barbell|cable|lever|machine|band|kettlebell|press|curl|squat|lunge|row|raise|fly|flye|extension|pulldown|pushdown|pull|push|deadlift|crunch|plank|stretch|shrug|dip|bridge|thrust|kickback|incline|decline|seated|standing|lying|grip|calf|leg|arm|chest|back|shoulder|hip|twist|walk|jump|bike|sit|up|roller|wheel|swing|clean|snatch|burpee|climber|jack|ab)s?\b/.test(s);
}

const MUSCLE_FIX = {
  core: 'Abdomen', 'upper chest': 'Pecho', 'lower chest': 'Pecho', pecs: 'Pecho', 'inner thighs': 'Aductores', groin: 'Aductores',
  brachialis: 'Bíceps', 'rotator cuff': 'Hombros', 'rear delts': 'Hombros', 'front delts': 'Hombros', ankles: 'Gemelos',
  'ankle stabilizers': 'Gemelos', feet: 'Gemelos', shins: 'Tibial', 'grip muscles': 'Antebrazos', 'wrist flexors': 'Antebrazos',
  'wrist extensors': 'Antebrazos', hands: 'Antebrazos', rhomboids: 'Trapecio', sternocleidomastoid: 'Cuello', 'lower abs': 'Abdomen',
  'upper abs': 'Abdomen', 'hip abductors': 'Abductores', 'hip adductors': 'Aductores', 'erector spinae': 'Espalda baja',
  latissimus: 'Dorsales', 'teres major': 'Dorsales', 'teres minor': 'Hombros', infraspinatus: 'Hombros', quadratus: 'Espalda baja',
};
const EQUIP_FIX = {
  'wheel roller': 'Rueda abdominal', 'stationary bike': 'Bicicleta estática', 'elliptical machine': 'Elíptica',
  'stepmill machine': 'Escaladora', 'skierg machine': 'Máquina de esquí', 'upper body ergometer': 'Ergómetro de brazos',
  rope: 'Polea', 'body weight': 'Peso corporal', weighted: 'Peso corporal',
};
// Corrige nombres de músculos y equipos que quedaron en inglés.
export const muscleFix = (m) => MUSCLE_EN[String(m || '').toLowerCase().trim()] ?? MUSCLE_FIX[String(m || '').toLowerCase().trim()] ?? m;
export const equipFix = (q) => EQUIP_EN[String(q || '').toLowerCase().trim()] ?? EQUIP_FIX[String(q || '').toLowerCase().trim()] ?? q;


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
        name: nameToEs(cap(x.name)),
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
        name: nameToEs(cap(x.name)),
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
