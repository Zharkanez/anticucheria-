/**
 * Quién hace la petición en curso (id, nombre e IP), disponible en cualquier función que la
 * petición llame, sin pasarlo de mano en mano. Lo usa la auditoría para guardar usuario_id e ip.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export const contexto = new AsyncLocalStorage();

/** Datos de quien hace la petición en curso, o null si es una tarea interna (arranque, siembra). */
export function actorActual() {
  return contexto.getStore() || null;
}
