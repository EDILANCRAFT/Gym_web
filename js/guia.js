// Zona exacta que trabaja cada ejercicio de tu plan sobre la lámina de músculos.
// Pesos: 3 = principal, 2 = secundario, 1 = apoyo.

// Zonas sobre la lámina (813 × 1087): [x, y, radio x, radio y]. La figura de frente
// está a la izquierda (x < 430) y la de espaldas a la derecha.
export const ZONES = {
  pecho_sup: [[172, 318, 38, 15], [258, 318, 38, 15]],
  pecho_med: [[165, 345, 46, 18], [265, 345, 46, 18]],
  pecho_inf: [[172, 374, 40, 13], [258, 374, 40, 13]],
  delt_ant: [[104, 336, 20, 30], [326, 336, 20, 30]],
  delt_lat: [[80, 352, 13, 30], [350, 352, 13, 30], [478, 338, 13, 30], [762, 338, 13, 30]],
  delt_post: [[507, 330, 24, 28], [733, 330, 24, 28]],
  trap_sup: [[168, 290, 24, 11], [262, 290, 24, 11], [620, 282, 52, 26]],
  trap_med: [[620, 355, 34, 42]],
  biceps: [[75, 425, 20, 45], [355, 425, 20, 45]],
  antebrazo: [[52, 520, 15, 48], [378, 520, 15, 48], [458, 515, 15, 48], [782, 515, 15, 48]],
  triceps: [[480, 430, 22, 50], [760, 430, 22, 50]],
  dorsal: [[565, 435, 42, 58], [678, 435, 42, 58]],
  lumbar: [[620, 505, 28, 35]],
  abs_sup: [[215, 412, 36, 32]],
  abs_inf: [[215, 488, 34, 40]],
  oblicuos: [[150, 470, 15, 45], [280, 470, 15, 45]],
  gluteo: [[575, 580, 46, 50], [668, 580, 46, 50]],
  gluteo_med: [[548, 545, 20, 22], [695, 545, 20, 22]],
  cuadriceps: [[160, 680, 40, 92], [270, 680, 40, 92]],
  vasto_medial: [[188, 768, 16, 24], [242, 768, 16, 24]],
  aductores: [[192, 640, 14, 50], [238, 640, 14, 50]],
  isquios: [[565, 720, 40, 85], [675, 720, 40, 85]],
  gemelos: [[135, 880, 22, 65], [295, 880, 22, 65], [545, 870, 38, 70], [695, 870, 38, 70]],
};

export const ZONE_LABEL = {
  pecho_sup: 'Pecho superior',
  pecho_med: 'Pecho medio',
  pecho_inf: 'Pecho inferior',
  delt_ant: 'Hombro frontal',
  delt_lat: 'Hombro lateral',
  delt_post: 'Hombro posterior',
  trap_sup: 'Trapecio superior',
  trap_med: 'Trapecio medio y romboides',
  biceps: 'Bíceps',
  antebrazo: 'Antebrazo',
  triceps: 'Tríceps',
  dorsal: 'Dorsales',
  lumbar: 'Zona lumbar',
  abs_sup: 'Abdomen superior',
  abs_inf: 'Abdomen inferior',
  oblicuos: 'Oblicuos',
  gluteo: 'Glúteo mayor',
  gluteo_med: 'Glúteo medio',
  cuadriceps: 'Cuádriceps',
  vasto_medial: 'Cuádriceps (encima de la rodilla)',
  aductores: 'Aductores',
  isquios: 'Isquiotibiales',
  gemelos: 'Gemelos',
};

// Zonas por ejercicio del plan (las claves son las mismas de EX en app.js).
export const GUIDE = {
  pressBancaMancuernas: {
    zones: { pecho_med: 3, pecho_sup: 2, pecho_inf: 2, delt_ant: 2, triceps: 1 },
  },
  pressInclinadoMancuernas: {
    zones: { pecho_sup: 3, delt_ant: 2, pecho_med: 1, triceps: 1 },
  },
  pressDeclinadoMancuernas: {
    zones: { pecho_inf: 3, pecho_med: 2, triceps: 1 },
  },
  pressMilitar: {
    zones: { delt_ant: 3, delt_lat: 2, triceps: 2, trap_sup: 1 },
  },
  lateralesPolea: {
    zones: { delt_lat: 3, delt_ant: 1, trap_sup: 1 },
  },
  aperturaInversa: {
    zones: { delt_post: 3, trap_med: 2, delt_lat: 1 },
  },
  facePull: {
    zones: { delt_post: 3, trap_med: 2, trap_sup: 1, delt_lat: 1 },
  },
  francesTrasNuca: {
    zones: { triceps: 3 },
  },
  extTricepsPolea: {
    zones: { triceps: 3, antebrazo: 1 },
  },
  jalonNeutro: {
    zones: { dorsal: 3, biceps: 2, trap_med: 1, delt_post: 1, antebrazo: 1 },
  },
  remo: {
    zones: { dorsal: 3, trap_med: 2, delt_post: 1, biceps: 1, antebrazo: 1 },
  },
  hiperextension: {
    zones: { lumbar: 3, gluteo: 2, isquios: 2 },
  },
  curlInclinado: {
    zones: { biceps: 3, antebrazo: 1, delt_ant: 1 },
  },
  curlPolea: {
    zones: { biceps: 3, antebrazo: 1 },
  },
  hackSquat: {
    zones: { cuadriceps: 3, vasto_medial: 2, gluteo: 2, aductores: 1 },
  },
  prensaVertical: {
    zones: { cuadriceps: 3, gluteo: 2, aductores: 1, isquios: 1 },
  },
  legExtension: {
    zones: { cuadriceps: 3, vasto_medial: 3 },
  },
  legCurlAcostado: {
    zones: { isquios: 3, gemelos: 1 },
  },
  gemelos: {
    zones: { gemelos: 3 },
  },
  dragonFlag: {
    zones: { abs_inf: 3, abs_sup: 2, oblicuos: 2 },
  },
  crunchLateral: {
    zones: { oblicuos: 3, abs_sup: 1 },
  },
  warmup: {
    zones: { cuadriceps: 2, gluteo: 1, gemelos: 1 },
  },
  intervals: {
    zones: { cuadriceps: 3, gluteo: 2, isquios: 1, gemelos: 1 },
  },
};

// Estiramientos (por nombre).
export const STRETCH_GUIDE = {
  'Estiramiento de dorsales': { zones: { dorsal: 3, triceps: 1 } },
  'Postura del niño': { zones: { lumbar: 3, dorsal: 2, gluteo: 1 } },
  'Gato-vaca': { zones: { lumbar: 3, trap_med: 2, abs_sup: 1 } },
  'Estiramiento de pecho en el marco de la puerta': { zones: { pecho_med: 3, pecho_sup: 2, delt_ant: 2 } },
  'Estiramiento de bíceps en la pared': { zones: { biceps: 3, antebrazo: 1, delt_ant: 1 } },
  'Estiramiento de tríceps tras la cabeza': { zones: { triceps: 3, dorsal: 1 } },
  'Estiramiento de hombro cruzado': { zones: { delt_post: 3, delt_lat: 2, trap_med: 1 } },
  'Estiramiento de cuádriceps de pie': { zones: { cuadriceps: 3, vasto_medial: 1 } },
  'Estiramiento de isquiotibiales': { zones: { isquios: 3, gemelos: 1, lumbar: 1 } },
  'Estiramiento de flexores de cadera': { zones: { cuadriceps: 2, aductores: 1, abs_inf: 1 } },
};
