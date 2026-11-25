import {
  isPostgres,
  getEstado,
  autenticarUsuario,
  abrirAtencion,
  agregarComanda,
  moverItems,
  anularItem,
  asignarPrecios,
  emitirComprobante,
  guardarProducto,
  cambiarEstadoProducto,
  eliminarProducto,
  registrarAuditoria,
  buscarAuditoria,
  cancelarItems,
  resolverNotificacion,
  CUENTA_CERRADA,
  CAJA_CERRADA,
  CAJA_YA_CERRADA,
  CAJA_YA_ABIERTA,
  cerrarCaja,
  abrirCaja,
  guardarInsumo,
  moverInsumo,
  guardarReceta,
  resetDatabase,
  SEDES_BASE,
  PRODUCTOS_BASE
} from "./db.mjs";
import { sesionDe, tokenDe, cookieSesion, cookieBorrada, faltaCabeceraCsrf } from "./auth.mjs";
import {
  autenticar, crearSesion, revocarSesion, canjearCodigo, cambiarMiPassword, crearCuenta, editarCuenta,
  restablecerAcceso, listarCuentas, estadosDeCuenta, necesitaConfiguracion, crearSuperadminInicial,
  obtenerTema, guardarTema, obtenerSeguridad, guardarSeguridad, listarSesiones,
  revocarSesionPorId, auditoriaPlataforma, resumenCuentas, ErrorCuenta, leerSesion,
} from "./cuentas.mjs";
import { esProduccion, permitirIntento, ipDe } from "./seguridad.mjs";
import {
  listarSedes, editarSede, crearSede, cambiarEstadoSede, ErrorOperacion, exigirSedeOperativa, sedeDeMesa,
  sedeDeAtencion, sedesDeItems, sedeDeNotificacion, cambiarEstadoProductoSede, cambiarInsumoSede, validarLineas,
  liberarMesa, listarPedidos, detallePedido, resumenOperacion, listarComprobantes,
} from "./operacion.mjs";
import { fijarContexto } from "./contexto.mjs";

const ARRANQUE = Date.now();

// Quién puede hacer qué (alineado con PERMISOS de public/js/dominio.js)
const TODOS = ["ADMIN", "CAJA", "MOZO", "COCINA"];
const PERMISO = {
  abrirAtencion: ["ADMIN", "MOZO"],
  comanda:       ["ADMIN", "MOZO"],
  moverItems:    ["ADMIN", "MOZO", "COCINA"],
  anular:        ["ADMIN", "MOZO"],
  notificaciones: ["ADMIN"],
  precios:       ["ADMIN", "CAJA"],
  cobrar:        ["ADMIN", "CAJA"],
  productos:     ["ADMIN"],
  agotar:        ["ADMIN", "COCINA", "MOZO"],
  caja:          ["ADMIN", "CAJA"],
  insumos:       ["ADMIN"],
  ingresoInsumo: ["ADMIN", "COCINA"],
  usuarios:      ["ADMIN", "SUPERADMIN"],   // cada uno solo gestiona los roles que le tocan (src/cuentas.mjs)
  verAuditoria:  ["ADMIN", "CAJA"],
  reset:         ["ADMIN"],
  plataforma:    ["SUPERADMIN"],
  liberarMesa:   ["ADMIN", "MOZO"],
  verPedidos:    ["ADMIN", "SUPERADMIN"],
  tiempoReal:    ["ADMIN", "CAJA", "MOZO", "COCINA", "SUPERADMIN"],
  miCuenta:      ["ADMIN", "CAJA", "MOZO", "COCINA", "SUPERADMIN"],
};

// Clientes SSE conectados (res → token de su sesión)
const sseClients = new Map();

/* El canal en tiempo real solo avisa qué cambió; cada pantalla vuelve a pedir su estado. */
export function broadcastEvent(event, _data) {
  const payload = `event: ${event}\ndata: {"t":${Date.now()}}\n\n`;
  for (const res of sseClients.keys()) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Corta el canal de las sesiones revocadas
setInterval(async () => {
  for (const [res, token] of sseClients) {
    try {
      if (!(await leerSesion(token))) { sseClients.delete(res); res.end(); }
    } catch { /* se reintenta en la próxima vuelta */ }
  }
}, 60_000).unref();

async function leerJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 4_000_000) { // tope por petición (fotos incluidas)
        reject(new Error("Petición demasiado grande"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(new Error("JSON inválido"));
      }
    });
    req.on("error", reject);
  });
}

function sendError(res, err) {
  if (err instanceof ErrorCuenta || err instanceof ErrorOperacion) {
    sendJson(res, err.status, { error: err.message });
    return;
  }
  if (err && /^Dato inválido/.test(err.message)) {
    sendJson(res, 400, { error: err.message });
    return;
  }
  console.error("[API]", err && err.message);
  sendJson(res, 500, { error: "Error interno del servidor" });
}

function sendJson(res, statusCode, data, extra = {}) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extra
  });
  res.end(JSON.stringify(data));
}

function limitar(res, clave, opciones) {
  const r = permitirIntento(clave, opciones);
  if (r.ok) return false;
  sendJson(res, 429, { error: `Demasiados intentos. Espera ${Math.ceil(r.reintentarEnSeg / 60)} minuto(s) y vuelve a probar.` },
    { "Retry-After": String(r.reintentarEnSeg) });
  return true;
}

/** Qué parte del estado ve cada rol: cada persona solo ve su sede. */
async function estadoParaRol(estado, sesion) {
  const rol = sesion.rol;
  const sede = Number(sesion.sede);
  const deSede = (lista) => (lista || []).filter(x => Number(x.sede) === sede);
  const e = { ...estado };
  e.sedes = (await listarSedes()).filter(s => s.id === sede);
  e.tema = await obtenerTema();

  let usuarios = deSede(e.usuarios).filter(u => u.rol !== "SUPERADMIN");
  if (rol === "ADMIN") {
    const estados = await estadosDeCuenta();
    usuarios = usuarios.map(u => {
      const x = estados[u.id] || {};
      return { ...u, estadoCuenta: x.estadoCuenta, codigoExpira: x.codigoExpira, bloqueadoHasta: x.bloqueadoHasta, ultimoAcceso: x.ultimoAcceso };
    });
  } else {
    usuarios = usuarios.map(u => ({ id: u.id, nombre: u.nombre, nombres: u.nombres, rol: u.rol, sede: u.sede, activo: u.activo, multi: u.multi }));
  }
  e.usuarios = usuarios;

  e.productos = (e.productos || []).map(({ porSede, ...p }) => ({
    ...p, estado: p.estado === "INACTIVO" ? "INACTIVO" : ((porSede || {})[sede] || "ACTIVO"),
  }));
  e.insumos = (e.insumos || []).map(({ inactivo, ...i }) => ({
    ...i, stock: { [sede]: Number((i.stock || {})[sede] || 0) }, activo: !(inactivo || []).includes(sede),
  }));
  e.mesas = deSede(e.mesas);
  e.atenciones = deSede(e.atenciones);
  e.notificaciones = deSede(e.notificaciones);
  e.comprobantes = deSede(e.comprobantes);
  e.cierres = deSede(e.cierres);
  e.movInsumos = deSede(e.movInsumos);
  e.auditoria = deSede(e.auditoria).sort((x, y) => x.cuando - y.cuando).slice(-300);
  e.comprobantes = e.comprobantes.sort((x, y) => x.emitidoEn - y.emitidoEn).slice(-250);
  e.cierres = e.cierres.slice(0, 30);
  e.jornada = { [sede]: (e.jornada || {})[sede] || { abierta: false, inicial: 0, desde: Date.now() } };
  e.correl = { [sede]: (e.correl || {})[sede] };

  if (rol === "MOZO" || rol === "COCINA") {
    e.comprobantes = [];
    e.auditoria = [];
    e.cierres = [];
    e.movInsumos = [];
    if (rol === "MOZO") e.insumos = [];
  }
  return e;
}

export async function handleApiRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const ruta = url.pathname;
  const metodo = req.method;

  if (metodo === "OPTIONS") {
    res.writeHead(204, { "Allow": "GET, POST, DELETE" });
    res.end();
    return true;
  }

  // Protección CSRF
  if (faltaCabeceraCsrf(req)) {
    sendJson(res, 403, { error: "Petición rechazada (falta la cabecera de la aplicación)" });
    return true;
  }

  const ip = ipDe(req);
  const ua = req.headers["user-agent"] || null;
  // El navegador recibe el token solo en la cookie HttpOnly
  const esNavegador = req.headers["x-requested-with"] === "cecis";
  async function entregarSesion(usuario, status = 200) {
    const { token, expira } = await crearSesion(usuario, { ip, ua });
    const cuerpo = { ok: true, user: usuario };
    if (!esNavegador) cuerpo.token = token;
    sendJson(res, status, cuerpo, { "Set-Cookie": cookieSesion(req, token, expira) });
  }

  // 1. Health & Estado de la conexión
  if (ruta === "/api/health" && metodo === "GET") {
    sendJson(res, 200, {
      status: "ok",
      postgres: isPostgres ? "conectado" : "modo_local",
      timestamp: new Date().toISOString()
    });
    return true;
  }

  // 1b. Colores de la plataforma (públicos)
  if (ruta === "/api/tema" && metodo === "GET") {
    try {
      const seg = await obtenerSeguridad();
      sendJson(res, 200, { ok: true, tema: await obtenerTema(), configurar: await necesitaConfiguracion(), minLongitud: seg.minLongitud });
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 1c. Configuración inicial: primer superadministrador
  if (ruta === "/api/setup" && metodo === "POST") {
    if (limitar(res, "setup:" + ip, { max: 10, ventanaMs: 15 * 60_000 })) return true;
    try {
      const body = await leerJson(req);
      const u = await crearSuperadminInicial({ ...body, ip });
      await entregarSesion(u, 201);
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 3. Autenticación
  if (ruta === "/api/auth/login" && metodo === "POST") {
    try {
      const { user, password } = await leerJson(req);
      const quien = String(user || "").toLowerCase().slice(0, 40);
      if (limitar(res, "login:" + ip, { max: 30, ventanaMs: 10 * 60_000 })) return true;
      if (limitar(res, "login:" + ip + ":" + quien, { max: 10, ventanaMs: 10 * 60_000 })) return true;
      const r = await autenticar(user, password, { ip });
      if (!r.ok) {
        sendJson(res, 401, { error: "Usuario o contraseña incorrectos" });
        return true;
      }
      await entregarSesion(r.usuario);
    } catch (err) {
      sendJson(res, 400, { error: "Solicitud no válida" });
    }
    return true;
  }

  // 3b. Canjear un código de activación o restablecimiento y elegir contraseña
  if (ruta === "/api/auth/canjear" && metodo === "POST") {
    if (limitar(res, "canje:" + ip, { max: 10, ventanaMs: 15 * 60_000 })) return true;
    try {
      const { user, codigo, password } = await leerJson(req);
      const u = await canjearCodigo({ user, codigo, password, ip });
      await entregarSesion(u);
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 3c. Cerrar sesión
  if (ruta === "/api/auth/salir" && metodo === "POST") {
    const t = tokenDe(req);
    try { if (t) await revocarSesion(t.token); } catch { /* igual se borra la cookie */ }
    sendJson(res, 200, { ok: true }, { "Set-Cookie": cookieBorrada(req) });
    return true;
  }

  // 3d. Sesión actual
  if (ruta === "/api/auth/sesion" && metodo === "GET") {
    const ses = await sesionDe(req);
    if (!ses) { sendJson(res, 200, { ok: false }); return true; }
    const { sid, viaCookie, ...user } = ses;
    sendJson(res, 200, { ok: true, user });
    return true;
  }

  // 5. Landing Dinámica
  if (ruta === "/api/landing" && metodo === "GET") {
    sendJson(res, 200, {
      marca: "Anticuchería Cecis",
      fundado: 1949,
      horario: "16:00 – 23:00",
      telefonoWa: "+51907905953",
      sedes: (await listarSedes()).filter(s => s.activa).map(({ id, nombre, dir }) => ({ id, nombre, dir })),
      cartaDestacada: PRODUCTOS_BASE.slice(0, 8)
    });
    return true;
  }

  // ── A partir de aquí todo exige sesión iniciada ──
  if (!ruta.startsWith("/api/")) return false;
  const sesion = await sesionDe(req);
  if (!sesion) {
    sendJson(res, 401, { error: "Sesión requerida" });
    return true;
  }
  fijarContexto({ sede: sesion.rol === "SUPERADMIN" ? null : sesion.sede, usuarioId: sesion.id, nombre: sesion.nombre, ip });
  const permite = (accion) => {
    if ((PERMISO[accion] || TODOS).includes(sesion.rol)) return true;
    sendJson(res, 403, { error: "No tienes permiso para esta acción" });
    return false;
  };
  // Cada persona opera solo en su sede
  const enMiSede = (sedes) => {
    const lista = (Array.isArray(sedes) ? sedes : [sedes]).filter(x => x !== null && x !== undefined);
    if (!lista.length) { sendJson(res, 404, { error: "No encontrado" }); return false; }
    if (lista.every(x => Number(x) === Number(sesion.sede))) return true;
    sendJson(res, 403, { error: "Eso pertenece a otra sede" });
    return false;
  };

  // 2. Eventos en Tiempo Real (Server-Sent Events)
  if (ruta === "/api/events" && metodo === "GET") {
    if (!permite("tiempoReal")) return true;
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive"
    });
    res.write("data: connected\n\n");
    sseClients.set(res, tokenDe(req).token);

    req.on("close", () => {
      sseClients.delete(res);
    });
    return true;
  }

  // 4. Obtener Estado Completo
  if (ruta === "/api/estado" && metodo === "GET") {
    try {
      if (!permite("estado")) return true;
      const estado = await getEstado(null);
      sendJson(res, 200, { ok: true, s: await estadoParaRol(estado, sesion), isPostgres });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 6. Abrir Atención (Mesa o Llevar)
  if (ruta === "/api/atenciones" && metodo === "POST") {
    if (!permite("abrirAtencion")) return true;
    try {
      const body = await leerJson(req);
      const sede = Number(sesion.sede);
      if (body.mesaId && !enMiSede(await sedeDeMesa(body.mesaId))) return true;
      await exigirSedeOperativa(sede);
      const comensales = body.comensales ? Math.min(Math.max(parseInt(body.comensales, 10) || 1, 1), 60) : null;
      const nombreRef = body.nombreRef ? String(body.nombreRef).trim().slice(0, 40) : null;
      if (!body.mesaId && !nombreRef) { sendJson(res, 400, { error: "Dato inválido: indica la mesa o el nombre del pedido para llevar" }); return true; }
      const atencionId = await abrirAtencion({
        mesaId: body.mesaId || null, sede, comensales, nombreRef,
        mozoId: sesion.rol === "MOZO" ? sesion.id : (Number(body.mozoId) || sesion.id),
      });
      broadcastEvent("atencion_abierta");
      sendJson(res, 201, { ok: true, id: atencionId });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 7. Agregar Comanda (Enviar a Cocina)
  if (ruta.startsWith("/api/atenciones/") && ruta.endsWith("/comandas") && metodo === "POST") {
    if (!permite("comanda")) return true;
    try {
      const parts = ruta.split("/");
      const atencionId = parseInt(parts[3], 10);
      const body = await leerJson(req);
      const sede = await sedeDeAtencion(atencionId);
      if (!enMiSede(sede)) return true;
      await exigirSedeOperativa(sede);
      const lineas = await validarLineas(sede, body.lineas);
      const resultado = await agregarComanda({ atencionId, lineas, usuarioId: sesion.id, envioId: body.envioId });
      if (!resultado) {
        sendJson(res, 404, { error: "Cuenta no encontrada" });
        return true;
      }
      if (!resultado.repetido) broadcastEvent("comanda_agregada", { atencionId, resultado });
      sendJson(res, 201, { ok: true, resultado });
    } catch (err) {
      if (err.message === CUENTA_CERRADA) sendJson(res, 409, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  // 8. Mover Estados de Items (Cocina / Mozo)
  if (ruta === "/api/items/estado" && (metodo === "POST" || metodo === "PATCH")) {
    if (!permite("moverItems")) return true;
    try {
      const { ids, nuevoEstado } = await leerJson(req);
      if (!Array.isArray(ids) || !ids.length) { sendJson(res, 400, { error: "Indica los ítems" }); return true; }
      if (!enMiSede(await sedesDeItems(ids))) return true;
      const movidos = await moverItems({ ids, nuevoEstado });
      if (movidos.length) broadcastEvent("items_actualizados", { ids: movidos, nuevoEstado });
      sendJson(res, 200, { ok: true, movidos, ignorados: (ids || []).length - movidos.length });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 9. Anular Ítem
  if (ruta === "/api/items/anular" && metodo === "POST") {
    if (!permite("anular")) return true;
    try {
      const { id, motivo } = await leerJson(req);
      if (!enMiSede(await sedesDeItems([id]))) return true;
      await anularItem({ id, motivo, usuario: sesion.nombre });
      broadcastEvent("item_anulado", { id, motivo });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 9b. Cancelar un pedido ya tomado (mozo). Lo no iniciado se anula; lo que ya está
  //     en cocina queda como solicitud. Administración recibe una notificación.
  if (ruta === "/api/items/cancelar" && metodo === "POST") {
    if (!permite("anular")) return true;
    try {
      const { ids, motivo } = await leerJson(req);
      if (!Array.isArray(ids) || !ids.length) {
        sendJson(res, 400, { error: "Indica qué ítems cancelar" });
        return true;
      }
      if (!enMiSede(await sedesDeItems(ids))) return true;
      const resultado = await cancelarItems({ ids, motivo, usuario: sesion.nombre, rol: sesion.rol });
      broadcastEvent("notificacion", resultado);
      sendJson(res, 200, { ok: true, ...resultado });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 9c. Administración responde una notificación (aprobar / rechazar / marcar leída)
  if (ruta.startsWith("/api/notificaciones/") && ruta.endsWith("/resolver") && metodo === "POST") {
    if (!permite("notificaciones")) return true;
    try {
      const id = parseInt(ruta.split("/")[3], 10);
      const { accion } = await leerJson(req);
      if (!enMiSede(await sedeDeNotificacion(id))) return true;
      const r = await resolverNotificacion({ id, accion, usuario: sesion.nombre });
      broadcastEvent("notificacion", { id, estado: r.estado });
      sendJson(res, 200, r);
    } catch (err) {
      if (/no encontrada|no válida/.test(err.message)) sendJson(res, 400, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  // 10. Asignar Precios (Fuera de carta)
  if (ruta === "/api/items/precios" && metodo === "POST") {
    if (!permite("precios")) return true;
    try {
      const { precios } = await leerJson(req);
      if (!Array.isArray(precios) || !precios.length) { sendJson(res, 400, { error: "Indica los precios" }); return true; }
      if (!enMiSede(await sedesDeItems(precios.map(p => p.id)))) return true;
      await asignarPrecios({ precios, usuario: sesion.nombre });
      broadcastEvent("precios_asignados", { precios });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 11. Cobrar y Emitir Comprobante
  if (ruta === "/api/comprobantes" && metodo === "POST") {
    if (!permite("cobrar")) return true;
    try {
      const body = await leerJson(req);
      if (!enMiSede(await sedeDeAtencion(body.atencionId))) return true;
      const cp = await emitirComprobante({ ...body, usuarioId: sesion.id });
      broadcastEvent("comprobante_emitido", cp);
      sendJson(res, 201, { ok: true, comprobante: cp });
    } catch (err) {
      if (/^Pago inválido/.test(err.message)) sendJson(res, 400, { error: err.message });
      else if (err.message === CUENTA_CERRADA || err.message === CAJA_CERRADA) sendJson(res, 409, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  // 11b. Caja: arqueo ciego al cerrar (HU-09) y apertura de jornada
  if ((ruta === "/api/caja/cerrar" || ruta === "/api/caja/abrir") && metodo === "POST") {
    if (!permite("caja")) return true;
    try {
      const body = await leerJson(req);
      if (ruta === "/api/caja/cerrar") {
        const cierre = await cerrarCaja({ sede: sesion.sede, contado: body.contado, observacion: body.observacion, usuario: sesion.nombre });
        broadcastEvent("caja_actualizada", { sede: cierre.sede, abierta: false });
        sendJson(res, 200, { ok: true, cierre });
      } else {
        const jornada = await abrirCaja({ sede: sesion.sede, inicial: body.inicial, usuario: sesion.nombre });
        broadcastEvent("caja_actualizada", { sede: jornada.sede, abierta: true });
        sendJson(res, 201, { ok: true, jornada });
      }
    } catch (err) {
      if (err.message === CAJA_YA_CERRADA || err.message === CAJA_YA_ABIERTA) sendJson(res, 409, { error: err.message });
      else if (/^Dato inválido/.test(err.message)) sendJson(res, 400, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  // 11c. Inventario de insumos y recetas (CC-006)
  const mMov = ruta.match(/^\/api\/insumos\/(\d+)\/movimiento$/);
  const mRec = ruta.match(/^\/api\/recetas\/(\d+)$/);
  if (metodo === "POST" && (ruta === "/api/insumos" || mMov || mRec)) {
    if (!permite(mMov ? "ingresoInsumo" : "insumos")) return true;
    try {
      const body = await leerJson(req);
      if (mMov) {
        if (sesion.rol === "COCINA" && body.tipo !== "ENTRADA") {
          sendJson(res, 403, { error: "Cocina solo puede registrar ingresos de mercadería" });
          return true;
        }
        const r = await moverInsumo({ insumoId: Number(mMov[1]), sede: sesion.sede, tipo: body.tipo, cantidad: body.cantidad, detalle: body.detalle, usuario: sesion.nombre });
        broadcastEvent("insumos_actualizados", r);
        sendJson(res, 200, { ok: true, ...r });
      } else if (mRec) {
        const lineas = await guardarReceta({ productoId: Number(mRec[1]), lineas: body.lineas, usuario: sesion.nombre });
        broadcastEvent("insumos_actualizados", { productoId: Number(mRec[1]) });
        sendJson(res, 200, { ok: true, lineas });
      } else {
        const id = await guardarInsumo({ ...body, usuario: sesion.nombre });
        broadcastEvent("insumos_actualizados", { id });
        sendJson(res, body.id ? 200 : 201, { ok: true, id });
      }
    } catch (err) {
      if (/^Dato inválido/.test(err.message)) sendJson(res, 400, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  // 11d. Activar o desactivar un insumo solo en la sede propia
  const mInsSede = ruta.match(/^\/api\/insumos\/(\d+)\/sede$/);
  if (mInsSede && metodo === "POST") {
    if (!permite("insumos")) return true;
    try {
      const { activo } = await leerJson(req);
      const r = await cambiarInsumoSede({ id: Number(mInsSede[1]), sede: sesion.sede, activo: activo !== false, usuario: sesion.nombre });
      broadcastEvent("insumos_actualizados");
      sendJson(res, 200, { ok: true, ...r });
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 12. Productos (Crear / Editar / Eliminar)
  if (ruta === "/api/productos" && metodo === "POST") {
    if (!permite("productos")) return true;
    try {
      const body = await leerJson(req);
      const id = await guardarProducto(body);
      const { img, ...resto } = body; // la foto no viaja por el canal de eventos
      broadcastEvent("producto_actualizado", { id, ...resto, conFoto: !!img });
      sendJson(res, 201, { ok: true, id });
    } catch (err) {
      if (/imagen|foto|demasiado grande/i.test(err.message)) sendJson(res, 400, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  // 12b. Botón rápido "Agotado" / reactivar (admin, cocina o mozo)
  if (ruta.startsWith("/api/productos/") && ruta.endsWith("/estado") && metodo === "POST") {
    if (!permite("agotar")) return true;
    try {
      const id = parseInt(ruta.split("/")[3], 10);
      const { estado } = await leerJson(req);
      const p = await cambiarEstadoProductoSede({ id, sede: sesion.sede, estado, usuario: sesion.nombre });
      if (!p) {
        sendJson(res, 404, { error: "Producto no disponible" });
        return true;
      }
      broadcastEvent("producto_actualizado", p);
      sendJson(res, 200, { ok: true, producto: p });
    } catch (err) {
      if (/no válido/.test(err.message)) sendJson(res, 400, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  if (ruta.startsWith("/api/productos/") && metodo === "DELETE") {
    if (!permite("productos")) return true;
    try {
      const id = parseInt(ruta.split("/")[3], 10);
      const resAccion = await eliminarProducto(id);
      broadcastEvent("producto_eliminado", { id, accion: resAccion });
      sendJson(res, 200, { ok: true, accion: resAccion });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 13. Reiniciar Datos
  if (ruta === "/api/reset" && metodo === "POST") {
    if (esProduccion) {
      sendJson(res, 404, { error: "No disponible en producción" });
      return true;
    }
    if (!permite("reset")) return true;
    try {
      await resetDatabase();
      broadcastEvent("base_reiniciada", {});
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 14a. Buscar en auditoría por fechas (y texto opcional)
  if (ruta === "/api/auditoria" && metodo === "GET") {
    if (!permite("verAuditoria")) return true;
    try {
      const r = await buscarAuditoria({
        sede: sesion.sede,
        desde: url.searchParams.get("desde"),
        hasta: url.searchParams.get("hasta"),
        q: url.searchParams.get("q")
      });
      sendJson(res, 200, { ok: true, ...r });
    } catch (err) {
      if (/no válido/.test(err.message)) sendJson(res, 400, { error: err.message });
      else sendError(res, err);
    }
    return true;
  }

  // 14. Registrar Auditoría
  if (ruta === "/api/auditoria" && metodo === "POST") {
    if (!permite("auditar")) return true;
    try {
      const { accion, detalle } = await leerJson(req);
      const reg = await registrarAuditoria({ accion, detalle, usuario: sesion.nombre });
      broadcastEvent("auditoria_registrada", reg);
      sendJson(res, 201, { ok: true, auditoria: reg });
    } catch (err) {
      sendError(res, err);
    }
    return true;
  }

  // 14b. El mozo libera una mesa que se ocupó y no tiene pedidos
  const mLib = ruta.match(/^\/api\/atenciones\/(\d+)\/liberar$/);
  if (mLib && metodo === "POST") {
    if (!permite("liberarMesa")) return true;
    try {
      const id = Number(mLib[1]);
      if (!enMiSede(await sedeDeAtencion(id))) return true;
      const r = await liberarMesa({ atencionId: id, usuario: sesion.nombre });
      broadcastEvent("atencion_cerrada");
      sendJson(res, 200, r);
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 14b2. Comprobantes por rango de fechas (comprobantes y reportes)
  if (ruta === "/api/comprobantes" && metodo === "GET") {
    if (!permite("verAuditoria")) return true;
    try {
      const comprobantes = await listarComprobantes({ sede: sesion.sede, desde: url.searchParams.get("desde"), hasta: url.searchParams.get("hasta") });
      sendJson(res, 200, { ok: true, comprobantes });
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 14c. Historial de pedidos con filtros (el superadmin elige la sede)
  if (ruta === "/api/pedidos" && metodo === "GET") {
    if (!permite("verPedidos")) return true;
    try {
      const sede = sesion.rol === "SUPERADMIN" ? Number(url.searchParams.get("sede")) || 1 : sesion.sede;
      const r = await listarPedidos({
        sede, desde: url.searchParams.get("desde"), hasta: url.searchParams.get("hasta"),
        q: url.searchParams.get("q"), estado: url.searchParams.get("estado"), mozo: url.searchParams.get("mozo"),
      });
      sendJson(res, 200, { ok: true, ...r });
    } catch (err) { sendError(res, err); }
    return true;
  }
  const mPed = ruta.match(/^\/api\/pedidos\/(\d+)$/);
  if (mPed && metodo === "GET") {
    if (!permite("verPedidos")) return true;
    try {
      const sede = sesion.rol === "SUPERADMIN" ? await sedeDeAtencion(Number(mPed[1])) : sesion.sede;
      sendJson(res, 200, { ok: true, ...(await detallePedido({ id: Number(mPed[1]), sede })) });
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 15. Cuentas del personal
  if (ruta === "/api/cuentas" && metodo === "GET") {
    if (!permite("usuarios")) return true;
    try {
      sendJson(res, 200, { ok: true, cuentas: await listarCuentas(sesion) });
    } catch (err) { sendError(res, err); }
    return true;
  }

  if (ruta === "/api/usuarios" && metodo === "POST") {
    if (!permite("usuarios")) return true;
    try {
      const body = await leerJson(req);
      if (body.password) {
        sendJson(res, 400, { error: "Las contraseñas ya no se asignan: la persona elige la suya con el código de activación" });
        return true;
      }
      if (body.id) {
        const u = await editarCuenta(sesion, body.id, body, { ip });
        broadcastEvent("usuario_actualizado");
        sendJson(res, 200, { ok: true, user: u });
      } else {
        const r = await crearCuenta(sesion, body, { ip });
        broadcastEvent("usuario_actualizado");
        sendJson(res, 201, { ok: true, user: r.usuario, codigo: r.codigo, expira: r.expira });
      }
    } catch (err) { sendError(res, err); }
    return true;
  }

  const mRest = ruta.match(/^\/api\/usuarios\/(\d+)\/restablecer$/);
  if (mRest && metodo === "POST") {
    if (!permite("usuarios")) return true;
    try {
      const r = await restablecerAcceso(sesion, Number(mRest[1]), { ip });
      broadcastEvent("usuario_actualizado");
      sendJson(res, 200, r);
    } catch (err) { sendError(res, err); }
    return true;
  }

  if (/^\/api\/usuarios\/\d+\/password$/.test(ruta) && metodo === "POST") {
    sendJson(res, 410, { error: "Ya no se asignan contraseñas. Usa «Restablecer acceso» para generar un código de un solo uso." });
    return true;
  }

  const mDel = ruta.match(/^\/api\/usuarios\/(\d+)$/);
  if (mDel && metodo === "DELETE") {
    if (!permite("usuarios")) return true;
    try {
      const id = Number(mDel[1]);
      if (id === Number(sesion.id)) {
        sendJson(res, 400, { error: "No puedes eliminar tu propia cuenta" });
        return true;
      }
      // Baja lógica: se desactiva y se cierran sus sesiones
      const u = await editarCuenta(sesion, id, { activo: false }, { ip });
      broadcastEvent("usuario_eliminado");
      sendJson(res, 200, { ok: true, id, accion: "DESACTIVADO", user: u.user });
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 16. Cambiar la contraseña propia
  if (ruta === "/api/auth/cambiar" && metodo === "POST") {
    if (!permite("miCuenta")) return true;
    if (limitar(res, "cambio:" + sesion.id, { max: 10, ventanaMs: 15 * 60_000 })) return true;
    try {
      const { actual, nueva } = await leerJson(req);
      await cambiarMiPassword(sesion, { actual, nueva, ip });
      sendJson(res, 200, { ok: true });
    } catch (err) { sendError(res, err); }
    return true;
  }

  // 17. Panel del superadministrador
  if (ruta.startsWith("/api/super/")) {
    if (!permite("plataforma")) return true;
    try {
      if (ruta === "/api/super/estado" && metodo === "GET") {
        const [sedes, cuentas, resumen, sesiones, seguridad, tema, auditoria, operacion] = await Promise.all([
          listarSedes(), listarCuentas(sesion), resumenCuentas(), listarSesiones(), obtenerSeguridad(), obtenerTema(), auditoriaPlataforma(150), resumenOperacion()
        ]);
        sendJson(res, 200, { ok: true, s: {
          sedes, cuentas, resumen, sesiones, seguridad, tema, auditoria, operacion,
          sistema: {
            postgres: isPostgres, entorno: esProduccion ? "producción" : "desarrollo",
            node: process.version, arranque: ARRANQUE, version: "3.0.0"
          }
        } });
        return true;
      }
      if (ruta === "/api/super/tema" && metodo === "POST") {
        const tema = await guardarTema(sesion, await leerJson(req));
        broadcastEvent("tema_actualizado");
        sendJson(res, 200, { ok: true, tema });
        return true;
      }
      if (ruta === "/api/super/seguridad" && metodo === "POST") {
        sendJson(res, 200, { ok: true, seguridad: await guardarSeguridad(sesion, await leerJson(req)) });
        return true;
      }
      if (ruta === "/api/super/sedes" && metodo === "POST") {
        const sede = await crearSede(sesion, await leerJson(req));
        broadcastEvent("sede_actualizada");
        sendJson(res, 201, { ok: true, sede });
        return true;
      }
      const mSedeEst = ruta.match(/^\/api\/super\/sedes\/(\d+)\/estado$/);
      if (mSedeEst && metodo === "POST") {
        const { activa } = await leerJson(req);
        const sede = await cambiarEstadoSede(sesion, Number(mSedeEst[1]), activa !== false);
        broadcastEvent("sede_actualizada");
        sendJson(res, 200, { ok: true, sede });
        return true;
      }
      const mSede = ruta.match(/^\/api\/super\/sedes\/(\d+)$/);
      if (mSede && metodo === "POST") {
        const sede = await editarSede(sesion, Number(mSede[1]), await leerJson(req));
        broadcastEvent("sede_actualizada");
        sendJson(res, 200, { ok: true, sede });
        return true;
      }
      const mSes = ruta.match(/^\/api\/super\/sesiones\/(\d+)\/cerrar$/);
      if (mSes && metodo === "POST") {
        sendJson(res, 200, await revocarSesionPorId(sesion, Number(mSes[1])));
        return true;
      }
      sendJson(res, 404, { error: "Ruta no encontrada" });
    } catch (err) { sendError(res, err); }
    return true;
  }

  return false;
}
