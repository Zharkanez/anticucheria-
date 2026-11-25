/**
 * Datos de la petición en curso (sede y usuario de la sesión).
 * La auditoría los usa para registrar en qué sede ocurrió cada evento.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { isIP } from "node:net";

const almacen = new AsyncLocalStorage();

export function fijarContexto(datos) {
  almacen.enterWith({ ...datos });
}

export function contexto() {
  return almacen.getStore() || {};
}

/** Literal SQL seguro (número o NULL) con la sede de la petición. */
export function sedeSql() {
  const s = Number(contexto().sede);
  return Number.isInteger(s) && s > 0 ? String(s) : "NULL";
}

export function usuarioSql() {
  const u = Number(contexto().usuarioId);
  return Number.isInteger(u) && u > 0 ? String(u) : "NULL";
}

/** IP de la petición como literal SQL seguro: solo se acepta una IP válida (dígitos, hex, puntos y dos puntos). */
export function ipSql() {
  const ip = String(contexto().ip || "");
  return isIP(ip) && /^[0-9a-fA-F:.]+$/.test(ip) ? `'${ip}'` : "NULL";
}

/** Nombre de quien hace la petición; si no hay sesión, el valor por defecto. */
export function nombreActual(porDefecto = "Sistema") {
  return contexto().nombre || porDefecto;
}

/** Fecha YYYY-MM-DD en hora de Lima. */
export function fechaLima(ts = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
}

/** Milisegundos del inicio del día (00:00 en Lima) de una fecha YYYY-MM-DD. Lima es UTC-5 todo el año. */
export function inicioDiaLima(fecha) {
  return Date.parse(`${fecha}T00:00:00-05:00`);
}
