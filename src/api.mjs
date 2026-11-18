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
  eliminarProducto,
  guardarUsuario,
  cambiarPasswordUsuario,
  eliminarUsuario,
  registrarAuditoria,
  resetDatabase,
  SEDES_BASE,
  PRODUCTOS_BASE
} from "./db.mjs";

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
    req.on("data", chunk => (body += chunk));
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

  // 3. Autenticación
  if (ruta === "/api/auth/login" && metodo === "POST") {
    try {
      const { user, password } = await leerJson(req);
      const u = await autenticarUsuario(user, password);
      if (!u) {
        sendJson(res, 401, { error: "Usuario o contraseña incorrectos" });
        return true;
      }
      sendJson(res, 200, { ok: true, user: u });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  // 4. Obtener Estado Completo
  if (ruta === "/api/estado" && metodo === "GET") {
    try {
      const sede = url.searchParams.get("sede") ? parseInt(url.searchParams.get("sede"), 10) : null;
      const estado = await getEstado(sede);
      sendJson(res, 200, { ok: true, s: estado, isPostgres });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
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

  // 6. Abrir Atención (Mesa o Llevar)
  if (ruta === "/api/atenciones" && metodo === "POST") {
    try {
      const body = await leerJson(req);
      const atencionId = await abrirAtencion(body);
      broadcastEvent("atencion_abierta", { id: atencionId, ...body });
      sendJson(res, 201, { ok: true, id: atencionId });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 7. Agregar Comanda (Enviar a Cocina)
  if (ruta.startsWith("/api/atenciones/") && ruta.endsWith("/comandas") && metodo === "POST") {
    try {
      const parts = ruta.split("/");
      const atencionId = parseInt(parts[3], 10);
      const body = await leerJson(req);
      const resultado = await agregarComanda({ atencionId, lineas: body.lineas, usuarioId: body.usuarioId });
      broadcastEvent("comanda_agregada", { atencionId, resultado });
      sendJson(res, 201, { ok: true, resultado });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 8. Mover Estados de Items (Cocina / Mozo)
  if (ruta === "/api/items/estado" && (metodo === "POST" || metodo === "PATCH")) {
    try {
      const { ids, nuevoEstado } = await leerJson(req);
      await moverItems({ ids, nuevoEstado });
      broadcastEvent("items_actualizados", { ids, nuevoEstado });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 9. Anular Ítem
  if (ruta === "/api/items/anular" && metodo === "POST") {
    try {
      const { id, motivo, usuario } = await leerJson(req);
      await anularItem({ id, motivo, usuario });
      broadcastEvent("item_anulado", { id, motivo });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 10. Asignar Precios (Fuera de carta)
  if (ruta === "/api/items/precios" && metodo === "POST") {
    try {
      const { precios, usuario } = await leerJson(req);
      await asignarPrecios({ precios, usuario });
      broadcastEvent("precios_asignados", { precios });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 11. Cobrar y Emitir Comprobante
  if (ruta === "/api/comprobantes" && metodo === "POST") {
    try {
      const body = await leerJson(req);
      const cp = await emitirComprobante(body);
      broadcastEvent("comprobante_emitido", cp);
      sendJson(res, 201, { ok: true, comprobante: cp });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 12. Productos (Crear / Editar / Eliminar)
  if (ruta === "/api/productos" && metodo === "POST") {
    try {
      const body = await leerJson(req);
      const id = await guardarProducto(body);
      broadcastEvent("producto_actualizado", { id, ...body });
      sendJson(res, 201, { ok: true, id });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (ruta.startsWith("/api/productos/") && metodo === "DELETE") {
    try {
      const id = parseInt(ruta.split("/")[3], 10);
      const resAccion = await eliminarProducto(id);
      broadcastEvent("producto_eliminado", { id, accion: resAccion });
      sendJson(res, 200, { ok: true, accion: resAccion });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 13. Reiniciar Datos
  if (ruta === "/api/reset" && metodo === "POST") {
    try {
      await resetDatabase();
      broadcastEvent("base_reiniciada", {});
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 14. Registrar Auditoría
  if (ruta === "/api/auditoria" && metodo === "POST") {
    try {
      const { accion, detalle, usuario } = await leerJson(req);
      const reg = await registrarAuditoria({ accion, detalle, usuario });
      broadcastEvent("auditoria_registrada", reg);
      sendJson(res, 201, { ok: true, auditoria: reg });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // 15. Gestión de Cuentas y Personal (Admin)
  if (ruta === "/api/usuarios" && metodo === "POST") {
    try {
      const body = await leerJson(req);
      const resUser = await guardarUsuario(body);
      broadcastEvent("usuario_actualizado", resUser);
      sendJson(res, body.id ? 200 : 201, { ok: true, user: resUser });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (ruta.startsWith("/api/usuarios/") && ruta.endsWith("/password") && metodo === "POST") {
    try {
      const parts = ruta.split("/");
      const id = parseInt(parts[3], 10);
      const body = await leerJson(req);
      const resPass = await cambiarPasswordUsuario({ id, ...body });
      broadcastEvent("usuario_actualizado", { id });
      sendJson(res, 200, resPass);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (ruta.startsWith("/api/usuarios/") && metodo === "DELETE") {
    try {
      const parts = ruta.split("/");
      const id = parseInt(parts[3], 10);
      const body = await leerJson(req).catch(() => ({}));
      const adminUser = url.searchParams.get("admin") || body.adminUser;
      const resDel = await eliminarUsuario({ id, adminUser });
      broadcastEvent("usuario_eliminado", resDel);
      sendJson(res, 200, resDel);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  return false;
}
