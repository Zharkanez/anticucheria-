/**
 * Sesiones · Anticuchería Cecis
 *
 * El navegador recibe la sesión en una cookie HttpOnly + SameSite=Strict (+ Secure en HTTPS):
 * el JavaScript de la página no puede leerla, así que un XSS no puede robarla, y otro sitio
 * no puede usarla. Las herramientas y las pruebas pueden mandar el mismo token en
 * "Authorization: Bearer <token>".
 *
 * Toda petición que cambia algo y llega con cookie debe traer la cabecera X-Requested-With: cecis
 * (un formulario de otro sitio no puede ponerla). Es la defensa contra CSRF.
 */
import { leerSesion } from "./cuentas.mjs";
import { esProduccion } from "./seguridad.mjs";

export const COOKIE = "cecis_sid";

function tokenDeCookie(req) {
  const cab = req.headers.cookie || "";
  for (const parte of cab.split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === COOKIE) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** Devuelve { token, viaCookie } o null. */
export function tokenDe(req) {
  const cab = req.headers.authorization || "";
  if (cab.startsWith("Bearer ")) return { token: cab.slice(7).trim(), viaCookie: false };
  const c = tokenDeCookie(req);
  return c ? { token: c, viaCookie: true } : null;
}

/** Sesión viva de la petición (con rol y sede actuales leídos de la base) o null. */
export async function sesionDe(req) {
  const t = tokenDe(req);
  if (!t) return null;
  const s = await leerSesion(t.token);
  return s ? { ...s, viaCookie: t.viaCookie } : null;
}

function esHttps(req) {
  return esProduccion || req.headers["x-forwarded-proto"] === "https" || Boolean(req.socket && req.socket.encrypted);
}

export function cookieSesion(req, token, expira) {
  const maxAge = Math.max(0, Math.floor((expira - Date.now()) / 1000));
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${esHttps(req) ? "; Secure" : ""}`;
}

export function cookieBorrada(req) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${esHttps(req) ? "; Secure" : ""}`;
}

/** true si la petición cambia datos con cookie y no trae la cabecera anti-CSRF. */
export function faltaCabeceraCsrf(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return false;
  const t = tokenDe(req);
  if (!t || !t.viaCookie) return false; // sin cookie (o con Bearer) el navegador no puede ser engañado
  return req.headers["x-requested-with"] !== "cecis";
}
