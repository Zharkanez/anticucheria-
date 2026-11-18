/**
 * Sesiones firmadas · Anticuchería Cecis
 *
 * Al iniciar sesión el servidor entrega un token firmado con HMAC-SHA256.
 * Cada petición a la API lo trae en la cabecera  Authorization: Bearer <token>
 * (o en ?token= para EventSource, que no permite cabeceras).
 *
 * El secreto sale de SESSION_SECRET. Si no está definido se genera uno al azar
 * al arrancar: funciona, pero todas las sesiones se cierran en cada reinicio.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SECRETO = process.env.SESSION_SECRET || randomBytes(32).toString("hex");
export const secretoEfimero = !process.env.SESSION_SECRET;

const DURACION_MS = 12 * 60 * 60 * 1000; // un turno largo

function firma(datos) {
  return createHmac("sha256", SECRETO).update(datos).digest("base64url");
}

export function crearToken(u) {
  const payload = Buffer.from(JSON.stringify({
    id: u.id, user: u.user, nombre: u.nombre, rol: u.rol, sede: u.sede,
    exp: Date.now() + DURACION_MS,
  })).toString("base64url");
  return `${payload}.${firma(payload)}`;
}

export function verificarToken(token) {
  if (typeof token !== "string") return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const esperada = Buffer.from(firma(payload));
  const recibida = Buffer.from(sig);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return null;
  try {
    const datos = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!datos.exp || datos.exp < Date.now()) return null;
    return datos;
  } catch {
    return null;
  }
}

/** Devuelve la sesión de la petición o null. */
export function sesionDe(req, url) {
  const cab = req.headers.authorization || "";
  const token = cab.startsWith("Bearer ") ? cab.slice(7) : url.searchParams.get("token");
  return verificarToken(token);
}
