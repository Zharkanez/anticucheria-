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
  guardarUsuario,
  cambiarPasswordUsuario,
  eliminarUsuario,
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
import { crearToken, sesionDe } from "./auth.mjs";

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
  usuarios:      ["ADMIN"],
  verAuditoria:  ["ADMIN", "CAJA"],
  reset:         ["ADMIN"],
};

// Lista de clientes SSE conectados (mozos, cocina, admin)
const sseClients = new Set();

export function broadcastEvent(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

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
  console.error("[API]", err && err.message);
  sendJson(res, 500, { error: "Error interno del servidor" });
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  });
  res.end(JSON.stringify(data));
}

export async function handleApiRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const ruta = url.pathname;
  const metodo = req.method;

  if (metodo === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    });
    res.end();
    return true;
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

  // 3. Autenticación
  if (ruta === "/api/auth/login" && metodo === "POST") {
    try {
      const { user, password } = await leerJson(req);
      const u = await autenticarUsuario(user, password);
      if (!u) {
        sendJson(res, 401, { error: "Usuario o contraseña incorrectos" });
        return true;
      }
      sendJson(res, 200, { ok: true, user: u, token: crearToken(u) });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  // 5. Landing Dinámica
  if (ruta === "/api/landing" && metodo === "GET") {
    sendJson(res, 200, {
      marca: "Anticuchería Cecis",
      fundado: 1949,
      horario: "16:00 – 23:00",
      telefonoWa: "+51907905953",
      sedes: SEDES_BASE,
      cartaDestacada: PRODUCTOS_BASE.slice(0, 8)
    });
    return true;
  }

  // ── A partir de aquí todo exige sesión iniciada ──
  if (!ruta.startsWith("/api/")) return false;
  const sesion = sesionDe(req, url);
  if (!sesion) {
    sendJson(res, 401, { error: "Sesión requerida" });
    return true;
  }
  const permite = (accion) => {
    if ((PERMISO[accion] || TODOS).includes(sesion.rol)) return true;
    sendJson(res, 403, { error: "No tienes permiso para esta acción" });
    return false;
  };

  // 2. Eventos en Tiempo Real (Server-Sent Events)
  if (ruta === "/api/events" && metodo === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "Access-Control-Allow-Origin": "*"
    });
    res.write("data: connected\n\n");
    sseClients.add(res);

    req.on("close", () => {
      sseClients.delete(res);
    });
    return true;
  }

  // 4. Obtener Estado Completo
  if (ruta === "/api/estado" && metodo === "GET") {
    try {
      const sede = url.searchParams.get("sede") ? parseInt(url.searchParams.get("sede"), 10) : null;
      const estado = await getEstado(sede);
      sendJson(res, 200, { ok: true, s: estado, isPostgres });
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
      const atencionId = await abrirAtencion(body);
      broadcastEvent("atencion_abierta", { id: atencionId, ...body });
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
      const resultado = await agregarComanda({ atencionId, lineas: body.lineas, usuarioId: sesion.id, envioId: body.envioId });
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
        const cierre = await cerrarCaja({ sede: body.sede, contado: body.contado, observacion: body.observacion, usuario: sesion.nombre });
        broadcastEvent("caja_actualizada", { sede: cierre.sede, abierta: false });
        sendJson(res, 200, { ok: true, cierre });
      } else {
        const jornada = await abrirCaja({ sede: body.sede, inicial: body.inicial, usuario: sesion.nombre });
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
        const r = await moverInsumo({ insumoId: Number(mMov[1]), sede: body.sede, tipo: body.tipo, cantidad: body.cantidad, detalle: body.detalle, usuario: sesion.nombre });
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
      const p = await cambiarEstadoProducto({ id, estado, usuario: sesion.nombre });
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

  // 15. Gestión de Cuentas y Personal (Admin)
  if (ruta === "/api/usuarios" && metodo === "POST") {
    if (!permite("usuarios")) return true;
    try {
      const body = await leerJson(req);
      const resUser = await guardarUsuario({ ...body, adminUser: sesion.nombre });
      broadcastEvent("usuario_actualizado", resUser);
      sendJson(res, body.id ? 200 : 201, { ok: true, user: resUser });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (ruta.startsWith("/api/usuarios/") && ruta.endsWith("/password") && metodo === "POST") {
    if (!permite("usuarios")) return true;
    try {
      const parts = ruta.split("/");
      const id = parseInt(parts[3], 10);
      const body = await leerJson(req);
      const resPass = await cambiarPasswordUsuario({ id, password: body.password, adminUser: sesion.nombre });
      broadcastEvent("usuario_actualizado", { id });
      sendJson(res, 200, resPass);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (ruta.startsWith("/api/usuarios/") && metodo === "DELETE") {
    if (!permite("usuarios")) return true;
    try {
      const parts = ruta.split("/");
      const id = parseInt(parts[3], 10);
      if (id === Number(sesion.id)) {
        sendJson(res, 400, { error: "No puedes eliminar tu propia cuenta" });
        return true;
      }
      const resDel = await eliminarUsuario({ id, adminUser: sesion.nombre });
      broadcastEvent("usuario_eliminado", resDel);
      sendJson(res, 200, resDel);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  return false;
}
