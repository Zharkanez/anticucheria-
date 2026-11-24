/**
 * Utilidades de seguridad · Anticuchería Cecis
 *
 *  - Códigos de un solo uso (activación de cuenta y restablecimiento de contraseña)
 *  - Política de contraseñas (longitud, lista de claves comunes, sin el usuario)
 *  - Limitador de intentos por IP (fuerza bruta contra login y canje de códigos)
 *  - Hash de tokens de sesión (SHA-256: el token es aleatorio de 256 bits)
 *
 * Nada de este módulo toca la base de datos: se puede probar aislado.
 */
import { randomInt, randomBytes, createHash } from "node:crypto";
import argon2 from "@node-rs/argon2";

export const esProduccion = process.env.NODE_ENV === "production";

/* Parámetros Argon2id recomendados por OWASP (2024): m = 19 MiB, t = 2, p = 1. */
export const ARGON2 = { algorithm: 2 /* Argon2id */, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashSecreto(texto) {
  return argon2.hash(texto, ARGON2);
}

export async function verificarSecreto(hash, texto) {
  if (!hash || typeof texto !== "string") return false;
  try {
    return await argon2.verify(hash, texto);
  } catch {
    return false;
  }
}

/* Hash de referencia para igualar tiempos cuando el usuario no existe
   (así no se puede saber qué usuarios existen midiendo cuánto tarda el login). */
let hashFantasma = null;
export async function verificarFantasma(texto) {
  if (!hashFantasma) hashFantasma = await hashSecreto(randomBytes(16).toString("hex"));
  await verificarSecreto(hashFantasma, String(texto || ""));
  return false;
}

/* ─────────── Códigos de un solo uso ───────────
   12 símbolos de un alfabeto sin caracteres confundibles (sin 0/O, 1/I/L):
   32^12 ≈ 1,2 × 10^18 combinaciones (60 bits). Con 5 intentos por código
   y vencimiento en horas, adivinarlo es inviable. */
const ALFABETO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generarCodigo() {
  let c = "";
  for (let i = 0; i < 12; i++) c += ALFABETO[randomInt(ALFABETO.length)];
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

/** Quita guiones y espacios y pasa a mayúsculas: "k7qm x2pd-9rta" → "K7QMX2PD9RTA". */
export function normalizarCodigo(c) {
  return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export const MAX_INTENTOS_CODIGO = 5;

/* ─────────── Política de contraseñas ─────────── */
export const SEGURIDAD_DEFECTO = Object.freeze({
  minLongitud: 10,      // NIST 800-63B exige mínimo 8; OWASP ASVS L2 recomienda 12
  intentosMax: 5,       // intentos fallidos antes de bloquear la cuenta
  bloqueoMin: 15,       // minutos de bloqueo
  sesionHoras: 12,      // duración máxima de una sesión (un turno largo)
  codigoHoras: 24,      // vigencia de un código de activación o restablecimiento
});

export const LIMITES_SEGURIDAD = Object.freeze({
  minLongitud: [8, 32],
  intentosMax: [3, 10],
  bloqueoMin: [5, 120],
  sesionHoras: [1, 24],
  codigoHoras: [1, 72],
});

/** Valida y completa una configuración de seguridad. Lanza error si algo está fuera de rango. */
export function normalizarSeguridad(cfg = {}) {
  const r = { ...SEGURIDAD_DEFECTO };
  for (const [k, [min, max]] of Object.entries(LIMITES_SEGURIDAD)) {
    if (cfg[k] === undefined || cfg[k] === null || cfg[k] === "") continue;
    const n = Number(cfg[k]);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new Error(`Dato inválido: ${k} debe ser un entero entre ${min} y ${max}`);
    }
    r[k] = n;
  }
  return r;
}

/* Las más usadas en filtraciones + las obvias para este negocio. Se comparan sin tildes ni mayúsculas. */
const COMUNES = new Set([
  "123456789", "1234567890", "12345678910", "123456789a", "1234567890a", "qwertyuiop", "qwerty123",
  "password", "password1", "password12", "password123", "contrasena", "contrasena1", "contrasena123",
  "iloveyou", "11111111", "000000000", "abc123456", "abcd1234", "a123456789", "1q2w3e4r5t", "asdfghjkl",
  "admin1234", "admin12345", "administrador", "administrador1", "superadmin", "superadmin1", "bienvenido",
  "bienvenido1", "peru123456", "peru2024", "peru2025", "peru2026", "lima123456", "callao1234", "callao2026",
  "chalaco123", "anticucho", "anticuchos", "anticucho1", "anticucheria", "anticucheria1", "cecis1949",
  "cecis12345", "cecis2026", "corazon123", "mozo123456", "cocina1234", "parrilla123", "123456abc",
  "teamo12345", "tequiero123", "alianza123", "universitario", "sporting123", "cambiar123", "temporal1",
]);

function sinTildes(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Revisa una contraseña nueva. Devuelve null si es aceptable o el motivo en español.
 * Reglas: longitud mínima configurable, máximo 128, letras y números, que no contenga
 * el usuario ni el nombre, que no esté en la lista de comunes y que no sea un solo carácter repetido.
 */
export function motivoRechazo(password, { user = "", nombre = "", minLongitud = SEGURIDAD_DEFECTO.minLongitud } = {}) {
  if (typeof password !== "string") return "Escribe una contraseña";
  if (password.length < minLongitud) return `La contraseña debe tener al menos ${minLongitud} caracteres`;
  if (password.length > 128) return "La contraseña no puede pasar de 128 caracteres";
  if (password.trim() !== password) return "La contraseña no puede empezar ni terminar con espacios";
  if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(password) || !/[0-9]/.test(password)) return "Usa letras y números";
  if (/^(.)\1+$/.test(password)) return "No uses un solo carácter repetido";
  const p = sinTildes(password);
  if (COMUNES.has(p) || COMUNES.has(p.replace(/[^a-z0-9]/g, ""))) return "Esa contraseña es demasiado común";
  const u = sinTildes(user);
  if (u.length >= 3 && p.includes(u)) return "La contraseña no puede contener tu usuario";
  for (const parte of sinTildes(nombre).split(/\s+/)) {
    if (parte.length >= 4 && p.includes(parte)) return "La contraseña no puede contener tu nombre";
  }
  return null;
}

/* ─────────── Tokens de sesión ─────────── */
export function nuevoToken() {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

/* ─────────── Limitador de intentos por IP ───────────
   Ventana deslizante en memoria. Es por proceso: suficiente para un solo servidor
   (Railway/Render con una instancia). Con varias instancias, el bloqueo por cuenta
   en la base de datos sigue protegiendo. */
const ventanas = new Map();

export function permitirIntento(clave, { max, ventanaMs }) {
  const ahora = Date.now();
  const lista = (ventanas.get(clave) || []).filter(t => ahora - t < ventanaMs);
  if (lista.length >= max) {
    ventanas.set(clave, lista);
    return { ok: false, reintentarEnSeg: Math.ceil((ventanaMs - (ahora - lista[0])) / 1000) };
  }
  lista.push(ahora);
  ventanas.set(clave, lista);
  return { ok: true };
}

export function limpiarLimitador() {
  ventanas.clear();
}

// Limpieza periódica para que el mapa no crezca sin fin
setInterval(() => {
  const ahora = Date.now();
  for (const [k, lista] of ventanas) {
    if (!lista.length || ahora - lista[lista.length - 1] > 60 * 60 * 1000) ventanas.delete(k);
  }
}, 10 * 60 * 1000).unref();

/** IP del cliente. Solo se confía en X-Forwarded-For si TRUST_PROXY=1 (Railway, Render). */
export function ipDe(req) {
  if (process.env.TRUST_PROXY === "1") {
    const xff = req.headers["x-forwarded-for"];
    if (xff) return String(xff).split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "desconocida";
}

/* ─────────── Tema de la plataforma ─────────── */
export const TEMA_DEFECTO = Object.freeze({ primario: "#96301C", acento: "#D9782B", fondo: "#F6EBD8" });

function luminancia(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a, b) {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Valida un tema: colores #RRGGBB y contraste legible (WCAG AA ≥ 4,5:1). */
export function normalizarTema(t = {}) {
  const r = { ...TEMA_DEFECTO };
  for (const k of ["primario", "acento", "fondo"]) {
    if (t[k] === undefined) continue;
    const v = String(t[k]).trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) throw new Error(`Dato inválido: el color ${k} debe tener el formato #RRGGBB`);
    r[k] = v.toUpperCase();
  }
  if (contraste(r.primario, "#FCF3E9") < 4.5) {
    throw new Error("Dato inválido: el color principal es muy claro; el texto blanco de los botones no se leería");
  }
  if (contraste(r.fondo, "#2A1B11") < 7) {
    throw new Error("Dato inválido: el fondo es muy oscuro; el texto no se leería bien");
  }
  return r;
}
