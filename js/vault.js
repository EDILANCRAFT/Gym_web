// Sincronización cifrada entre tus dispositivos.
//
// Tus datos se cifran en el celular con tu contraseña (AES-256-GCM, clave
// derivada con PBKDF2-SHA256 y 600 000 iteraciones) y se guardan como un solo
// archivo en un repositorio PRIVADO tuyo de GitHub. GitHub solo ve datos
// cifrados. La contraseña nunca se guarda ni se envía: en cada dispositivo se
// pide una vez, se deriva la clave y se guarda como clave no exportable.
//
// Todo vive dentro de `vault` para no chocar con otros nombres de la app.

export const vault = (() => {
  const ITER = 600000;
  const FILE = 'serie-datos.enc';
  const API = 'https://api.github.com';
  const MIN_PW = 12;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  let db = null;
  let hooks = { onApplied: async () => {}, onStatus: () => {}, choose: async () => 'cloud' };
  let running = null;
  let again = false;
  let timer = null;
  let lastAuto = 0;

  /* ---------- utilidades ---------- */

  function toB64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(b64) {
    const s = atob(String(b64).replace(/\s+/g, ''));
    const u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return u8;
  }
  const b64url = (b) => toB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64url = (s) => fromB64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

  async function gzip(bytes) {
    if (typeof CompressionStream !== 'function') return { z: false, bytes };
    const out = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    return { z: true, bytes: new Uint8Array(out) };
  }
  async function gunzip(bytes) {
    const out = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return new Uint8Array(out);
  }

  class VaultError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }

  /* ---------- cifrado ---------- */

  async function deriveKey(password, saltB64, iter = ITER) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: fromB64(saltB64), iterations: iter, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false, // la clave no se puede exportar ni leer, solo usar
      ['encrypt', 'decrypt']
    );
  }

  async function seal(key, bytes, aad) {
    const iv = rand(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, bytes);
    return { iv: toB64(iv), ct: toB64(ct) };
  }
  async function open(key, ivB64, ctB64, aad) {
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivB64), additionalData: enc.encode(aad) }, key, fromB64(ctB64));
      return new Uint8Array(pt);
    } catch {
      // GCM verifica la integridad: contraseña equivocada o archivo alterado.
      throw new VaultError('bad-password', 'Contraseña incorrecta.');
    }
  }

  const fileAad = (h) => `serie-sync|${h.v}|PBKDF2-SHA256|${h.iter}|${h.salt}|${h.z ? 'gzip' : 'raw'}`;

  async function encryptSnapshot(key, salt, iter, snap) {
    const { z, bytes } = await gzip(enc.encode(JSON.stringify(snap)));
    const head = { app: 'serie-sync', v: 1, kdf: 'PBKDF2-SHA256', iter, salt, z };
    const { iv, ct } = await seal(key, bytes, fileAad(head));
    return JSON.stringify({ ...head, iv, data: ct });
  }

  function parseFile(text) {
    let f;
    try {
      f = JSON.parse(text);
    } catch {
      throw new VaultError('bad-file', 'El archivo de la nube no es de Serie.');
    }
    if (!f || f.app !== 'serie-sync' || f.v !== 1 || !f.salt || !f.iv || !f.data || !(f.iter >= 100000)) {
      throw new VaultError('bad-file', 'El archivo de la nube no es de Serie.');
    }
    return f;
  }

  async function decryptFile(key, f) {
    let bytes = await open(key, f.iv, f.data, fileAad(f));
    if (f.z) bytes = await gunzip(bytes);
    return JSON.parse(dec.decode(bytes));
  }

  /* ---------- intentos fallidos ----------
     Cada contraseña equivocada obliga a esperar más (hasta 15 minutos). La
     protección de fondo es la derivación lenta de la clave y una contraseña larga. */

  function lockState() {
    try {
      return JSON.parse(localStorage.getItem('serie-lock')) || { fails: 0, until: 0 };
    } catch {
      return { fails: 0, until: 0 };
    }
  }
  function checkLock() {
    const l = lockState();
    const wait = Math.ceil((l.until - Date.now()) / 1000);
    if (wait > 0) {
      const t = wait >= 60 ? `${Math.ceil(wait / 60)} min` : `${wait} s`;
      throw new VaultError('locked', `Demasiados intentos. Espera ${t} y vuelve a intentarlo.`);
    }
  }
  function registerFail() {
    const l = lockState();
    l.fails += 1;
    const secs = l.fails < 3 ? 0 : Math.min(900, 5 * 2 ** (l.fails - 3));
    l.until = Date.now() + secs * 1000;
    try {
      localStorage.setItem('serie-lock', JSON.stringify(l));
    } catch {}
  }
  function clearFails() {
    try {
      localStorage.removeItem('serie-lock');
    } catch {}
  }

  async function tryPassword(fn) {
    checkLock();
    try {
      const r = await fn();
      clearFails();
      return r;
    } catch (err) {
      if (err.code === 'bad-password') registerFail();
      throw err;
    }
  }

  function passwordProblem(pw, pw2) {
    if (pw.length < MIN_PW) return `La contraseña debe tener al menos ${MIN_PW} caracteres. Una frase de 4 palabras es fácil de recordar y muy segura.`;
    if (/^(.)\1+$/.test(pw) || /^(0123456789|1234567890|abcdefghijkl|qwertyuiop)/i.test(pw)) return 'Esa contraseña es muy fácil de adivinar.';
    if (pw2 !== undefined && pw !== pw2) return 'Las dos contraseñas no coinciden.';
    return '';
  }

  /* ---------- GitHub ---------- */

  function cleanRepo(r) {
    const m = String(r || '')
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/\/+$/, '')
      .match(/^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/);
    if (!m) throw new VaultError('bad-repo', 'Escribe el repositorio como usuario/nombre, por ejemplo edilancraft/serie-datos.');
    return `${m[1]}/${m[2]}`;
  }
  function cleanToken(t) {
    const s = String(t || '').trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(s)) throw new VaultError('bad-token', 'Ese token no parece de GitHub. Debe empezar por github_pat_.');
    return s;
  }

  async function gh(token, path, opts = {}) {
    if (!navigator.onLine) throw new VaultError('offline', 'Sin internet.');
    let res;
    try {
      res = await fetch(API + path, {
        ...opts,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch {
      throw new VaultError('offline', 'No se pudo conectar con GitHub.');
    }
    if (res.status === 401) throw new VaultError('token', 'GitHub rechazó el token: venció o fue revocado. Crea uno nuevo y actualízalo en Ajustes.');
    if (res.status === 403 || res.status === 429) {
      const body = await res.text().catch(() => '');
      if (/rate limit/i.test(body)) throw new VaultError('rate', 'GitHub pidió esperar un poco. Se volverá a intentar más tarde.');
      throw new VaultError('perm', 'El token no tiene permiso para escribir en ese repositorio (Contents: Read and write).');
    }
    return res;
  }

  async function checkRepo(token, repo) {
    const res = await gh(token, `/repos/${repo}`);
    if (res.status === 404) throw new VaultError('repo', 'No encontré ese repositorio o el token no tiene acceso a él.');
    if (!res.ok) throw new VaultError('net', `GitHub respondió ${res.status}.`);
    const info = await res.json();
    if (!info.private) throw new VaultError('public', 'Ese repositorio es público. Por seguridad usa uno privado.');
  }

  async function getFile(token, repo, path) {
    const res = await gh(token, `/repos/${repo}/contents/${path}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new VaultError('net', `GitHub respondió ${res.status}.`);
    const j = await res.json();
    let b64 = j.encoding === 'base64' && j.content ? j.content : '';
    if (!b64) {
      // Archivos de más de 1 MB: se piden por su blob.
      const r2 = await gh(token, `/repos/${repo}/git/blobs/${j.sha}`);
      if (!r2.ok) throw new VaultError('net', `GitHub respondió ${r2.status}.`);
      b64 = (await r2.json()).content;
    }
    return { sha: j.sha, text: dec.decode(fromB64(b64)) };
  }

  async function putFile(token, repo, path, text, sha) {
    const body = { message: 'Serie: sincronización cifrada', content: toB64(enc.encode(text)) };
    if (sha) body.sha = sha;
    const res = await gh(token, `/repos/${repo}/contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
    if (res.status === 409 || res.status === 422) throw new VaultError('conflict', 'Otro dispositivo cambió los datos al mismo tiempo.');
    if (res.status === 404) throw new VaultError('repo', 'No encontré ese repositorio o el token no tiene acceso a él.');
    if (!res.ok) throw new VaultError('net', `GitHub respondió ${res.status}.`);
    return (await res.json()).content.sha;
  }

  /* ---------- datos locales ---------- */

  const keyOf = { routines: 'id', sessions: 'id', weights: 'date', exercises: 'id' };
  const STORES = Object.keys(keyOf);
  const clean = (o) => {
    if (!o || typeof o !== 'object') return o;
    const { _s, ...rest } = o;
    return rest;
  };

  async function localSnapshot() {
    const [routines, sessions, weights, exercises, settings, tomb] = await Promise.all([
      db.all('routines'),
      db.all('sessions'),
      db.all('weights'),
      db.all('exercises'),
      db.get('kv', 'settings'),
      db.get('kv', 'tomb'),
    ]);
    // Del catálogo solo viajan tus ejercicios, los de tus rutinas e historial y los que tienen foto.
    const used = new Set();
    for (const r of routines) for (const it of r.items || []) used.add(String(it.exId));
    for (const s of sessions) for (const e of s.entries || []) used.add(String(e.exId));
    const ex = exercises.filter((e) => e.source === 'custom' || e.userImage || e.nameEsPlan || e._m || used.has(String(e.id)));
    return {
      routines: routines.map(clean),
      sessions: sessions.map(clean),
      weights: weights.map(clean),
      exercises: ex.map(clean),
      settings: settings ? clean(settings) : null,
      tomb: tomb || {},
    };
  }

  // Combina registro por registro: gana el cambio más reciente y los borrados se respetan.
  function merge(a, b) {
    const out = { tomb: { ...a.tomb } };
    for (const [k, t] of Object.entries(b.tomb || {})) out.tomb[k] = Math.max(out.tomb[k] || 0, t);
    for (const st of STORES) {
      const kp = keyOf[st];
      const map = new Map();
      for (const r of a[st] || []) map.set(String(r[kp]), r);
      for (const r of b[st] || []) {
        const k = String(r[kp]);
        const cur = map.get(k);
        if (!cur || (r._m || 0) > (cur._m || 0)) map.set(k, r);
      }
      out[st] = [...map.entries()].filter(([k, r]) => !(out.tomb[`${st}:${k}`] >= (r._m || 0))).map(([, r]) => r);
    }
    const sa = a.settings;
    const sb = b.settings;
    out.settings = !sa ? sb : !sb ? sa : (sb._m || 0) > (sa._m || 0) ? sb : sa;
    return out;
  }

  // Versión ordenada para comparar si dos copias son iguales.
  function canon(s) {
    const o = { settings: s.settings || null, tomb: Object.keys(s.tomb || {}).sort().map((k) => [k, s.tomb[k]]) };
    for (const st of STORES) {
      const kp = keyOf[st];
      o[st] = (s[st] || []).map((r) => [String(r[kp]), r._m || 0, r]).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
    }
    return JSON.stringify(o);
  }

  async function applyToLocal(target, { replace = false } = {}) {
    const local = await localSnapshot();
    let touched = false;
    for (const st of STORES) {
      const kp = keyOf[st];
      const want = new Map((target[st] || []).map((r) => [String(r[kp]), r]));
      const have = new Map((local[st] || []).map((r) => [String(r[kp]), r]));
      const puts = [];
      for (const [k, r] of want) {
        const cur = have.get(k);
        if (!cur || JSON.stringify(cur) !== JSON.stringify(r)) puts.push(r);
      }
      const dels = [];
      if (st !== 'exercises' || !replace) {
        for (const [k, r] of have) if (!want.has(k) && (replace || target.tomb[`${st}:${k}`] >= (r._m || 0))) dels.push(r[kp]);
      }
      // En un dispositivo nuevo se borran sus rutinas y registros para quedar igual a la nube.
      if (replace && st !== 'exercises') {
        await db.apply(st, puts, [], { clearFirst: true });
        touched = touched || puts.length > 0 || have.size > 0;
        continue;
      }
      if (puts.length || dels.length) {
        await db.apply(st, puts, dels);
        touched = true;
      }
    }
    if (target.settings && JSON.stringify(target.settings) !== JSON.stringify(local.settings)) {
      await db.rawPut('kv', target.settings, 'settings');
      touched = true;
    }
    if (JSON.stringify(target.tomb || {}) !== JSON.stringify(local.tomb || {})) await db.rawPut('kv', target.tomb || {}, 'tomb');
    if (touched) await hooks.onApplied();
    return touched;
  }

  /* ---------- estado guardado en este dispositivo ---------- */

  const getV = () => db.get('kv', 'vault');
  const setV = (v) => db.put('kv', v, 'vault');

  async function tokenOf(v) {
    const bytes = await open(v.key, v.tokenIv, v.tokenCt, 'serie-token');
    return JSON.parse(dec.decode(bytes));
  }
  async function storeSecrets(v, key, salt, iter, secrets) {
    const t = await seal(key, enc.encode(JSON.stringify(secrets)), 'serie-token');
    Object.assign(v, { key, salt, iter, tokenIv: t.iv, tokenCt: t.ct, repo: secrets.repo, path: secrets.path });
    return v;
  }

  const hasRealData = (s) => (s.sessions || []).length > 0 || (s.weights || []).length > 0;

  /* ---------- sincronizar ---------- */

  async function syncOnce() {
    const v = await getV();
    if (!v || !v.key) return { skipped: true };
    if (v.state === 'needs-password') return { skipped: true, needsPassword: true };
    const { repo, path, token } = await tokenOf(v);
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = await getFile(token, repo, path);
      const local = await localSnapshot();
      let merged = local;
      let remoteSnap = null;
      if (remote && !v.overwrite) {
        const f = parseFile(remote.text);
        if (f.salt !== v.salt || f.iter !== v.iter) {
          // La contraseña cambió desde otro dispositivo.
          v.state = 'needs-password';
          await setV(v);
          return { needsPassword: true };
        }
        try {
          remoteSnap = await decryptFile(v.key, f);
        } catch (err) {
          if (err.code === 'bad-password') {
            v.state = 'needs-password';
            await setV(v);
            return { needsPassword: true };
          }
          throw err;
        }
        merged = merge(local, remoteSnap);
      }
      const changedLocal = canon(merged) !== canon(local);
      if (changedLocal) await applyToLocal(merged);
      let sha = remote && remote.sha;
      if (v.overwrite || !remoteSnap || canon(merged) !== canon(remoteSnap)) {
        const text = await encryptSnapshot(v.key, v.salt, v.iter, merged);
        try {
          sha = await putFile(token, repo, path, text, sha);
        } catch (err) {
          if (err.code === 'conflict' && attempt < 2) continue;
          throw err;
        }
      }
      v.sha = sha;
      v.overwrite = false;
      v.lastSync = Date.now();
      v.lastError = '';
      v.state = 'ok';
      await setV(v);
      return { ok: true, changedLocal };
    }
    throw new VaultError('conflict', 'No se pudo sincronizar. Inténtalo de nuevo.');
  }

  async function sync({ quiet = true } = {}) {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      let result;
      try {
        hooks.onStatus('syncing');
        result = await syncOnce();
        if (again) {
          again = false;
          result = await syncOnce();
        }
      } catch (err) {
        result = { error: err };
        const v = await getV();
        if (v && err.code !== 'offline') {
          v.lastError = err.message;
          await setV(v);
        }
        if (!quiet || err.code === 'token' || err.code === 'perm') hooks.onStatus('error', err.message);
      } finally {
        running = null;
      }
      hooks.onStatus('done', result);
      return result;
    })();
    return running;
  }

  /* ---------- activar, vincular y demás ---------- */

  // Primer dispositivo: con tu repositorio privado, tu token y tu contraseña.
  async function setup({ repo, token, password, password2 }) {
    repo = cleanRepo(repo);
    token = cleanToken(token);
    const problem = passwordProblem(password, password2);
    if (problem) throw new VaultError('weak', problem);
    await checkRepo(token, repo);
    const remote = await getFile(token, repo, FILE);
    const v = { device: Date.now(), state: 'ok' };
    if (remote) {
      // Ya hay datos en la nube: tu contraseña debe abrirlos.
      const f = parseFile(remote.text);
      const { key, snap } = await tryPassword(async () => {
        const key = await deriveKey(password, f.salt, f.iter);
        return { key, snap: await decryptFile(key, f) };
      });
      await storeSecrets(v, key, f.salt, f.iter, { repo, path: FILE, token });
      v.overwrite = await adoptRemote(snap);
      v.sha = remote.sha;
    } else {
      const salt = toB64(rand(16));
      const key = await deriveKey(password, salt, ITER);
      await storeSecrets(v, key, salt, ITER, { repo, path: FILE, token });
      v.sha = null;
    }
    await setV(v);
    return sync({ quiet: false });
  }

  // Si este dispositivo ya tiene entrenamientos, tú eliges qué datos se quedan.
  // Devuelve true si se conservan los de este dispositivo (y reemplazan la nube).
  async function adoptRemote(snap) {
    const local = await localSnapshot();
    if (hasRealData(local) && hasRealData(snap)) {
      const pick = await hooks.choose(local, snap);
      if (pick === 'cancel') throw new VaultError('cancel', 'Cancelado. No se activó la sincronización.');
      if (pick === 'local') {
        // Lo que solo está en la nube se marca como borrado, así desaparece también en tus otros dispositivos.
        const tomb = { ...(local.tomb || {}) };
        const now = Date.now();
        for (const st of STORES) {
          const kp = keyOf[st];
          const mine = new Set((local[st] || []).map((r) => String(r[kp])));
          for (const r of snap[st] || []) {
            if (st === 'exercises' && r.source !== 'custom') continue; // el catálogo no se borra
            if (!mine.has(String(r[kp]))) tomb[`${st}:${r[kp]}`] = now;
          }
        }
        await db.rawPut('kv', tomb, 'tomb');
        return true;
      }
    }
    await applyToLocal(snap, { replace: true });
    return false;
  }

  // Código para vincular otro dispositivo: va cifrado con tu contraseña.
  async function linkCode() {
    const v = await getV();
    if (!v || !v.key) throw new VaultError('off', 'Activa primero la sincronización.');
    const secrets = await tokenOf(v);
    const aad = `serie-link|${v.salt}|${v.iter}`;
    const { iv, ct } = await seal(v.key, enc.encode(JSON.stringify(secrets)), aad);
    return 'SERIE1.' + b64url(enc.encode(JSON.stringify({ s: v.salt, i: v.iter, iv, ct })));
  }

  async function link({ code, password }) {
    let c;
    try {
      const raw = String(code || '').trim().replace(/\s+/g, '');
      if (!raw.startsWith('SERIE1.')) throw 0;
      c = JSON.parse(dec.decode(fromB64url(raw.slice(7))));
      if (!c.s || !c.i || !c.iv || !c.ct) throw 0;
    } catch {
      throw new VaultError('bad-code', 'Ese código no es válido. Cópialo completo desde Ajustes del otro dispositivo.');
    }
    const { key, secrets } = await tryPassword(async () => {
      const key = await deriveKey(password, c.s, c.i);
      const secrets = JSON.parse(dec.decode(await open(key, c.iv, c.ct, `serie-link|${c.s}|${c.i}`)));
      return { key, secrets };
    });
    const remote = await getFile(secrets.token, secrets.repo, secrets.path);
    const v = { device: Date.now(), state: 'ok' };
    if (remote) {
      const f = parseFile(remote.text);
      // Si la contraseña cambió después de crear el código, se usa la sal actual.
      const k2 = f.salt === c.s && f.iter === c.i ? key : await tryPassword(() => deriveKey(password, f.salt, f.iter));
      const snap = await tryPassword(() => decryptFile(k2, f));
      await storeSecrets(v, k2, f.salt, f.iter, secrets);
      v.overwrite = await adoptRemote(snap);
      v.sha = remote.sha;
    } else {
      await storeSecrets(v, key, c.s, c.i, secrets);
    }
    await setV(v);
    return sync({ quiet: false });
  }

  // La contraseña cambió en otro dispositivo: se pide una vez aquí.
  async function unlock(password) {
    const v = await getV();
    if (!v) throw new VaultError('off', 'La sincronización no está activa.');
    const secrets = await tokenOf(v);
    const remote = await getFile(secrets.token, secrets.repo, secrets.path);
    if (!remote) {
      v.state = 'ok';
      await setV(v);
      return sync({ quiet: false });
    }
    const f = parseFile(remote.text);
    const key = await tryPassword(async () => {
      const k = await deriveKey(password, f.salt, f.iter);
      await decryptFile(k, f);
      return k;
    });
    await storeSecrets(v, key, f.salt, f.iter, secrets);
    v.state = 'ok';
    await setV(v);
    return sync({ quiet: false });
  }

  async function changePassword({ current, password, password2 }) {
    const problem = passwordProblem(password, password2);
    if (problem) throw new VaultError('weak', problem);
    const v = await getV();
    if (!v) throw new VaultError('off', 'La sincronización no está activa.');
    await tryPassword(async () => {
      const k = await deriveKey(current, v.salt, v.iter);
      await open(k, v.tokenIv, v.tokenCt, 'serie-token'); // comprueba la actual
    });
    await sync({ quiet: false }); // primero se trae lo último de la nube
    const secrets = await tokenOf(v);
    const salt = toB64(rand(16));
    const key = await deriveKey(password, salt, ITER);
    const fresh = await getV();
    await storeSecrets(fresh, key, salt, ITER, secrets);
    const remote = await getFile(secrets.token, secrets.repo, secrets.path);
    const text = await encryptSnapshot(key, salt, ITER, await localSnapshot());
    fresh.sha = await putFile(secrets.token, secrets.repo, secrets.path, text, remote && remote.sha);
    fresh.lastSync = Date.now();
    fresh.state = 'ok';
    await setV(fresh);
  }

  async function updateToken(token) {
    token = cleanToken(token);
    const v = await getV();
    if (!v) throw new VaultError('off', 'La sincronización no está activa.');
    const secrets = await tokenOf(v);
    await checkRepo(token, secrets.repo);
    await storeSecrets(v, v.key, v.salt, v.iter, { ...secrets, token });
    v.lastError = '';
    await setV(v);
    return sync({ quiet: false });
  }

  async function unlinkDevice() {
    await db.del('kv', 'vault');
  }

  async function status() {
    const v = await getV();
    if (!v || !v.key) return { on: false };
    return { on: true, repo: v.repo, lastSync: v.lastSync || 0, lastError: v.lastError || '', needsPassword: v.state === 'needs-password' };
  }

  // Tras cualquier cambio, sincroniza a los pocos segundos.
  function schedule(ms = 4000) {
    clearTimeout(timer);
    timer = setTimeout(() => sync(), ms);
  }

  function start(opts) {
    db = opts.db;
    hooks = { ...hooks, ...opts };
    const auto = () => {
      if (Date.now() - lastAuto < 60000) return;
      lastAuto = Date.now();
      sync();
    };
    setTimeout(auto, 1500);
    window.addEventListener('online', () => schedule(1500));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') auto();
      else if (timer) {
        clearTimeout(timer);
        timer = null;
        sync();
      }
    });
  }

  return { start, sync, schedule, setup, link, unlock, linkCode, changePassword, updateToken, unlinkDevice, status, passwordProblem, MIN_PW };
})();
