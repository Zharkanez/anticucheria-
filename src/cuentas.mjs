/**
 * Cuentas, credenciales, sesiones y plataforma · Anticuchería Cecis
 *
 * Reglas de credenciales:
 *  - Nadie escribe la contraseña de otra persona. Quien administra genera un CÓDIGO de un solo uso
 *    y se lo entrega al trabajador; el trabajador lo canjea y elige su propia contraseña.
 *  - El código se guarda como hash Argon2id (nunca en claro), vence en horas y admite 5 intentos.
 *  - "Restablecer acceso" anula la contraseña actual y cierra todas las sesiones de esa persona.
 *  - Varios intentos fallidos bloquean la cuenta unos minutos.
 *  - La sesión es un token aleatorio de 256 bits; en la base solo se guarda su SHA-256.
 *
 * Quién gestiona a quién:
 *  - SUPERADMIN → cuentas ADMIN y SUPERADMIN, configuración de la plataforma, sedes, sesiones.
 *  - ADMIN      → cuentas MOZO y COCINA (operación diaria).
 */
import { timingSafeEqual, randomBytes } from "node:crypto";
import { pool, isPostgres, memState, SEDES_BASE } from "./db.mjs";
import {
  esProduccion, hashSecreto, verificarSecreto, verificarFantasma, generarCodigo, normalizarCodigo,
  MAX_INTENTOS_CODIGO, motivoRechazo, normalizarSeguridad, SEGURIDAD_DEFECTO, nuevoToken, hashToken,
  TEMA_DEFECTO, normalizarTema,
} from "./seguridad.mjs";

export const ROL_ID = { ADMIN: 1, CAJA: 2, MOZO: 3, COCINA: 4, SUPERADMIN: 5 };
export const ROLES_MULTISEDE = ["SUPERADMIN", "ADMIN", "CAJA"];
const GESTIONA = { SUPERADMIN: ["SUPERADMIN", "ADMIN"], ADMIN: ["MOZO", "COCINA", "CAJA"] };
const PUEDE_CREAR = { SUPERADMIN: ["SUPERADMIN", "ADMIN"], ADMIN: ["MOZO", "COCINA"] };

/** Error con código HTTP sugerido; la API lo traduce a la respuesta. */
export class ErrorCuenta extends Error {
  constructor(mensaje, status = 400) { super(mensaje); this.status = status; }
}

export function puedeGestionar(rolActor, rolObjetivo) {
  return (GESTIONA[rolActor] || []).includes(rolObjetivo);
}

const ahora = () => Date.now();
const nombreCompleto = (u) => [u.nombres, u.apellidos && u.apellidos !== "Cecis" ? u.apellidos : ""].filter(Boolean).join(" ");

/* ═══════════════════════ Acceso a datos (PostgreSQL o memoria) ═══════════════════════ */

const memSesiones = new Map();   // tokenHash → sesión (modo local)
let memConfig = {};               // clave → valor (modo local)
let memSedes = null;              // sedes editables (modo local)
let seqSesion = 1;

function memUsuarios() {
  return memState.usuarios;
}

function desdeFilaPg(r) {
  return {
    id: Number(r.id), user: r.username, nombres: r.nombres, apellidos: r.apellidos || "",
    rol: r.rol, sede: Number(r.sede_id), activo: Boolean(r.activo), hash: r.password_hash || null,
    codigo: r.codigo_hash ? { hash: r.codigo_hash, tipo: r.codigo_tipo, expira: new Date(r.codigo_expira).getTime(), intentos: Number(r.codigo_intentos) } : null,
    fallidos: Number(r.intentos_fallidos || 0),
    bloqueadoHasta: r.bloqueado_hasta ? new Date(r.bloqueado_hasta).getTime() : null,
    cambiadoEn: r.password_cambiado_en ? new Date(r.password_cambiado_en).getTime() : null,
    ultimoAcceso: r.ultimo_acceso ? new Date(r.ultimo_acceso).getTime() : null,
    creadoEn: r.creado_en ? new Date(r.creado_en).getTime() : null,
  };
}

function desdeMem(u) {
  return {
    id: Number(u.id), user: u.user, nombres: u.nombres || u.nombre, apellidos: u.apellidos || "",
    rol: u.rol, sede: Number(u.sede), activo: u.activo !== false, hash: u.clave || null,
    codigo: u.codigo ? { ...u.codigo } : null, fallidos: u.fallidos || 0,
    bloqueadoHasta: u.bloqueadoHasta || null, cambiadoEn: u.cambiadoEn || null,
    ultimoAcceso: u.ultimoAcceso || null, creadoEn: u.creadoEn || null,
  };
}

const SELECT_USUARIO = `
  SELECT u.id, u.username, u.nombres, u.apellidos, u.sede_id, u.activo, u.password_hash,
         u.codigo_hash, u.codigo_tipo, u.codigo_expira, u.codigo_intentos, u.intentos_fallidos,
         u.bloqueado_hasta, u.password_cambiado_en, u.ultimo_acceso, u.creado_en, r.codigo AS rol
  FROM usuario u JOIN rol r ON r.id = u.rol_id`;

export async function buscarUsuario({ id, user }) {
  if (isPostgres) {
    const res = id !== undefined
      ? await pool.query(`${SELECT_USUARIO} WHERE u.id = $1`, [Number(id)])
      : await pool.query(`${SELECT_USUARIO} WHERE lower(u.username) = lower($1)`, [String(user || "").trim()]);
    return res.rows[0] ? desdeFilaPg(res.rows[0]) : null;
  }
  const lista = memUsuarios();
  const u = id !== undefined
    ? lista.find(x => Number(x.id) === Number(id))
    : lista.find(x => x.user.toLowerCase() === String(user || "").trim().toLowerCase());
  return u ? desdeMem(u) : null;
}

async function todosLosUsuarios() {
  if (isPostgres) {
    const res = await pool.query(`${SELECT_USUARIO} ORDER BY u.id`);
    return res.rows.map(desdeFilaPg);
  }
  return memUsuarios().map(desdeMem);
}

/** Aplica cambios a un usuario. Las claves son las del objeto normalizado. */
async function actualizarUsuario(id, c) {
  if (isPostgres) {
    const sets = [], vals = [];
    const poner = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if ("hash" in c) poner("password_hash", c.hash);
    if ("codigo" in c) {
      poner("codigo_hash", c.codigo ? c.codigo.hash : null);
      poner("codigo_tipo", c.codigo ? c.codigo.tipo : null);
      poner("codigo_expira", c.codigo ? new Date(c.codigo.expira) : null);
      poner("codigo_intentos", c.codigo ? c.codigo.intentos : 0);
    }
    if ("codigoIntentos" in c) poner("codigo_intentos", c.codigoIntentos);
    if ("fallidos" in c) poner("intentos_fallidos", c.fallidos);
    if ("bloqueadoHasta" in c) poner("bloqueado_hasta", c.bloqueadoHasta ? new Date(c.bloqueadoHasta) : null);
    if ("cambiadoEn" in c) poner("password_cambiado_en", c.cambiadoEn ? new Date(c.cambiadoEn) : null);
    if ("ultimoAcceso" in c) poner("ultimo_acceso", c.ultimoAcceso ? new Date(c.ultimoAcceso) : null);
    if ("activo" in c) poner("activo", c.activo);
    if ("rol" in c) poner("rol_id", ROL_ID[c.rol]);
    if ("sede" in c) poner("sede_id", c.sede);
    if ("nombres" in c) poner("nombres", c.nombres);
    if ("apellidos" in c) poner("apellidos", c.apellidos);
    if (!sets.length) return;
    sets.push("actualizado_en = now()");
    vals.push(Number(id));
    await pool.query(`UPDATE usuario SET ${sets.join(", ")} WHERE id = $${vals.length}`, vals);
    return;
  }
  const u = memUsuarios().find(x => Number(x.id) === Number(id));
  if (!u) return;
  if ("hash" in c) u.clave = c.hash;
  if ("codigo" in c) u.codigo = c.codigo ? { ...c.codigo } : null;
  if ("codigoIntentos" in c && u.codigo) u.codigo.intentos = c.codigoIntentos;
  for (const k of ["fallidos", "bloqueadoHasta", "cambiadoEn", "ultimoAcceso", "activo", "rol", "sede", "nombres", "apellidos"]) {
    if (k in c) u[k] = c[k];
  }
  if ("nombres" in c || "apellidos" in c) u.nombre = nombreCompleto(u);
  if ("rol" in c) u.multi = ROLES_MULTISEDE.includes(c.rol);
}

async function insertarUsuario({ user, nombres, apellidos, rol, sede, hash = null, codigo = null, creadoPor = null }) {
  if (isPostgres) {
    await pool.query("SELECT setval(pg_get_serial_sequence('usuario', 'id'), COALESCE((SELECT MAX(id) FROM usuario), 1))");
    const res = await pool.query(
      `INSERT INTO usuario (sede_id, rol_id, nombres, apellidos, username, password_hash,
                            codigo_hash, codigo_tipo, codigo_expira, codigo_intentos, creado_por,
                            password_cambiado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11) RETURNING id`,
      [sede, ROL_ID[rol], nombres, apellidos, user, hash,
       codigo ? codigo.hash : null, codigo ? codigo.tipo : null, codigo ? new Date(codigo.expira) : null,
       creadoPor, hash ? new Date() : null]
    );
    return Number(res.rows[0].id);
  }
  const lista = memUsuarios();
  const id = lista.reduce((m, x) => Math.max(m, Number(x.id)), 0) + 1;
  const u = {
    id, user, nombres, apellidos, rol, sede, activo: true, multi: ROLES_MULTISEDE.includes(rol),
    clave: hash, codigo: codigo ? { ...codigo } : null, fallidos: 0, bloqueadoHasta: null,
    cambiadoEn: hash ? ahora() : null, ultimoAcceso: null, creadoEn: ahora(),
  };
  u.nombre = nombreCompleto(u);
  lista.push(u);
  return id;
}

/* ═══════════════════════ Auditoría ═══════════════════════ */

export async function auditar({ actor, accion, detalle = "", categoria = "SEGURIDAD", ip = null }) {
  const nombre = actor ? (actor.nombre || actor.user || "Sistema") : "Sistema";
  const uid = actor && actor.id ? Number(actor.id) : null;
  if (isPostgres) {
    await pool.query(
      "INSERT INTO auditoria (usuario, usuario_id, accion, detalle, categoria, ip, cuando) VALUES ($1, $2, $3, $4, $5, $6, now())",
      [nombre, uid, accion, detalle, categoria, ip]
    );
    return;
  }
  memState.auditoria.push({ id: memState.auditoria.length + 1, usuario: nombre, usuarioId: uid, accion, detalle, categoria, ip, cuando: ahora() });
}

/* ═══════════════════════ Configuración de la plataforma ═══════════════════════ */

let cacheConfig = new Map();

async function leerConfig(clave) {
  if (cacheConfig.has(clave)) return cacheConfig.get(clave);
  let valor = null;
  if (isPostgres) {
    const res = await pool.query("SELECT valor FROM configuracion_plataforma WHERE clave = $1", [clave]);
    valor = res.rows[0] ? res.rows[0].valor : null;
  } else {
    valor = memConfig[clave] ?? null;
  }
  cacheConfig.set(clave, valor);
  return valor;
}

async function escribirConfig(clave, valor, actor) {
  if (isPostgres) {
    await pool.query(
      `INSERT INTO configuracion_plataforma (clave, valor, actualizado_por, actualizado_en) VALUES ($1, $2, $3, now())
       ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
      [clave, JSON.stringify(valor), actor ? Number(actor.id) : null]
    );
  } else {
    memConfig[clave] = valor;
  }
  cacheConfig.set(clave, valor);
}

/** Vuelve la configuración y las sesiones locales a su estado inicial (pruebas / reinicio en desarrollo). */
export function reiniciarCuentasLocales() {
  cacheConfig = new Map();
  memConfig = {};
  memSedes = null;
  memSesiones.clear();
}

export async function obtenerSeguridad() {
  const v = await leerConfig("seguridad");
  try { return normalizarSeguridad(v || {}); } catch { return { ...SEGURIDAD_DEFECTO }; }
}

export async function guardarSeguridad(actor, datos) {
  const antes = await obtenerSeguridad();
  const nueva = normalizarSeguridad({ ...antes, ...datos });
  await escribirConfig("seguridad", nueva, actor);
  const cambios = Object.keys(nueva).filter(k => nueva[k] !== antes[k]).map(k => `${k}: ${antes[k]} → ${nueva[k]}`);
  await auditar({ actor, accion: "Política de seguridad actualizada", detalle: cambios.join(" · ") || "Sin cambios", categoria: "PLATAFORMA" });
  return nueva;
}

export async function obtenerTema() {
  const v = await leerConfig("tema");
  try { return normalizarTema(v || {}); } catch { return { ...TEMA_DEFECTO }; }
}

export async function guardarTema(actor, datos) {
  const tema = normalizarTema(datos);
  await escribirConfig("tema", tema, actor);
  await auditar({ actor, accion: "Apariencia de la plataforma actualizada", detalle: `Principal ${tema.primario} · acento ${tema.acento} · fondo ${tema.fondo}`, categoria: "PLATAFORMA" });
  return tema;
}

/* ═══════════════════════ Sedes ═══════════════════════ */

function hhmm(v, campo) {
  const s = String(v || "").trim();
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s)) throw new ErrorCuenta(`Dato inválido: ${campo} debe tener el formato HH:MM`);
  return s;
}

function texto(v, campo, { max = 120, obligatorio = false } = {}) {
  const s = String(v ?? "").trim();
  if (obligatorio && !s) throw new ErrorCuenta(`Dato inválido: ${campo} es obligatorio`);
  if (s.length > max) throw new ErrorCuenta(`Dato inválido: ${campo} admite hasta ${max} caracteres`);
  return s;
}

export async function listarSedes() {
  if (isPostgres) {
    const res = await pool.query(
      "SELECT id, nombre, direccion, telefono, to_char(hora_apertura, 'HH24:MI') AS apertura, to_char(hora_cierre, 'HH24:MI') AS cierre, activa FROM sede ORDER BY id"
    );
    return res.rows.map(s => ({ id: Number(s.id), nombre: s.nombre, dir: s.direccion, telefono: s.telefono || "", apertura: s.apertura, cierre: s.cierre, activa: s.activa }));
  }
  if (!memSedes) memSedes = SEDES_BASE.map(s => ({ id: s.id, nombre: s.nombre, dir: s.dir, telefono: "", apertura: "16:00", cierre: "23:00", activa: true }));
  return memSedes.map(s => ({ ...s }));
}

export async function editarSede(actor, id, datos) {
  const sedes = await listarSedes();
  const s = sedes.find(x => x.id === Number(id));
  if (!s) throw new ErrorCuenta("Sede no encontrada", 404);
  const nueva = {
    nombre: texto(datos.nombre ?? s.nombre, "el nombre", { max: 60, obligatorio: true }),
    dir: texto(datos.dir ?? s.dir, "la dirección", { max: 160, obligatorio: true }),
    telefono: texto(datos.telefono ?? s.telefono, "el teléfono", { max: 20 }),
    apertura: hhmm(datos.apertura ?? s.apertura, "la hora de apertura"),
    cierre: hhmm(datos.cierre ?? s.cierre, "la hora de cierre"),
  };
  if (nueva.telefono && !/^[+0-9 ()-]{6,20}$/.test(nueva.telefono)) throw new ErrorCuenta("Dato inválido: el teléfono solo admite números, espacios, +, ( ) y -");
  if (isPostgres) {
    await pool.query(
      "UPDATE sede SET nombre = $1, direccion = $2, telefono = $3, hora_apertura = $4, hora_cierre = $5 WHERE id = $6",
      [nueva.nombre, nueva.dir, nueva.telefono || null, nueva.apertura, nueva.cierre, s.id]
    );
  } else {
    Object.assign(memSedes.find(x => x.id === s.id), nueva);
  }
  await auditar({ actor, accion: "Sede actualizada", detalle: `${s.nombre} → ${nueva.nombre} · ${nueva.dir} · ${nueva.apertura}–${nueva.cierre}`, categoria: "PLATAFORMA" });
  return { ...s, ...nueva };
}

/* ═══════════════════════ Sesiones ═══════════════════════ */

function publico(u) {
  return { id: u.id, user: u.user, nombre: nombreCompleto(u) || u.user, rol: u.rol, sede: u.sede, multi: ROLES_MULTISEDE.includes(u.rol) };
}

export async function crearSesion(usuario, { ip = null, ua = null } = {}) {
  const { sesionHoras } = await obtenerSeguridad();
  const token = nuevoToken();
  const th = hashToken(token);
  const expira = ahora() + sesionHoras * 3600 * 1000;
  const agente = ua ? String(ua).slice(0, 200) : null;
  if (isPostgres) {
    await pool.query(
      "INSERT INTO sesion_usuario (usuario_id, token_hash, expira_en, ip, user_agent) VALUES ($1, $2, $3, $4, $5)",
      [usuario.id, th, new Date(expira), ip, agente]
    );
  } else {
    memSesiones.set(th, { id: seqSesion++, usuarioId: usuario.id, creadaEn: ahora(), expira, ultimoUso: ahora(), ip, ua: agente, revocada: null });
  }
  return { token, expira };
}

/** Devuelve la sesión viva con los datos ACTUALES del usuario (rol, sede, estado), o null. */
export async function leerSesion(token) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const th = hashToken(token);
  if (isPostgres) {
    const res = await pool.query(
      `SELECT s.id AS sid, s.ultimo_uso, u.id, u.username, u.nombres, u.apellidos, u.sede_id, u.activo, r.codigo AS rol
       FROM sesion_usuario s JOIN usuario u ON u.id = s.usuario_id JOIN rol r ON r.id = u.rol_id
       WHERE s.token_hash = $1 AND s.revocada_en IS NULL AND s.expira_en > now()`,
      [th]
    );
    const f = res.rows[0];
    // El bloqueo por intentos impide ADIVINAR, pero no expulsa a quien ya tiene sesión: si no,
    // cualquiera podría sacar a un mozo de su tablet en plena noche con 5 intentos falsos.
    if (!f || !f.activo) return null;
    if (ahora() - new Date(f.ultimo_uso).getTime() > 60_000) {
      pool.query("UPDATE sesion_usuario SET ultimo_uso = now() WHERE id = $1", [f.sid]).catch(() => {});
    }
    return { sid: Number(f.sid), ...publico({ id: Number(f.id), user: f.username, nombres: f.nombres, apellidos: f.apellidos, rol: f.rol, sede: Number(f.sede_id) }) };
  }
  const s = memSesiones.get(th);
  if (!s || s.revocada || s.expira <= ahora()) return null;
  const u = memUsuarios().find(x => Number(x.id) === Number(s.usuarioId));
  if (!u || u.activo === false) return null;
  s.ultimoUso = ahora();
  return { sid: s.id, ...publico(desdeMem(u)) };
}

export async function revocarSesion(token, motivo = "Cierre de sesión") {
  if (!token) return;
  const th = hashToken(token);
  if (isPostgres) {
    await pool.query("UPDATE sesion_usuario SET revocada_en = now(), motivo_revocacion = $2 WHERE token_hash = $1 AND revocada_en IS NULL", [th, motivo]);
  } else {
    const s = memSesiones.get(th);
    if (s && !s.revocada) { s.revocada = ahora(); s.motivo = motivo; }
  }
}

export async function revocarSesionPorId(actor, sid) {
  let usuarioId = null;
  if (isPostgres) {
    const res = await pool.query(
      "UPDATE sesion_usuario SET revocada_en = now(), motivo_revocacion = 'Cerrada por el superadministrador' WHERE id = $1 AND revocada_en IS NULL RETURNING usuario_id",
      [Number(sid)]
    );
    usuarioId = res.rows[0] ? Number(res.rows[0].usuario_id) : null;
  } else {
    for (const s of memSesiones.values()) {
      if (s.id === Number(sid) && !s.revocada) { s.revocada = ahora(); s.motivo = "Cerrada por el superadministrador"; usuarioId = s.usuarioId; }
    }
  }
  if (!usuarioId) throw new ErrorCuenta("La sesión ya no está activa", 404);
  const u = await buscarUsuario({ id: usuarioId });
  await auditar({ actor, accion: "Sesión cerrada a distancia", detalle: `Sesión de ${u ? u.user : usuarioId}` });
  return { ok: true };
}

export async function revocarSesionesDe(usuarioId, motivo, exceptoSid = null) {
  if (isPostgres) {
    await pool.query(
      "UPDATE sesion_usuario SET revocada_en = now(), motivo_revocacion = $2 WHERE usuario_id = $1 AND revocada_en IS NULL AND ($3::bigint IS NULL OR id <> $3)",
      [Number(usuarioId), motivo, exceptoSid]
    );
    return;
  }
  for (const s of memSesiones.values()) {
    if (Number(s.usuarioId) === Number(usuarioId) && !s.revocada && s.id !== exceptoSid) { s.revocada = ahora(); s.motivo = motivo; }
  }
}

export async function listarSesiones() {
  if (isPostgres) {
    const res = await pool.query(
      `SELECT s.id, s.ip, s.user_agent, s.creada_en, s.ultimo_uso, s.expira_en, u.username, u.nombres, u.apellidos, r.codigo AS rol
       FROM sesion_usuario s JOIN usuario u ON u.id = s.usuario_id JOIN rol r ON r.id = u.rol_id
       WHERE s.revocada_en IS NULL AND s.expira_en > now() ORDER BY s.ultimo_uso DESC LIMIT 200`
    );
    return res.rows.map(s => ({
      id: Number(s.id), user: s.username, nombre: nombreCompleto(s), rol: s.rol, ip: s.ip, ua: s.user_agent,
      creadaEn: new Date(s.creada_en).getTime(), ultimoUso: new Date(s.ultimo_uso).getTime(), expira: new Date(s.expira_en).getTime(),
    }));
  }
  const lista = [];
  for (const s of memSesiones.values()) {
    if (s.revocada || s.expira <= ahora()) continue;
    const u = memUsuarios().find(x => Number(x.id) === Number(s.usuarioId));
    if (!u) continue;
    lista.push({ id: s.id, user: u.user, nombre: nombreCompleto(u), rol: u.rol, ip: s.ip, ua: s.ua, creadaEn: s.creadaEn, ultimoUso: s.ultimoUso, expira: s.expira });
  }
  return lista.sort((a, b) => b.ultimoUso - a.ultimoUso);
}

/* ═══════════════════════ Inicio de sesión ═══════════════════════ */

/**
 * Verifica usuario y contraseña. Devuelve { ok: true, usuario } o { ok: false }.
 * Nunca dice si el usuario existe: el mensaje de error es siempre el mismo y,
 * si el usuario no existe, igual se gasta el tiempo de un Argon2 para no delatarlo.
 */
export async function autenticar(user, password, { ip = null } = {}) {
  if (!user || typeof password !== "string" || !password || password.length > 128) {
    await verificarFantasma(password);
    return { ok: false };
  }
  const u = await buscarUsuario({ user });
  if (!u || !u.activo || !u.hash) {
    await verificarFantasma(password);
    return { ok: false };
  }
  if (u.bloqueadoHasta && u.bloqueadoHasta > ahora()) {
    await verificarFantasma(password);
    return { ok: false, bloqueado: true };
  }
  const valido = await verificarSecreto(u.hash, password);
  if (!valido) {
    const seg = await obtenerSeguridad();
    const fallidos = u.fallidos + 1;
    if (fallidos >= seg.intentosMax) {
      await actualizarUsuario(u.id, { fallidos: 0, bloqueadoHasta: ahora() + seg.bloqueoMin * 60_000 });
      await auditar({ actor: null, accion: "Cuenta bloqueada por intentos fallidos", detalle: `${u.user} · ${seg.intentosMax} intentos · ${seg.bloqueoMin} min`, ip });
    } else {
      await actualizarUsuario(u.id, { fallidos });
    }
    return { ok: false };
  }
  await actualizarUsuario(u.id, { fallidos: 0, bloqueadoHasta: null, ultimoAcceso: ahora() });
  const pub = publico(u);
  await auditar({ actor: pub, accion: "Inicio de sesión", detalle: u.user, ip });
  return { ok: true, usuario: pub };
}

/* ═══════════════════════ Códigos de un solo uso ═══════════════════════ */

async function nuevoCodigo(tipo) {
  const { codigoHoras } = await obtenerSeguridad();
  const codigo = generarCodigo();
  return {
    claro: codigo,
    guardado: { hash: await hashSecreto(normalizarCodigo(codigo)), tipo, expira: ahora() + codigoHoras * 3600 * 1000, intentos: 0 },
  };
}

function exigirGestion(actor, objetivo) {
  if (!objetivo) throw new ErrorCuenta("Usuario no encontrado", 404);
  if (!puedeGestionar(actor.rol, objetivo.rol)) throw new ErrorCuenta("No tienes permiso para gestionar esta cuenta", 403);
}

/**
 * "Restablecer acceso": anula la contraseña actual, cierra sus sesiones, quita el bloqueo
 * y entrega un código nuevo. Sirve para olvidos y para cuentas comprometidas.
 * El código se devuelve UNA sola vez; después solo existe su hash.
 */
export async function restablecerAcceso(actor, id, { ip = null } = {}) {
  const u = await buscarUsuario({ id });
  exigirGestion(actor, u);
  if (u.id === actor.id) throw new ErrorCuenta("Para cambiar tu propia contraseña usa «Mi contraseña»");
  if (!u.activo) throw new ErrorCuenta("Reactiva la cuenta antes de restablecer su acceso");
  const tipo = u.hash || u.cambiadoEn ? "RESTABLECER" : "ACTIVACION";
  const { claro, guardado } = await nuevoCodigo(tipo);
  await actualizarUsuario(u.id, { hash: null, codigo: guardado, fallidos: 0, bloqueadoHasta: null });
  await revocarSesionesDe(u.id, "Acceso restablecido");
  await auditar({ actor, accion: tipo === "RESTABLECER" ? "Acceso restablecido" : "Código de activación regenerado", detalle: `${u.user} · contraseña anterior anulada · sesiones cerradas`, ip });
  return { ok: true, user: u.user, codigo: claro, expira: guardado.expira, tipo };
}

const ERROR_CANJE = "El usuario o el código no son válidos, o el código ya venció. Pide uno nuevo a quien administra.";

/** El trabajador canjea su código y elige su contraseña. Devuelve el usuario listo para iniciar sesión. */
export async function canjearCodigo({ user, codigo, password, ip = null }) {
  const cod = normalizarCodigo(codigo);
  const u = user ? await buscarUsuario({ user }) : null;
  if (!u || !u.activo || !u.codigo || cod.length !== 12) {
    await verificarFantasma(cod);
    throw new ErrorCuenta(ERROR_CANJE, 400);
  }
  if (u.codigo.expira <= ahora() || u.codigo.intentos >= MAX_INTENTOS_CODIGO) {
    await verificarFantasma(cod);
    throw new ErrorCuenta(ERROR_CANJE, 400);
  }
  // La política se revisa antes de gastar un intento: equivocarse en la contraseña nueva no quema el código
  const seg = await obtenerSeguridad();
  const motivo = motivoRechazo(password, { user: u.user, nombre: nombreCompleto(u), minLongitud: seg.minLongitud });
  if (motivo) throw new ErrorCuenta(motivo, 422);
  if (normalizarCodigo(password) === cod) throw new ErrorCuenta("La contraseña no puede ser el mismo código", 422);

  const valido = await verificarSecreto(u.codigo.hash, cod);
  if (!valido) {
    const intentos = u.codigo.intentos + 1;
    await actualizarUsuario(u.id, { codigoIntentos: intentos });
    if (intentos >= MAX_INTENTOS_CODIGO) {
      await auditar({ actor: null, accion: "Código anulado por intentos fallidos", detalle: u.user, ip });
    }
    throw new ErrorCuenta(ERROR_CANJE, 400);
  }
  const hash = await hashSecreto(password);
  await actualizarUsuario(u.id, { hash, codigo: null, fallidos: 0, bloqueadoHasta: null, cambiadoEn: ahora(), ultimoAcceso: ahora() });
  await revocarSesionesDe(u.id, "Contraseña nueva");
  const pub = publico(u);
  await auditar({ actor: pub, accion: u.codigo.tipo === "ACTIVACION" ? "Cuenta activada" : "Contraseña restablecida", detalle: `${u.user} eligió su contraseña con el código`, ip });
  return pub;
}

/** Cambio de contraseña sabiendo la actual. Cierra las demás sesiones de la persona. */
export async function cambiarMiPassword(actor, { actual, nueva, ip = null }) {
  const u = await buscarUsuario({ id: actor.id });
  if (!u || !u.hash) throw new ErrorCuenta("Cuenta no disponible", 404);
  const valido = await verificarSecreto(u.hash, String(actual || ""));
  if (!valido) {
    const seg = await obtenerSeguridad();
    const fallidos = u.fallidos + 1;
    if (fallidos >= seg.intentosMax) {
      await actualizarUsuario(u.id, { fallidos: 0, bloqueadoHasta: ahora() + seg.bloqueoMin * 60_000 });
      await revocarSesionesDe(u.id, "Bloqueo por intentos fallidos");
      await auditar({ actor, accion: "Cuenta bloqueada por intentos fallidos", detalle: `${u.user} · al cambiar contraseña`, ip });
    } else {
      await actualizarUsuario(u.id, { fallidos });
    }
    throw new ErrorCuenta("La contraseña actual no es correcta", 400);
  }
  const seg = await obtenerSeguridad();
  const motivo = motivoRechazo(nueva, { user: u.user, nombre: nombreCompleto(u), minLongitud: seg.minLongitud });
  if (motivo) throw new ErrorCuenta(motivo, 422);
  if (await verificarSecreto(u.hash, nueva)) throw new ErrorCuenta("La contraseña nueva debe ser distinta de la actual", 422);
  await actualizarUsuario(u.id, { hash: await hashSecreto(nueva), fallidos: 0, cambiadoEn: ahora() });
  await revocarSesionesDe(u.id, "Cambio de contraseña", actor.sid || null);
  await auditar({ actor, accion: "Contraseña cambiada por su titular", detalle: `${u.user} · otras sesiones cerradas`, ip });
  return { ok: true };
}

/* ═══════════════════════ Gestión de cuentas ═══════════════════════ */

export function estadoCuenta(u) {
  if (!u.activo) return "INACTIVA";
  if (u.bloqueadoHasta && u.bloqueadoHasta > ahora()) return "BLOQUEADA";
  if (!u.hash && u.codigo) return u.codigo.expira <= ahora() || u.codigo.intentos >= MAX_INTENTOS_CODIGO ? "CODIGO_VENCIDO" : "PENDIENTE";
  return "ACTIVA";
}

function vistaGestion(u) {
  return {
    id: u.id, user: u.user, nombres: u.nombres, apellidos: u.apellidos, nombre: nombreCompleto(u) || u.user,
    rol: u.rol, sede: u.sede, activo: u.activo, multi: ROLES_MULTISEDE.includes(u.rol),
    estadoCuenta: estadoCuenta(u),
    codigoExpira: u.codigo ? u.codigo.expira : null,
    bloqueadoHasta: u.bloqueadoHasta && u.bloqueadoHasta > ahora() ? u.bloqueadoHasta : null,
    ultimoAcceso: u.ultimoAcceso, cambiadoEn: u.cambiadoEn, creadoEn: u.creadoEn,
  };
}

/** Cuentas que el actor puede ver en su pantalla de personal. */
export async function listarCuentas(actor) {
  const todos = await todosLosUsuarios();
  return todos.filter(u => puedeGestionar(actor.rol, u.rol)).map(vistaGestion);
}

/** Lista con estado de cuenta para fusionar en el estado general (sin datos sensibles). */
export async function estadosDeCuenta() {
  const todos = await todosLosUsuarios();
  return Object.fromEntries(todos.map(u => [u.id, vistaGestion(u)]));
}

async function validarSede(sede) {
  const s = Number(sede);
  const sedes = await listarSedes();
  if (!sedes.some(x => x.id === s)) throw new ErrorCuenta("Dato inválido: sede desconocida");
  return s;
}

function validarNombre(v, campo, obligatorio) {
  const s = texto(v, campo, { max: 60, obligatorio });
  if (s && !/^[\p{L}\p{M} .'-]+$/u.test(s)) throw new ErrorCuenta(`Dato inválido: ${campo} solo admite letras, espacios, apóstrofo y guion`);
  return s;
}

async function activosConRol(rol) {
  const todos = await todosLosUsuarios();
  return todos.filter(u => u.activo && u.rol === rol);
}

/**
 * Crea una cuenta SIN contraseña. Devuelve el código de activación una sola vez:
 * quien administra se lo entrega a la persona y ella elige su propia contraseña.
 */
export async function crearCuenta(actor, datos, { ip = null } = {}) {
  const rol = String(datos.rol || "").toUpperCase();
  if (!(PUEDE_CREAR[actor.rol] || []).includes(rol)) throw new ErrorCuenta("No puedes crear cuentas con ese rol", 403);
  const user = String(datos.user || "").trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/.test(user)) throw new ErrorCuenta("El usuario debe tener de 3 a 32 caracteres: letras minúsculas, números, punto, guion o guion bajo");
  const nombres = validarNombre(datos.nombres, "el nombre", true);
  const apellidos = validarNombre(datos.apellidos, "los apellidos", false);
  const sede = await validarSede(datos.sede || 1);
  if (await buscarUsuario({ user })) throw new ErrorCuenta("Ese nombre de usuario ya existe", 409);

  const { claro, guardado } = await nuevoCodigo("ACTIVACION");
  const id = await insertarUsuario({ user, nombres, apellidos, rol, sede, codigo: guardado, creadoPor: actor.id });
  await auditar({ actor, accion: "Cuenta creada", detalle: `${user} (${[nombres, apellidos].filter(Boolean).join(" ")}) · ${rol} · pendiente de activación`, ip });
  const u = await buscarUsuario({ id });
  return { usuario: vistaGestion(u), codigo: claro, expira: guardado.expira };
}

/** Edita datos, rol, sede o estado. Las contraseñas NO pasan por aquí. */
export async function editarCuenta(actor, id, datos, { ip = null } = {}) {
  const u = await buscarUsuario({ id });
  exigirGestion(actor, u);
  const propio = u.id === Number(actor.id);
  const cambios = {};
  const notas = [];

  if (datos.nombres !== undefined) { cambios.nombres = validarNombre(datos.nombres, "el nombre", true); }
  if (datos.apellidos !== undefined) { cambios.apellidos = validarNombre(datos.apellidos, "los apellidos", false); }
  if (datos.sede !== undefined && Number(datos.sede) !== u.sede) { cambios.sede = await validarSede(datos.sede); notas.push("sede"); }
  if (datos.rol !== undefined && String(datos.rol).toUpperCase() !== u.rol) {
    const rol = String(datos.rol).toUpperCase();
    if (propio) throw new ErrorCuenta("No puedes cambiar tu propio rol");
    if (!puedeGestionar(actor.rol, rol)) throw new ErrorCuenta("No puedes asignar ese rol", 403);
    if (u.rol === "SUPERADMIN" && (await activosConRol("SUPERADMIN")).length <= 1) throw new ErrorCuenta("Debe quedar al menos un superadministrador activo");
    cambios.rol = rol; notas.push(`rol ${u.rol} → ${rol}`);
  }
  if (datos.activo !== undefined && Boolean(datos.activo) !== u.activo) {
    if (propio) throw new ErrorCuenta("No puedes desactivar tu propia cuenta");
    if (!datos.activo && u.rol === "SUPERADMIN" && (await activosConRol("SUPERADMIN")).length <= 1) throw new ErrorCuenta("Debe quedar al menos un superadministrador activo");
    if (datos.activo && !u.hash && !u.codigo) {
      // Reactivar una cuenta sin ninguna forma de entrar: nace con código nuevo
      throw new ErrorCuenta("Esta cuenta no tiene contraseña. Usa «Restablecer acceso» después de reactivarla");
    }
    cambios.activo = Boolean(datos.activo); notas.push(datos.activo ? "reactivada" : "desactivada");
  }
  await actualizarUsuario(u.id, cambios);
  if (cambios.activo === false || cambios.rol || cambios.sede) await revocarSesionesDe(u.id, "Cuenta modificada");
  const accion = cambios.activo === false ? "Cuenta desactivada" : cambios.activo === true ? "Cuenta reactivada" : "Cuenta modificada";
  await auditar({ actor, accion, detalle: `${u.user}${notas.length ? " · " + notas.join(" · ") : ""}`, ip });
  return vistaGestion(await buscarUsuario({ id: u.id }));
}

/** Cuántas cuentas hay por rol y estado (el superadmin ve el panorama sin entrar a la operación). */
export async function resumenCuentas() {
  const r = {};
  for (const u of await todosLosUsuarios()) {
    const e = estadoCuenta(u);
    r[u.rol] = r[u.rol] || { total: 0, ACTIVA: 0, PENDIENTE: 0, CODIGO_VENCIDO: 0, BLOQUEADA: 0, INACTIVA: 0 };
    r[u.rol].total++;
    r[u.rol][e]++;
  }
  return r;
}

/** Últimos eventos de seguridad y de plataforma (inicios de sesión, bloqueos, códigos, configuración). */
export async function auditoriaPlataforma(limite = 150) {
  const n = Math.min(Math.max(Number(limite) || 150, 1), 500);
  if (isPostgres) {
    const res = await pool.query(
      `SELECT id, usuario, accion, detalle, categoria, ip, EXTRACT(EPOCH FROM cuando)*1000 AS cuando
       FROM auditoria WHERE categoria IN ('SEGURIDAD','PLATAFORMA') ORDER BY cuando DESC, id DESC LIMIT ${n}`
    );
    return res.rows.map(a => ({ id: Number(a.id), usuario: a.usuario, accion: a.accion, detalle: a.detalle, categoria: a.categoria, ip: a.ip, cuando: Number(a.cuando) }));
  }
  return memState.auditoria
    .filter(a => a.categoria === "SEGURIDAD" || a.categoria === "PLATAFORMA")
    .sort((a, b) => b.cuando - a.cuando)
    .slice(0, n)
    .map(a => ({ id: a.id, usuario: a.usuario, accion: a.accion, detalle: a.detalle, categoria: a.categoria, ip: a.ip || null, cuando: a.cuando }));
}

/* ═══════════════════════ Configuración inicial (primer superadministrador) ═══════════════════════ */

let tokenSetup = null;

/** Hay que crear el primer superadmin si no existe ninguno activo. */
export async function necesitaConfiguracion() {
  return (await activosConRol("SUPERADMIN")).length === 0;
}

/** Token que exige la pantalla de configuración inicial: SETUP_TOKEN o uno aleatorio que se imprime en el log. */
export function prepararTokenSetup() {
  tokenSetup = process.env.SETUP_TOKEN && process.env.SETUP_TOKEN.length >= 16
    ? process.env.SETUP_TOKEN
    : randomBytes(18).toString("base64url");
  return { token: tokenSetup, desdeEntorno: tokenSetup === process.env.SETUP_TOKEN };
}

function tokenCorrecto(t) {
  if (!tokenSetup || typeof t !== "string") return false;
  const a = Buffer.from(tokenSetup), b = Buffer.from(t.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function crearSuperadminInicial({ token, user, nombres, apellidos, password, ip = null }) {
  if (!(await necesitaConfiguracion())) throw new ErrorCuenta("La plataforma ya está configurada", 409);
  if (!tokenCorrecto(token)) throw new ErrorCuenta("El código de instalación no es correcto. Está en el registro (log) del servidor.", 403);
  const u = String(user || "").trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/.test(u)) throw new ErrorCuenta("El usuario debe tener de 3 a 32 caracteres: letras minúsculas, números, punto, guion o guion bajo");
  const nom = validarNombre(nombres, "el nombre", true);
  const ape = validarNombre(apellidos, "los apellidos", false);
  const seg = await obtenerSeguridad();
  const motivo = motivoRechazo(password, { user: u, nombre: `${nom} ${ape}`, minLongitud: Math.max(seg.minLongitud, 12) });
  if (motivo) throw new ErrorCuenta(motivo, 422);
  if (await buscarUsuario({ user: u })) throw new ErrorCuenta("Ese nombre de usuario ya existe", 409);
  const id = await insertarUsuario({ user: u, nombres: nom, apellidos: ape, rol: "SUPERADMIN", sede: 1, hash: await hashSecreto(password) });
  tokenSetup = null; // se usa una sola vez
  const pub = publico(await buscarUsuario({ id }));
  await auditar({ actor: pub, accion: "Plataforma configurada", detalle: `Primer superadministrador: ${u}`, categoria: "PLATAFORMA", ip });
  return pub;
}

/**
 * En producción, las cuentas que todavía tienen la clave de demostración (igual al usuario,
 * p. ej. admin/admin) quedan bloqueadas hasta que alguien restablezca su acceso.
 */
export async function neutralizarClavesDemo() {
  const bloqueadas = [];
  for (const u of await todosLosUsuarios()) {
    if (!u.activo || !u.hash) continue;
    if (u.bloqueadoHasta && u.bloqueadoHasta > ahora() + 365 * 24 * 3600 * 1000) continue; // ya bloqueada
    if (await verificarSecreto(u.hash, u.user)) {
      await actualizarUsuario(u.id, { bloqueadoHasta: ahora() + 100 * 365 * 24 * 3600 * 1000 });
      await revocarSesionesDe(u.id, "Clave de demostración");
      bloqueadas.push(u.user);
    }
  }
  if (bloqueadas.length) {
    await auditar({ actor: null, accion: "Claves de demostración bloqueadas", detalle: `Cuentas bloqueadas hasta restablecer su acceso: ${bloqueadas.join(", ")}` });
  }
  return bloqueadas;
}

/** Herramienta de recuperación (scripts/superadmin.mjs): código para un superadmin sin pasar por la interfaz. */
export async function codigoDeRecuperacion(user) {
  const u = await buscarUsuario({ user });
  if (!u || u.rol !== "SUPERADMIN") throw new ErrorCuenta("No existe un superadministrador con ese usuario", 404);
  const { claro, guardado } = await nuevoCodigo("RESTABLECER");
  await actualizarUsuario(u.id, { hash: null, codigo: guardado, fallidos: 0, bloqueadoHasta: null, activo: true });
  await revocarSesionesDe(u.id, "Recuperación por consola");
  await auditar({ actor: null, accion: "Recuperación de superadministrador por consola", detalle: u.user });
  return { codigo: claro, expira: guardado.expira };
}

export { esProduccion };
