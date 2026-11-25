/**
 * Operación por sede · Anticuchería Cecis
 *
 * Sedes (crear, editar, activar/desactivar), disponibilidad de platos e insumos por sede,
 * código único de pedido, historial de pedidos, liberar mesa y resumen para el superadmin.
 */
import { pool, isPostgres, memState, SEDES_BASE, getEstado } from "./db.mjs";
import { fechaLima, inicioDiaLima, nombreActual } from "./contexto.mjs";

export class ErrorOperacion extends Error {
  constructor(mensaje, status = 400) { super(mensaje); this.status = status; }
}

const r2 = (n) => Math.round(Number(n) * 100) / 100;
const ESTADOS_SEDE = ["ACTIVO", "AGOTADO", "OCULTO"];

/* ─────────────────────────── Sedes ─────────────────────────── */

let cacheSedes = null;

export function sedesMemIniciales() {
  return SEDES_BASE.map(s => ({
    id: s.id, nombre: s.nombre, dir: s.dir, telefono: "", apertura: "16:00", cierre: "23:00",
    activa: true, codigo: s.id === 1 ? "SP" : "FE", serie: s.serie,
  }));
}

function zonasDe(mesas, sedeId) {
  const vistas = [];
  for (const m of mesas.filter(x => Number(x.sede) === Number(sedeId)).sort((a, b) => a.num - b.num)) {
    if (!vistas.includes(m.zona)) vistas.push(m.zona);
  }
  return vistas;
}

export async function listarSedes() {
  if (cacheSedes) return cacheSedes.map(s => ({ ...s, zonas: [...s.zonas] }));
  let lista;
  if (isPostgres) {
    const res = await pool.query(`
      SELECT s.id, s.nombre, s.direccion, s.telefono, s.codigo, s.activa,
             to_char(s.hora_apertura, 'HH24:MI') AS apertura, to_char(s.hora_cierre, 'HH24:MI') AS cierre,
             (SELECT serie FROM correlativo c WHERE c.sede_id = s.id AND c.tipo = 'BOLETA' LIMIT 1) AS serie
      FROM sede s ORDER BY s.id`);
    const mesas = (await pool.query("SELECT sede_id AS sede, numero AS num, zona FROM mesa WHERE activa = true")).rows
      .map(m => ({ sede: Number(m.sede), num: Number(m.num), zona: m.zona }));
    lista = res.rows.map(s => ({
      id: Number(s.id), nombre: s.nombre, dir: s.direccion, telefono: s.telefono || "", codigo: s.codigo,
      activa: s.activa, apertura: s.apertura, cierre: s.cierre, serie: s.serie || "", zonas: zonasDe(mesas, s.id),
    }));
  } else {
    if (!memState.sedes) memState.sedes = sedesMemIniciales();
    lista = memState.sedes.map(s => ({ ...s, zonas: zonasDe(memState.mesas, s.id) }));
  }
  cacheSedes = lista;
  return lista.map(s => ({ ...s, zonas: [...s.zonas] }));
}

export function olvidarSedes() {
  cacheSedes = null;
}

export async function sedeActiva(id) {
  const s = (await listarSedes()).find(x => x.id === Number(id));
  return Boolean(s && s.activa);
}

function texto(v, campo, { max = 120, obligatorio = false } = {}) {
  const s = String(v ?? "").trim();
  if (obligatorio && !s) throw new ErrorOperacion(`Dato inválido: ${campo} es obligatorio`);
  if (s.length > max) throw new ErrorOperacion(`Dato inválido: ${campo} admite hasta ${max} caracteres`);
  return s;
}

function hhmm(v, campo) {
  const s = String(v || "").trim();
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s)) throw new ErrorOperacion(`Dato inválido: ${campo} debe tener el formato HH:MM`);
  return s;
}

function datosSede(datos, base = {}) {
  const d = {
    nombre: texto(datos.nombre ?? base.nombre, "el nombre", { max: 60, obligatorio: true }),
    dir: texto(datos.dir ?? base.dir, "la dirección", { max: 160, obligatorio: true }),
    telefono: texto(datos.telefono ?? base.telefono, "el teléfono", { max: 20 }),
    apertura: hhmm(datos.apertura ?? base.apertura, "la hora de apertura"),
    cierre: hhmm(datos.cierre ?? base.cierre, "la hora de cierre"),
  };
  if (d.telefono && !/^[+0-9 ()-]{6,20}$/.test(d.telefono)) throw new ErrorOperacion("Dato inválido: el teléfono solo admite números, espacios, +, ( ) y -");
  return d;
}

async function auditarPlataforma(actor, accion, detalle, sede = null) {
  if (isPostgres) {
    await pool.query(
      "INSERT INTO auditoria (sede_id, usuario_id, usuario, accion, detalle, categoria) VALUES ($1, $2, $3, $4, $5, 'PLATAFORMA')",
      [sede, actor && actor.id ? actor.id : null, actor ? actor.nombre : "Sistema", accion, detalle]
    );
  } else {
    memState.auditoria.push({ id: memState.auditoria.length + 1, sede, usuarioId: actor ? actor.id : null, usuario: actor ? actor.nombre : "Sistema", accion, detalle, categoria: "PLATAFORMA", cuando: Date.now() });
  }
}

export async function editarSede(actor, id, datos) {
  const s = (await listarSedes()).find(x => x.id === Number(id));
  if (!s) throw new ErrorOperacion("Sede no encontrada", 404);
  const d = datosSede(datos, s);
  if (isPostgres) {
    await pool.query(
      "UPDATE sede SET nombre = $1, direccion = $2, telefono = $3, hora_apertura = $4, hora_cierre = $5 WHERE id = $6",
      [d.nombre, d.dir, d.telefono || null, d.apertura, d.cierre, s.id]
    );
  } else {
    Object.assign(memState.sedes.find(x => x.id === s.id), d);
  }
  olvidarSedes();
  await auditarPlataforma(actor, "Sede actualizada", `${s.nombre} → ${d.nombre} · ${d.dir} · ${d.apertura}–${d.cierre}`, s.id);
  return { ...s, ...d };
}

/**
 * Nueva sede con sus mesas, series de comprobantes y stock en cero.
 * zonas: [{ nombre: "Salón", mesas: 8 }, ...]
 */
export async function crearSede(actor, datos) {
  const d = datosSede(datos);
  const codigo = String(datos.codigo || "").trim().toUpperCase();
  if (!/^[A-Z]{2,4}$/.test(codigo)) throw new ErrorOperacion("Dato inválido: el código de la sede debe tener de 2 a 4 letras (se usa en el código de cada pedido)");
  const zonas = (Array.isArray(datos.zonas) ? datos.zonas : [])
    .map(z => ({ nombre: texto(z.nombre, "el nombre de la zona", { max: 30, obligatorio: true }), mesas: Number(z.mesas) }));
  if (!zonas.length) throw new ErrorOperacion("Dato inválido: indica al menos una zona con mesas");
  for (const z of zonas) {
    if (!Number.isInteger(z.mesas) || z.mesas < 1 || z.mesas > 60) throw new ErrorOperacion("Dato inválido: cada zona tiene entre 1 y 60 mesas");
  }
  const sedes = await listarSedes();
  if (sedes.some(s => s.codigo === codigo)) throw new ErrorOperacion("Ya existe una sede con ese código", 409);
  if (sedes.some(s => s.nombre.toLowerCase() === d.nombre.toLowerCase())) throw new ErrorOperacion("Ya existe una sede con ese nombre", 409);

  const numSerie = sedes.reduce((m, s) => Math.max(m, parseInt(String(s.serie).slice(1), 10) || 0), 0) + 1;
  const sufijo = String(numSerie).padStart(3, "0");
  let id;

  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT setval(pg_get_serial_sequence('sede', 'id'), COALESCE((SELECT MAX(id) FROM sede), 1))");
      await client.query("SELECT setval(pg_get_serial_sequence('mesa', 'id'), COALESCE((SELECT MAX(id) FROM mesa), 1))");
      const r = await client.query(
        "INSERT INTO sede (nombre, direccion, telefono, hora_apertura, hora_cierre, codigo) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        [d.nombre, d.dir, d.telefono || null, d.apertura, d.cierre, codigo]
      );
      id = Number(r.rows[0].id);
      let num = 1;
      for (const z of zonas) {
        for (let i = 0; i < z.mesas; i++) {
          await client.query("INSERT INTO mesa (sede_id, numero, capacidad, zona, orden) VALUES ($1, $2, 4, $3, $2)", [id, num, z.nombre]);
          num++;
        }
      }
      await client.query(
        `INSERT INTO correlativo (sede_id, tipo, serie, ultimo_numero) VALUES ($1, 'BOLETA', $2, 0), ($1, 'FACTURA', $3, 0), ($1, 'NOTA_INTERNA', $4, 0)`,
        [id, "B" + sufijo, "F" + sufijo, "N" + sufijo]
      );
      await client.query("INSERT INTO stock_insumo (insumo_id, sede_id, cantidad) SELECT id, $1, 0 FROM insumo ON CONFLICT DO NOTHING", [id]);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  } else {
    id = memState.sedes.reduce((m, s) => Math.max(m, s.id), 0) + 1;
    memState.sedes.push({ id, ...d, activa: true, codigo, serie: "B" + sufijo });
    let mid = memState.mesas.reduce((m, x) => Math.max(m, x.id), 0) + 1, num = 1;
    for (const z of zonas) for (let i = 0; i < z.mesas; i++) memState.mesas.push({ id: mid++, sede: id, num: num++, zona: z.nombre, cap: 4 });
    memState.correl[id] = 0;
    memState.jornada[id] = { id: null, abierta: false, inicial: 0, desde: Date.now(), hasta: Date.now() };
    for (const i of memState.insumos) i.stock[id] = 0;
  }
  olvidarSedes();
  const total = zonas.reduce((s, z) => s + z.mesas, 0);
  await auditarPlataforma(actor, "Sede creada", `${d.nombre} (${codigo}) · ${total} mesa(s) · serie B${sufijo}`, id);
  return (await listarSedes()).find(s => s.id === id);
}

/** Desactivar exige caja cerrada y ninguna cuenta abierta. El historial se conserva siempre. */
export async function cambiarEstadoSede(actor, id, activa) {
  const s = (await listarSedes()).find(x => x.id === Number(id));
  if (!s) throw new ErrorOperacion("Sede no encontrada", 404);
  if (s.activa === Boolean(activa)) return s;
  if (!activa) {
    const activas = (await listarSedes()).filter(x => x.activa);
    if (activas.length <= 1) throw new ErrorOperacion("Debe quedar al menos una sede activa", 409);
    if (await cajaAbiertaEn(s.id)) throw new ErrorOperacion(`Primero cierra la caja de ${s.nombre}`, 409);
    const abiertas = await cuentasAbiertasEn(s.id);
    if (abiertas > 0) throw new ErrorOperacion(`${s.nombre} tiene ${abiertas} cuenta(s) abierta(s). Ciérralas antes de desactivar la sede`, 409);
  }
  if (isPostgres) {
    await pool.query("UPDATE sede SET activa = $1 WHERE id = $2", [Boolean(activa), s.id]);
    if (!activa) {
      await pool.query(
        `UPDATE sesion_usuario SET revocada_en = now(), motivo_revocacion = 'Sede desactivada'
         WHERE revocada_en IS NULL AND usuario_id IN (SELECT u.id FROM usuario u JOIN rol r ON r.id = u.rol_id WHERE u.sede_id = $1 AND r.codigo <> 'SUPERADMIN')`,
        [s.id]
      );
    }
  } else {
    memState.sedes.find(x => x.id === s.id).activa = Boolean(activa);
  }
  olvidarSedes();
  await auditarPlataforma(actor, activa ? "Sede reactivada" : "Sede desactivada", `${s.nombre}${activa ? "" : " · su personal queda sin acceso hasta reactivarla"}`, s.id);
  return { ...s, activa: Boolean(activa) };
}

/* ─────────────────────────── Caja y cuentas ─────────────────────────── */

export const CAJA_CERRADA_PEDIDOS = "La caja de esta sede está cerrada. No se pueden tomar pedidos hasta que el administrador la abra.";
export const SEDE_INACTIVA = "Esta sede está desactivada.";

export async function cajaAbiertaEn(sede) {
  if (isPostgres) {
    const r = await pool.query("SELECT 1 FROM jornada_caja WHERE sede_id = $1 AND cerrada_en IS NULL LIMIT 1", [sede]);
    return r.rows.length > 0;
  }
  return Boolean(memState.jornada[sede] && memState.jornada[sede].abierta);
}

async function cuentasAbiertasEn(sede) {
  if (isPostgres) {
    const r = await pool.query("SELECT count(*)::int AS n FROM atencion WHERE sede_id = $1 AND estado IN ('ABIERTA','POR_COBRAR')", [sede]);
    return r.rows[0].n;
  }
  return memState.atenciones.filter(a => Number(a.sede) === Number(sede) && (a.estado === "ABIERTA" || a.estado === "POR_COBRAR")).length;
}

/** Para pedir: la sede debe estar activa y con la caja abierta. */
export async function exigirSedeOperativa(sede) {
  if (!(await sedeActiva(sede))) throw new ErrorOperacion(SEDE_INACTIVA, 409);
  if (!(await cajaAbiertaEn(sede))) throw new ErrorOperacion(CAJA_CERRADA_PEDIDOS, 409);
}

/* ─────────────────────────── ¿De qué sede es esto? ─────────────────────────── */

export async function sedeDeMesa(mesaId) {
  if (isPostgres) {
    const r = await pool.query("SELECT sede_id FROM mesa WHERE id = $1", [mesaId]);
    return r.rows[0] ? Number(r.rows[0].sede_id) : null;
  }
  const m = memState.mesas.find(x => Number(x.id) === Number(mesaId));
  return m ? Number(m.sede) : null;
}

export async function sedeDeAtencion(id) {
  if (isPostgres) {
    const r = await pool.query("SELECT sede_id FROM atencion WHERE id = $1", [id]);
    return r.rows[0] ? Number(r.rows[0].sede_id) : null;
  }
  const a = memState.atenciones.find(x => Number(x.id) === Number(id));
  return a ? Number(a.sede) : null;
}

/** Sedes de un grupo de ítems (normalmente una sola). */
export async function sedesDeItems(ids) {
  const lista = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Number.isInteger);
  if (!lista.length) return [];
  if (isPostgres) {
    const r = await pool.query(
      `SELECT DISTINCT a.sede_id FROM comanda_item i JOIN comanda c ON c.id = i.comanda_id JOIN atencion a ON a.id = c.atencion_id WHERE i.id = ANY($1::bigint[])`,
      [lista]
    );
    return r.rows.map(x => Number(x.sede_id));
  }
  const sedes = new Set();
  for (const a of memState.atenciones) for (const c of a.comandas) for (const i of c.items) if (lista.includes(Number(i.id))) sedes.add(Number(a.sede));
  return [...sedes];
}

export async function sedeDeNotificacion(id) {
  if (isPostgres) {
    const r = await pool.query("SELECT sede_id FROM notificacion WHERE id = $1", [id]);
    return r.rows[0] ? Number(r.rows[0].sede_id) : null;
  }
  const n = (memState.notificaciones || []).find(x => Number(x.id) === Number(id));
  return n ? Number(n.sede) : null;
}

/* ─────────────────────────── Platos e insumos por sede ─────────────────────────── */

export async function estadosProductoPorSede() {
  const mapa = {};
  if (isPostgres) {
    const r = await pool.query("SELECT producto_id, sede_id, estado FROM producto_sede");
    for (const f of r.rows) (mapa[Number(f.producto_id)] = mapa[Number(f.producto_id)] || {})[Number(f.sede_id)] = f.estado;
    return mapa;
  }
  for (const p of memState.productos) if (p.porSede) mapa[p.id] = { ...p.porSede };
  return mapa;
}

export async function estadoProductoEn(pid, sede) {
  return ((await estadosProductoPorSede())[Number(pid)] || {})[Number(sede)] || "ACTIVO";
}

/** Agotar, reactivar u ocultar un plato SOLO en una sede. */
export async function cambiarEstadoProductoSede({ id, sede, estado, usuario }) {
  if (!ESTADOS_SEDE.includes(estado)) throw new ErrorOperacion("Estado no válido para el producto");
  let nombre;
  if (isPostgres) {
    const p = await pool.query("SELECT nombre, estado FROM producto WHERE id = $1", [id]);
    if (!p.rows.length || p.rows[0].estado === "INACTIVO") return null;
    nombre = p.rows[0].nombre;
    await pool.query(
      `INSERT INTO producto_sede (producto_id, sede_id, estado, actualizado_en) VALUES ($1, $2, $3, now())
       ON CONFLICT (producto_id, sede_id) DO UPDATE SET estado = EXCLUDED.estado, actualizado_en = now()`,
      [id, sede, estado]
    );
  } else {
    const p = memState.productos.find(x => Number(x.id) === Number(id));
    if (!p || p.estado === "INACTIVO") return null;
    nombre = p.nombre;
    p.porSede = { ...(p.porSede || {}), [sede]: estado };
  }
  const accion = estado === "AGOTADO" ? "Producto agotado" : estado === "OCULTO" ? "Producto desactivado en la sede" : "Producto disponible";
  await registrarEnSede(sede, usuario, accion, nombre);
  return { id: Number(id), sede: Number(sede), estado, nombre };
}

export async function cambiarInsumoSede({ id, sede, activo, usuario }) {
  let nombre;
  if (isPostgres) {
    const r = await pool.query("SELECT nombre FROM insumo WHERE id = $1", [id]);
    if (!r.rows.length) throw new ErrorOperacion("Insumo no encontrado", 404);
    nombre = r.rows[0].nombre;
    await pool.query(
      `INSERT INTO stock_insumo (insumo_id, sede_id, cantidad, activo) VALUES ($1, $2, 0, $3)
       ON CONFLICT (insumo_id, sede_id) DO UPDATE SET activo = EXCLUDED.activo`,
      [id, sede, Boolean(activo)]
    );
  } else {
    const i = memState.insumos.find(x => Number(x.id) === Number(id));
    if (!i) throw new ErrorOperacion("Insumo no encontrado", 404);
    nombre = i.nombre;
    const lista = (i.inactivo || []).filter(x => Number(x) !== Number(sede));
    i.inactivo = activo ? lista : [...lista, Number(sede)];
  }
  await registrarEnSede(sede, usuario, activo ? "Insumo activado" : "Insumo desactivado", nombre);
  return { id: Number(id), sede: Number(sede), activo: Boolean(activo) };
}

async function registrarEnSede(sede, usuario, accion, detalle) {
  if (isPostgres) {
    await pool.query("INSERT INTO auditoria (sede_id, usuario, accion, detalle) VALUES ($1, $2, $3, $4)", [sede, usuario || nombreActual(), accion, detalle]);
  } else {
    memState.auditoria.push({ id: memState.auditoria.length + 1, sede: Number(sede), usuario: usuario || nombreActual(), accion, detalle, cuando: Date.now() });
  }
}

/* ─────────────────────────── Pedidos: validar líneas ─────────────────────────── */

/**
 * Revisa lo que manda la tablet antes de guardarlo. Los platos de carta toman nombre y precio
 * del servidor; los pedidos fuera de carta llevan el nombre y el precio que puso el mozo.
 */
export async function validarLineas(sede, lineas) {
  if (!Array.isArray(lineas) || !lineas.length) throw new ErrorOperacion("Dato inválido: el pedido está vacío");
  if (lineas.length > 40) throw new ErrorOperacion("Dato inválido: demasiadas líneas en un solo pedido");
  const estados = await estadosProductoPorSede();
  const productos = isPostgres
    ? (await pool.query("SELECT id, nombre, estado FROM producto")).rows.map(p => ({ id: Number(p.id), nombre: p.nombre, estado: p.estado }))
    : memState.productos;
  return lineas.map(l => {
    const cant = Number(l.cant);
    if (!Number.isInteger(cant) || cant < 1 || cant > 50) throw new ErrorOperacion("Dato inválido: la cantidad debe ser un número entre 1 y 50");
    const obs = l.obs ? texto(l.obs, "la nota para cocina", { max: 120 }) : null;
    if (l.pid) {
      const p = productos.find(x => Number(x.id) === Number(l.pid));
      if (!p || p.estado === "INACTIVO") throw new ErrorOperacion("Dato inválido: uno de los platos ya no está en la carta");
      const est = (estados[p.id] || {})[sede] || "ACTIVO";
      if (est !== "ACTIVO") throw new ErrorOperacion(`${p.nombre} no está disponible en esta sede`, 409);
      return { pid: Number(p.id), cant, obs };
    }
    const nombre = texto(l.libre, "el pedido fuera de carta", { max: 60, obligatorio: true });
    let precio = null;
    if (l.precio !== undefined && l.precio !== null && l.precio !== "") {
      precio = Number(l.precio);
      if (!Number.isFinite(precio) || precio <= 0 || precio > 9999) throw new ErrorOperacion("Dato inválido: el precio del pedido fuera de carta debe ser mayor a 0");
      precio = r2(precio);
    }
    return { pid: null, libre: nombre, nombre, precio, precioDef: precio !== null, cant, obs };
  });
}

/* ─────────────────────────── Liberar mesa (mozo) ─────────────────────────── */

export async function liberarMesa({ atencionId, usuario }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const a = await client.query("SELECT id, mesa_id, estado, codigo FROM atencion WHERE id = $1 FOR UPDATE", [atencionId]);
      if (!a.rows.length) throw new ErrorOperacion("Cuenta no encontrada", 404);
      if (!["ABIERTA", "POR_COBRAR"].includes(a.rows[0].estado)) throw new ErrorOperacion("La mesa ya está libre", 409);
      const vivos = await client.query(
        "SELECT count(*)::int AS n FROM comanda c JOIN comanda_item i ON i.comanda_id = c.id WHERE c.atencion_id = $1 AND i.estado <> 'ANULADO'",
        [atencionId]
      );
      if (vivos.rows[0].n > 0) throw new ErrorOperacion("La mesa tiene pedidos. Solo se libera una mesa sin pedidos (o con todo cancelado)", 409);
      await client.query("UPDATE atencion SET estado = 'ANULADA', cerrada_en = now() WHERE id = $1", [atencionId]);
      await client.query("COMMIT");
      await registrarEnSede(await sedeDeAtencion(atencionId), usuario, "Mesa liberada", `Pedido ${a.rows[0].codigo || "#" + atencionId} sin consumo`);
      return { ok: true, mesaId: Number(a.rows[0].mesa_id) };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  const a = memState.atenciones.find(x => Number(x.id) === Number(atencionId));
  if (!a) throw new ErrorOperacion("Cuenta no encontrada", 404);
  if (!["ABIERTA", "POR_COBRAR"].includes(a.estado)) throw new ErrorOperacion("La mesa ya está libre", 409);
  if (a.comandas.some(c => c.items.some(i => i.estado !== "ANULADO"))) {
    throw new ErrorOperacion("La mesa tiene pedidos. Solo se libera una mesa sin pedidos (o con todo cancelado)", 409);
  }
  a.estado = "ANULADA";
  a.cerradaEn = Date.now();
  await registrarEnSede(a.sede, usuario, "Mesa liberada", `Pedido ${a.codigo || "#" + a.id} sin consumo`);
  return { ok: true, mesaId: a.mesaId };
}

/* ─────────────────────────── Código de pedido ─────────────────────────── */

/** Código para el modo local: SP-261124-0007 (sede, fecha de Lima, correlativo del día). */
export function codigoPedidoMem(sede, ts = Date.now()) {
  const s = (memState.sedes || sedesMemIniciales()).find(x => Number(x.id) === Number(sede));
  const f = fechaLima(ts);
  memState.correlPedido = memState.correlPedido || {};
  const k = `${sede}|${f}`;
  memState.correlPedido[k] = (memState.correlPedido[k] || 0) + 1;
  return `${s ? s.codigo : "SD"}-${f.slice(2).replace(/-/g, "")}-${String(memState.correlPedido[k]).padStart(4, "0")}`;
}

/* ─────────────────────────── Historial de pedidos ─────────────────────────── */

function rangoFechas(desde, hasta) {
  const hoy = fechaLima();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(desde || "")) ? desde : hoy;
  const h = /^\d{4}-\d{2}-\d{2}$/.test(String(hasta || "")) ? hasta : d;
  const ini = inicioDiaLima(d), fin = inicioDiaLima(h) + 86400000;
  if (!Number.isFinite(ini) || !Number.isFinite(fin) || fin <= ini) throw new ErrorOperacion("Rango de fechas no válido");
  if (fin - ini > 366 * 86400000) throw new ErrorOperacion("El rango máximo es de un año");
  return { ini, fin };
}

export const LIMITE_PEDIDOS = 500;
const ESTADOS_PEDIDO = ["ABIERTA", "POR_COBRAR", "CERRADA", "ANULADA"];

/**
 * Pedidos de una sede en un rango de fechas (hora de Lima). q busca por código, mesa,
 * cliente de llevar, mozo o plato.
 */
export async function listarPedidos({ sede, desde, hasta, q, estado, mozo }) {
  const { ini, fin } = rangoFechas(desde, hasta);
  const texto = String(q || "").trim().toLowerCase().slice(0, 60);
  const est = ESTADOS_PEDIDO.includes(estado) ? estado : null;
  const mz = Number(mozo) || null;
  let filas;
  if (isPostgres) {
    const params = [sede, ini, fin];
    let filtro = "";
    if (est) { params.push(est); filtro += ` AND a.estado = $${params.length}`; }
    if (mz) { params.push(mz); filtro += ` AND a.mozo_id = $${params.length}`; }
    if (texto) {
      params.push("%" + texto + "%");
      const p = `$${params.length}`;
      filtro += ` AND (lower(a.codigo) LIKE ${p} OR lower(coalesce(a.nombre_referencia,'')) LIKE ${p}
                 OR ('mesa ' || m.numero::text) LIKE ${p} OR lower(u.nombres) LIKE ${p}
                 OR EXISTS (SELECT 1 FROM comanda c2 JOIN comanda_item i2 ON i2.comanda_id = c2.id
                            WHERE c2.atencion_id = a.id AND lower(i2.nombre_snapshot) LIKE ${p}))`;
    }
    const r = await pool.query(`
      SELECT a.id, a.codigo, a.sede_id, a.estado, a.nombre_referencia, a.comensales, m.numero AS mesa,
             u.nombres AS mozo, a.mozo_id,
             EXTRACT(EPOCH FROM a.abierta_en)*1000 AS abierta, EXTRACT(EPOCH FROM a.cerrada_en)*1000 AS cerrada,
             (SELECT count(*) FROM comanda c WHERE c.atencion_id = a.id) AS rondas,
             (SELECT coalesce(sum(i.cantidad), 0) FROM comanda c JOIN comanda_item i ON i.comanda_id = c.id
               WHERE c.atencion_id = a.id AND i.estado <> 'ANULADO') AS items,
             (SELECT coalesce(sum(i.cantidad * coalesce(i.precio_unitario, 0)), 0) FROM comanda c JOIN comanda_item i ON i.comanda_id = c.id
               WHERE c.atencion_id = a.id AND i.estado <> 'ANULADO') AS total,
             cp.tipo AS cp_tipo, cp.serie AS cp_serie, cp.numero AS cp_numero, cp.total AS cp_total, cp.pagos AS cp_pagos
      FROM atencion a
      LEFT JOIN mesa m ON m.id = a.mesa_id
      LEFT JOIN usuario u ON u.id = a.mozo_id
      LEFT JOIN LATERAL (SELECT tipo, serie, numero, total, pagos FROM comprobante WHERE atencion_id = a.id ORDER BY id DESC LIMIT 1) cp ON true
      WHERE a.sede_id = $1 AND a.abierta_en >= to_timestamp($2 / 1000.0) AND a.abierta_en < to_timestamp($3 / 1000.0)${filtro}
      ORDER BY a.abierta_en DESC, a.id DESC
      LIMIT ${LIMITE_PEDIDOS + 1}`, params);
    filas = r.rows.map(f => ({
      id: Number(f.id), codigo: f.codigo, sede: Number(f.sede_id), estado: f.estado,
      destino: f.mesa ? "Mesa " + String(f.mesa).padStart(2, "0") : "Llevar · " + (f.nombre_referencia || ""),
      mesa: f.mesa ? Number(f.mesa) : null, nombreRef: f.nombre_referencia, comensales: f.comensales,
      mozo: f.mozo || "—", mozoId: f.mozo_id ? Number(f.mozo_id) : null,
      abiertaEn: Number(f.abierta), cerradaEn: f.cerrada ? Number(f.cerrada) : null,
      rondas: Number(f.rondas), items: Number(f.items), total: r2(f.cp_total != null ? f.cp_total : f.total),
      comprobante: f.cp_serie ? { tipo: f.cp_tipo, numero: `${f.cp_serie}-${String(f.cp_numero).padStart(6, "0")}`,
        metodos: (f.cp_pagos || []).map(p => p.metodo) } : null,
    }));
  } else {
    const mesas = Object.fromEntries(memState.mesas.map(m => [m.id, m]));
    const usuarios = Object.fromEntries(memState.usuarios.map(u => [u.id, u]));
    filas = memState.atenciones
      .filter(a => Number(a.sede) === Number(sede) && a.abiertaEn >= ini && a.abiertaEn < fin)
      .filter(a => !est || a.estado === est)
      .filter(a => !mz || Number(a.mozoId) === mz)
      .map(a => {
        const vivos = a.comandas.flatMap(c => c.items).filter(i => i.estado !== "ANULADO");
        const cp = memState.comprobantes.filter(c => Number(c.atencionId) === Number(a.id)).slice(-1)[0];
        const m = mesas[a.mesaId];
        return {
          id: a.id, codigo: a.codigo, sede: a.sede, estado: a.estado,
          destino: m ? "Mesa " + String(m.num).padStart(2, "0") : "Llevar · " + (a.nombreRef || ""),
          mesa: m ? m.num : null, nombreRef: a.nombreRef, comensales: a.comensales,
          mozo: usuarios[a.mozoId] ? (usuarios[a.mozoId].nombres || usuarios[a.mozoId].nombre) : "—", mozoId: a.mozoId,
          abiertaEn: a.abiertaEn, cerradaEn: a.cerradaEn, rondas: a.comandas.length,
          items: vivos.reduce((s, i) => s + i.cant, 0),
          total: r2(cp ? cp.total : vivos.reduce((s, i) => s + (i.precio || 0) * i.cant, 0)),
          comprobante: cp ? { tipo: cp.tipo, numero: `${cp.serie}-${String(cp.numero).padStart(6, "0")}`, metodos: (cp.pagos || []).map(p => p.metodo) } : null,
          _platos: vivos.map(i => i.nombre.toLowerCase()).join(" "),
        };
      })
      .filter(f => !texto || `${f.codigo} ${f.destino} ${f.mozo} ${f._platos}`.toLowerCase().includes(texto))
      .sort((x, y) => y.abiertaEn - x.abiertaEn || y.id - x.id)
      .slice(0, LIMITE_PEDIDOS + 1)
      .map(({ _platos, ...f }) => f);
  }
  const hayMas = filas.length > LIMITE_PEDIDOS;
  filas = filas.slice(0, LIMITE_PEDIDOS);
  const cobrados = filas.filter(f => f.estado === "CERRADA");
  return {
    pedidos: filas, hayMas,
    resumen: {
      pedidos: filas.length, cobrados: cobrados.length,
      anulados: filas.filter(f => f.estado === "ANULADA").length,
      abiertos: filas.filter(f => f.estado === "ABIERTA" || f.estado === "POR_COBRAR").length,
      vendido: r2(cobrados.reduce((s, f) => s + f.total, 0)),
    },
  };
}

/** Detalle de un pedido: rondas e ítems con su estado. */
export async function detallePedido({ id, sede }) {
  if (isPostgres) {
    const a = await pool.query("SELECT id, sede_id FROM atencion WHERE id = $1", [id]);
    if (!a.rows.length || Number(a.rows[0].sede_id) !== Number(sede)) throw new ErrorOperacion("Pedido no encontrado", 404);
    const r = await pool.query(`
      SELECT c.numero AS ronda, EXTRACT(EPOCH FROM c.creado_en)*1000 AS hora, u.nombres AS mozo,
             i.nombre_snapshot AS nombre, i.cantidad AS cant, i.precio_unitario AS precio, i.precio_definido AS def,
             i.estado, i.observacion AS obs, i.motivo_anulacion AS motivo
      FROM comanda c LEFT JOIN usuario u ON u.id = c.usuario_id JOIN comanda_item i ON i.comanda_id = c.id
      WHERE c.atencion_id = $1 ORDER BY c.numero, i.id`, [id]);
    const rondas = [];
    for (const f of r.rows) {
      let g = rondas.find(x => x.n === Number(f.ronda));
      if (!g) { g = { n: Number(f.ronda), hora: Number(f.hora), mozo: f.mozo || "—", items: [] }; rondas.push(g); }
      g.items.push({ nombre: f.nombre, cant: Number(f.cant), precio: f.precio === null ? null : Number(f.precio), precioDef: f.def, estado: f.estado, obs: f.obs, motivo: f.motivo });
    }
    return { rondas };
  }
  const a = memState.atenciones.find(x => Number(x.id) === Number(id));
  if (!a || Number(a.sede) !== Number(sede)) throw new ErrorOperacion("Pedido no encontrado", 404);
  const usuarios = Object.fromEntries(memState.usuarios.map(u => [u.id, u]));
  return {
    rondas: a.comandas.map(c => ({
      n: c.n, hora: c.creadaEn, mozo: usuarios[c.usuarioId] ? (usuarios[c.usuarioId].nombres || usuarios[c.usuarioId].nombre) : "—",
      items: c.items.map(i => ({ nombre: i.nombre, cant: i.cant, precio: i.precio, precioDef: i.precioDef, estado: i.estado, obs: i.obs, motivo: i.motivo || null })),
    })),
  };
}

/* ─────────────────────────── Resumen para el superadmin ─────────────────────────── */

async function ventasDeHoy(jornada = {}) {
  const ini = Math.min(inicioDiaLima(fechaLima()), ...Object.values(jornada).filter(j => j && j.abierta).map(j => Number(j.desde)));
  const porSede = {};
  const lineas = {};
  if (isPostgres) {
    const r = await pool.query(
      `SELECT sede_id, total, pagos, detalles, EXTRACT(EPOCH FROM emitido_en)*1000 AS emitido FROM comprobante WHERE emitido_en >= to_timestamp($1 / 1000.0) AND estado = 'EMITIDO'`, [ini]);
    for (const c of r.rows) {
      const s = Number(c.sede_id);
      if (Number(c.emitido) < desdeSede(jornada, s)) continue;
      const v = porSede[s] = porSede[s] || { total: 0, comprobantes: 0, metodos: {} };
      v.total += Number(c.total); v.comprobantes++;
      for (const p of c.pagos || []) v.metodos[p.metodo] = (v.metodos[p.metodo] || 0) + Number(p.monto);
      for (const l of c.detalles || []) ((lineas[s] = lineas[s] || {})[l.nombre] = ((lineas[s] || {})[l.nombre] || 0) + Number(l.cant));
    }
  } else {
    for (const c of memState.comprobantes.filter(x => x.emitidoEn >= ini)) {
      const s = Number(c.sede);
      if (Number(c.emitidoEn) < desdeSede(jornada, s)) continue;
      const v = porSede[s] = porSede[s] || { total: 0, comprobantes: 0, metodos: {} };
      v.total += Number(c.total); v.comprobantes++;
      for (const p of c.pagos || []) v.metodos[p.metodo] = (v.metodos[p.metodo] || 0) + Number(p.monto);
      for (const l of c.lineas || []) ((lineas[s] = lineas[s] || {})[l.nombre] = ((lineas[s] || {})[l.nombre] || 0) + Number(l.cant));
    }
  }
  return { porSede, lineas };
}

/* Ventas "de hoy": desde que se abrió la caja de la sede o, si está cerrada, desde las 00:00 de Lima. */
function desdeSede(jornada, sede) {
  const j = jornada[sede];
  return j && j.abierta ? Number(j.desde) : inicioDiaLima(fechaLima());
}

/** Lo que pasa ahora en cada sede, de solo lectura. */
export async function resumenOperacion() {
  const [estado, sedes, estados] = await Promise.all([getEstado(), listarSedes(), estadosProductoPorSede()]);
  const ventas = await ventasDeHoy(estado.jornada || {});
  const usuarios = Object.fromEntries((estado.usuarios || []).map(u => [u.id, u]));
  const mesasPorId = Object.fromEntries((estado.mesas || []).map(m => [m.id, m]));
  return sedes.map(s => {
    const abiertas = (estado.atenciones || []).filter(a => Number(a.sede) === s.id);
    const items = abiertas.flatMap(a => a.comandas.flatMap(c => c.items)).filter(i => i.estado !== "ANULADO");
    const j = (estado.jornada || {})[s.id] || {};
    const v = ventas.porSede[s.id] || { total: 0, comprobantes: 0, metodos: {} };
    const top = Object.entries(ventas.lineas[s.id] || {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([nombre, cant]) => ({ nombre, cant }));
    const bajos = (estado.insumos || []).filter(i => !(i.inactivo || []).includes(s.id) && Number((i.stock || {})[s.id] || 0) <= Number(i.minimo));
    const agotados = (estado.productos || []).filter(p => p.estado !== "INACTIVO" && ((estados[p.id] || {})[s.id] === "AGOTADO")).map(p => p.nombre);
    return {
      sede: { id: s.id, nombre: s.nombre, dir: s.dir, activa: s.activa, codigo: s.codigo },
      caja: { abierta: Boolean(j.abierta), desde: j.desde || null, inicial: Number(j.inicial || 0) },
      ventas: { total: r2(v.total), comprobantes: v.comprobantes, ticket: v.comprobantes ? r2(v.total / v.comprobantes) : 0, metodos: v.metodos },
      mesas: { total: (estado.mesas || []).filter(m => Number(m.sede) === s.id).length, ocupadas: abiertas.filter(a => a.mesaId).length },
      cocina: {
        pendientes: items.filter(i => i.estado === "PENDIENTE").reduce((n, i) => n + i.cant, 0),
        enPreparacion: items.filter(i => i.estado === "EN_PREPARACION").reduce((n, i) => n + i.cant, 0),
        listos: items.filter(i => i.estado === "LISTO").reduce((n, i) => n + i.cant, 0),
      },
      cuentas: abiertas.map(a => {
        const vivos = a.comandas.flatMap(c => c.items).filter(i => i.estado !== "ANULADO");
        const m = mesasPorId[a.mesaId];
        return {
          codigo: a.codigo, destino: m ? "Mesa " + String(m.num).padStart(2, "0") : "Llevar · " + (a.nombreRef || ""),
          mozo: usuarios[a.mozoId] ? usuarios[a.mozoId].nombre : "—", desde: a.abiertaEn, estado: a.estado,
          total: r2(vivos.reduce((t, i) => t + (i.precio || 0) * i.cant, 0)), items: vivos.reduce((t, i) => t + i.cant, 0),
        };
      }).sort((a, b) => a.desde - b.desde),
      top, agotados, insumosBajos: bajos.map(i => i.nombre),
    };
  });
}

/* ─────────────────────────── Comprobantes por rango (reportes) ─────────────────────────── */

export async function listarComprobantes({ sede, desde, hasta }) {
  const { ini, fin } = rangoFechas(desde, hasta);
  if (isPostgres) {
    const r = await pool.query(`
      SELECT c.id, c.sede_id, c.atencion_id, c.tipo, c.serie, c.numero, c.cliente_nombre, c.cliente_tipo_doc, c.cliente_doc,
             c.base_imponible, c.igv, c.total, EXTRACT(EPOCH FROM c.emitido_en)*1000 AS emitido, c.detalles, c.pagos,
             a.codigo, m.numero AS mesa, a.nombre_referencia, u.nombres AS mozo
      FROM comprobante c
      LEFT JOIN atencion a ON a.id = c.atencion_id
      LEFT JOIN mesa m ON m.id = a.mesa_id
      LEFT JOIN usuario u ON u.id = a.mozo_id
      WHERE c.sede_id = $1 AND c.emitido_en >= to_timestamp($2 / 1000.0) AND c.emitido_en < to_timestamp($3 / 1000.0)
      ORDER BY c.emitido_en ASC, c.id ASC LIMIT 5000`, [sede, ini, fin]);
    return r.rows.map(c => ({
      id: Number(c.id), sede: Number(c.sede_id), atencionId: c.atencion_id ? Number(c.atencion_id) : null, tipo: c.tipo,
      serie: c.serie, numero: Number(c.numero),
      cliente: c.cliente_nombre ? { nombre: c.cliente_nombre, tipo: c.cliente_tipo_doc, num: c.cliente_doc } : null,
      base: Number(c.base_imponible), igv: Number(c.igv), total: Number(c.total), emitidoEn: Number(c.emitido),
      lineas: c.detalles || [], pagos: c.pagos || [], pedido: c.codigo || null,
      destino: c.mesa ? "Mesa " + String(c.mesa).padStart(2, "0") : (c.nombre_referencia ? "Llevar · " + c.nombre_referencia : null),
      mozo: c.mozo || null,
    }));
  }
  const ats = Object.fromEntries(memState.atenciones.map(a => [a.id, a]));
  const mesas = Object.fromEntries(memState.mesas.map(m => [m.id, m]));
  const usuarios = Object.fromEntries(memState.usuarios.map(u => [u.id, u]));
  return memState.comprobantes
    .filter(c => Number(c.sede) === Number(sede) && c.emitidoEn >= ini && c.emitidoEn < fin)
    .sort((a, b) => a.emitidoEn - b.emitidoEn)
    .map(c => {
      const a = ats[c.atencionId];
      const m = a && mesas[a.mesaId];
      const u = a && usuarios[a.mozoId];
      return { ...c, pedido: a ? a.codigo : null, destino: m ? "Mesa " + String(m.num).padStart(2, "0") : (a && a.nombreRef ? "Llevar · " + a.nombreRef : null), mozo: u ? (u.nombres || u.nombre) : null };
    });
}
