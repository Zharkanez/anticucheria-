/**
 * Historial de operación · Anticuchería Cecis
 *
 * Genera semanas de servicio con pedidos, cobros y cierres de caja coherentes entre sí
 * (horario 16:00–23:00, hora de Lima) y deja la jornada de hoy abierta con mesas en curso.
 * Se usa en el modo local y, en PostgreSQL, en bases nuevas fuera de producción
 * (o en producción con SEMBRAR_HISTORIAL=1).
 */
import { fechaLima, inicioDiaLima } from "./contexto.mjs";

const MIN = 60000;
const DIA = 86400000;

/* Generador pseudoaleatorio con semilla: el mismo día produce siempre los mismos datos. */
function azar(semilla) {
  let s = semilla >>> 0 || 1;
  const f = () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  f.entre = (a, b) => a + Math.floor(f() * (b - a + 1));
  f.uno = (lista) => lista[Math.floor(f() * lista.length)];
  f.peso = (pares) => {
    const total = pares.reduce((t, p) => t + p[1], 0);
    let x = f() * total;
    for (const [v, w] of pares) { x -= w; if (x <= 0) return v; }
    return pares[pares.length - 1][0];
  };
  return f;
}

const r2 = (n) => Math.round(Number(n) * 100) / 100;

const POPULARIDAD = { 1: 30, 2: 14, 3: 10, 4: 6, 5: 9, 6: 9, 7: 4, 8: 4, 9: 3, 10: 10, 11: 8, 12: 5, 13: 4, 17: 6, 18: 7 };
const BEBIDAS = [[14, 6], [15, 3], [16, 5]];
const NOMBRES_LLEVAR = ["Jorge", "María", "Kevin", "Rosa", "Pedro", "Lucía", "Miguel", "Carmen", "Diego", "Sofía", "Raúl", "Patricia", "Óscar", "Elena", "Martín", "Gabriela"];
const CLIENTES_DNI = [["Juan Pérez Quispe", "45871236"], ["Milagros Ríos Salas", "70412598"], ["Luis Alberto Torres", "41236987"],
  ["Ana Lucía Gamarra", "72569841"], ["Ricardo Huamán León", "46985321"], ["Gloria Chávez Rojas", "09874563"]];
const CLIENTES_RUC = [["Transportes Chalaco S.A.C.", "20512345671"], ["Inversiones La Punta E.I.R.L.", "20601234567"],
  ["Servicios Portuarios del Callao S.A.", "20100987654"], ["Constructora Bellavista S.R.L.", "20498765432"]];
const FUERA_CARTA = [["Rachi con mollejitas", 26], ["Porción extra de ají", 3], ["Anticucho de pescado", 20], ["Choclo con queso", 9]];
const MOTIVOS_ANULACION = ["Cliente cambió de opinión", "Se acabó en cocina", "Pedido duplicado"];

/**
 * @param {object} p
 *  sedes: [{ id, codigo, serie }]
 *  mesas: [{ id, sede, num }]
 *  productos: [{ id, nombre, precio, est }]
 *  personal: { [sedeId]: { mozos: [{id, nombre}], admin: {id, nombre} | null } }
 */
export function generarHistorial({ sedes, mesas, productos, personal, dias = 35, ahora = Date.now() }) {
  const prod = Object.fromEntries(productos.filter(p => p.precio).map(p => [p.id, p]));
  const platos = Object.entries(POPULARIDAD).filter(([id]) => prod[id]).map(([id, w]) => [Number(id), w]);
  const bebidas = BEBIDAS.filter(([id]) => prod[id]);
  const inicioVivo = ahora - 150 * MIN;

  const atenciones = [];
  const comprobantes = [];
  const cierres = [];
  const jornadasHoy = {};
  const correl = {};
  const correlFactura = {};

  for (const sede of sedes) {
    const R = azar(sede.id * 7919 + Math.floor(ahora / DIA));
    const mozos = (personal[sede.id] && personal[sede.id].mozos.length) ? personal[sede.id].mozos : [{ id: null, nombre: "—" }];
    const admin = (personal[sede.id] && personal[sede.id].admin) || { id: null, nombre: "Administración" };
    const mesasSede = mesas.filter(m => Number(m.sede) === Number(sede.id));
    const base = sede.id === 1 ? 20 : 13;
    correl[sede.id] = 0;
    correlFactura[sede.id] = 0;

    const ventanas = [];
    for (let d = dias; d >= 0; d--) {
      const fecha = fechaLima(ahora - d * DIA);
      const ini = inicioDiaLima(fecha) + 16 * 60 * MIN;
      let fin = inicioDiaLima(fecha) + 23 * 60 * MIN;
      if (fin > inicioVivo - 20 * MIN) fin = inicioVivo - 20 * MIN;
      if (fin - ini < 90 * MIN) continue;
      ventanas.push({ fecha, ini, fin, completa: fin === inicioDiaLima(fecha) + 23 * 60 * MIN });
    }
    ventanas.push({ fecha: fechaLima(inicioVivo), ini: inicioVivo, fin: ahora, vivo: true });

    for (const v of ventanas) {
      const dow = new Date(v.ini - 5 * 60 * MIN).getUTCDay();
      const factor = dow === 5 || dow === 6 ? 1.45 : dow === 0 ? 1.3 : dow === 1 ? 0.75 : 1;
      const largo = (v.fin - v.ini) / (7 * 60 * MIN);
      const n = Math.max(v.vivo ? 6 : 3, Math.round((base + R.entre(-3, 3)) * factor * Math.min(1, largo)));
      const ocupadaHasta = {};
      const deVentana = [];
      const inicialCaja = sede.id === 1 ? 200 : 150;

      for (let k = 0; k < n; k++) {
        const vivoAbierto = v.vivo && k >= n - R.entre(3, 5);
        const abierta = vivoAbierto
          ? ahora - R.entre(4, 55) * MIN
          : v.ini + Math.floor(R() * Math.max(1, (v.fin - v.ini) - 40 * MIN));
        const llevar = R() < 0.14;
        let mesa = null;
        if (!llevar) {
          const libres = mesasSede.filter(m => !(ocupadaHasta[m.id] > abierta));
          if (!libres.length) continue;
          mesa = R.uno(libres);
        }
        const mozo = R.uno(mozos);
        const sinConsumo = !vivoAbierto && !llevar && R() < 0.03;
        const at = {
          sede: sede.id, mesaId: mesa ? mesa.id : null, nombreRef: llevar ? R.uno(NOMBRES_LLEVAR) : null,
          mozoId: mozo.id, mozoNombre: mozo.nombre, comensales: llevar ? null : R.entre(1, 6),
          abiertaEn: abierta, cerradaEn: null, estado: "ABIERTA", comandas: [],
        };
        if (sinConsumo) {
          at.estado = "ANULADA";
          at.cerradaEn = abierta + 20 * MIN;
          if (mesa) ocupadaHasta[mesa.id] = at.cerradaEn;
          deVentana.push(at);
          continue;
        }
        const rondas = vivoAbierto ? R.entre(1, 2) : R.peso([[1, 5], [2, 4], [3, 1]]);
        let t = abierta + R.entre(2, 6) * MIN;
        for (let rn = 1; rn <= rondas; rn++) {
          const items = [];
          const nPlatos = Math.max(1, Math.round((at.comensales || 2) / 2) + R.entre(-1, 1));
          for (let x = 0; x < nPlatos; x++) {
            const pid = R.peso(platos);
            const ya = items.find(i => i.productoId === pid);
            if (ya) ya.cant++; else items.push(itemDe(prod[pid], 1));
          }
          if (rn === 1 || R() < 0.4) {
            const b = R.peso(bebidas);
            items.push(itemDe(prod[b], Math.max(1, Math.round((at.comensales || 2) / 2))));
          }
          if (R() < 0.04) {
            const [nombre, precio] = R.uno(FUERA_CARTA);
            items.push({ productoId: null, libre: nombre, nombre, precio, precioDef: true, cant: 1, est: "PARRILLA", obs: "Consultar precio con administración" });
          }
          if (R() < 0.15) items[0].obs = R.uno(["Sin ají", "Poco ají", "Bien cocido", "Sin cebolla", "Para llevar"]);
          for (const it of items) {
            it.creadoEn = t;
            const espera = it.est === "BARRA" ? 0 : R.entre(9, 22) * MIN;
            if (vivoAbierto) {
              const pasado = ahora - t;
              if (it.est === "BARRA") { it.estado = pasado > 3 * MIN ? "ENTREGADO" : "LISTO"; it.listoEn = t; it.entregadoEn = it.estado === "ENTREGADO" ? t + 2 * MIN : null; }
              else if (pasado > espera + 3 * MIN) { it.estado = "ENTREGADO"; it.iniciadoEn = t + 2 * MIN; it.listoEn = t + espera; it.entregadoEn = t + espera + 2 * MIN; }
              else if (pasado > espera) { it.estado = "LISTO"; it.iniciadoEn = t + 2 * MIN; it.listoEn = t + espera; }
              else if (pasado > 3 * MIN) { it.estado = "EN_PREPARACION"; it.iniciadoEn = t + 2 * MIN; }
              else it.estado = "PENDIENTE";
            } else if (R() < 0.03) {
              it.estado = "ANULADO"; it.anuladoEn = t + 3 * MIN; it.motivo = R.uno(MOTIVOS_ANULACION);
            } else {
              it.estado = "ENTREGADO";
              it.iniciadoEn = it.est === "BARRA" ? null : t + 2 * MIN;
              it.listoEn = t + espera;
              it.entregadoEn = t + espera + 2 * MIN;
            }
          }
          at.comandas.push({ n: rn, usuarioId: mozo.id, creadaEn: t, items });
          t += R.entre(18, 35) * MIN;
          if (vivoAbierto && t > ahora - 2 * MIN) break;
        }
        if (vivoAbierto) {
          at.estado = R() < 0.25 ? "POR_COBRAR" : "ABIERTA";
          if (mesa) ocupadaHasta[mesa.id] = Infinity;
          deVentana.push(at);
          continue;
        }
        const ultimo = Math.max(...at.comandas.flatMap(c => c.items.map(i => i.entregadoEn || i.anuladoEn || i.creadoEn)));
        at.cerradaEn = Math.min(ultimo + R.entre(8, 25) * MIN, v.vivo ? ahora - MIN : v.fin + 25 * MIN);
        at.estado = "CERRADA";
        if (mesa) ocupadaHasta[mesa.id] = at.cerradaEn;
        deVentana.push(at);
      }

      deVentana.sort((a, b) => a.abiertaEn - b.abiertaEn);
      const cpsVentana = [];
      for (const at of deVentana) {
        atenciones.push(at);
        if (at.estado !== "CERRADA") continue;
        const lineas = at.comandas.flatMap(c => c.items).filter(i => i.estado !== "ANULADO")
          .map(i => ({ nombre: i.nombre, cant: i.cant, precio: i.precio, importe: r2(i.precio * i.cant) }));
        const total = r2(lineas.reduce((s, l) => s + l.importe, 0));
        if (!total) { at.estado = "ANULADA"; continue; }
        const factura = R() < 0.07;
        const conDni = !factura && R() < 0.18;
        const tipo = factura ? "FACTURA" : "BOLETA";
        const numero = factura ? ++correlFactura[sede.id] : ++correl[sede.id];
        const metodo = R.peso([["Efectivo", 48], ["Yape", 30], ["Tarjeta", 16], ["Mixto", 6]]);
        let pagos;
        if (metodo === "Mixto") {
          const ef = Math.min(total - 1, r2(Math.round(total * 0.5)));
          pagos = [{ metodo: "Efectivo", monto: ef }, { metodo: "Yape", monto: r2(total - ef) }];
        } else pagos = [{ metodo, monto: total }];
        const cliente = factura ? (([n, d]) => ({ nombre: n, tipo: "RUC", num: d }))(R.uno(CLIENTES_RUC))
          : conDni ? (([n, d]) => ({ nombre: n, tipo: "DNI", num: d }))(R.uno(CLIENTES_DNI)) : null;
        const baseImp = r2(total / 1.18);
        const cp = {
          sede: sede.id, atencion: at, tipo, serie: (factura ? "F" : "B") + sede.serie.slice(1), numero,
          cliente, base: baseImp, igv: r2(total - baseImp), total, pagos, lineas, emitidoEn: at.cerradaEn,
          cajero: admin.nombre,
        };
        comprobantes.push(cp);
        cpsVentana.push(cp);
      }

      if (v.vivo) {
        jornadasHoy[sede.id] = { desde: v.ini - 10 * MIN, inicial: inicialCaja, abiertaPor: admin.nombre };
      } else {
        const porMetodo = {};
        for (const c of cpsVentana) for (const p of c.pagos) porMetodo[p.metodo] = r2((porMetodo[p.metodo] || 0) + p.monto);
        const ventas = r2(cpsVentana.reduce((s, c) => s + c.total, 0));
        const esperado = r2(inicialCaja + (porMetodo.Efectivo || 0));
        const dif = R() < 0.8 ? 0 : R.uno([-2.5, -1, 0.5, -5, 1.2]);
        cierres.push({
          sede: sede.id, desde: v.ini - 15 * MIN, hasta: Math.max(v.fin + 30 * MIN, ...cpsVentana.map(c => c.emitidoEn + 5 * MIN)),
          inicial: inicialCaja, porMetodo, ventas, comprobantes: cpsVentana.length, esperado,
          contado: r2(esperado + dif), diferencia: dif, observacion: dif < 0 ? "Faltó sencillo al dar vuelto" : null,
          cerradoPor: admin.nombre,
        });
      }
    }
  }

  // Código de pedido: sede + fecha de Lima + correlativo del día
  const porDia = {};
  for (const a of atenciones.sort((x, y) => x.abiertaEn - y.abiertaEn)) {
    const s = sedes.find(x => x.id === a.sede);
    const f = fechaLima(a.abiertaEn);
    const k = `${a.sede}|${f}`;
    porDia[k] = (porDia[k] || 0) + 1;
    a.codigo = `${s.codigo}-${f.slice(2).replace(/-/g, "")}-${String(porDia[k]).padStart(4, "0")}`;
  }
  comprobantes.sort((a, b) => a.emitidoEn - b.emitidoEn);
  return { atenciones, comprobantes, cierres, jornadasHoy, correl, correlFactura, correlPedido: porDia };
}

function itemDe(p, cant) {
  return { productoId: p.id, libre: null, nombre: p.nombre, precio: Number(p.precio), precioDef: true, cant, est: p.est, obs: null };
}

/* ─────────────────────────── Escritura en PostgreSQL ─────────────────────────── */

async function insertarLote(client, tabla, columnas, filas) {
  const porLote = Math.max(1, Math.floor(30000 / columnas.length));
  for (let i = 0; i < filas.length; i += porLote) {
    const lote = filas.slice(i, i + porLote);
    const vals = [];
    const marcas = lote.map((f, r) => "(" + f.map((v, c) => { vals.push(v); return "$" + (r * columnas.length + c + 1); }).join(",") + ")");
    await client.query(`INSERT INTO ${tabla} (${columnas.join(",")}) VALUES ${marcas.join(",")}`, vals);
  }
}

const ts = (ms) => (ms === null || ms === undefined ? null : new Date(ms));

/** Inserta el historial generado. Se llama dentro de una transacción, en una base sin ventas. */
export async function escribirHistorialPg(client, h) {
  const maxId = async (t) => Number((await client.query(`SELECT COALESCE(MAX(id), 0) AS m FROM ${t}`)).rows[0].m);
  let idAt = await maxId("atencion"), idCo = await maxId("comanda"), idIt = await maxId("comanda_item"), idCp = await maxId("comprobante");

  const fAt = [], fCo = [], fIt = [];
  for (const a of h.atenciones) {
    a.id = ++idAt;
    fAt.push([a.id, a.codigo, a.sede, a.mesaId ? "MESA" : "LLEVAR", a.mesaId, a.nombreRef, a.mozoId, a.comensales, a.estado, ts(a.abiertaEn), ts(a.cerradaEn)]);
    for (const c of a.comandas) {
      c.id = ++idCo;
      fCo.push([c.id, a.id, c.n, c.usuarioId, ts(c.creadaEn)]);
      for (const i of c.items) {
        i.id = ++idIt;
        fIt.push([i.id, c.id, i.productoId, i.libre, i.nombre, i.precio, i.precioDef, i.cant, i.obs, i.est, i.estado,
          ts(i.creadoEn), ts(i.iniciadoEn), ts(i.listoEn), ts(i.entregadoEn), ts(i.anuladoEn), i.motivo || null, true]);
      }
    }
  }
  await insertarLote(client, "atencion", ["id", "codigo", "sede_id", "tipo", "mesa_id", "nombre_referencia", "mozo_id", "comensales", "estado", "abierta_en", "cerrada_en"], fAt);
  await insertarLote(client, "comanda", ["id", "atencion_id", "numero", "usuario_id", "creado_en"], fCo);
  await insertarLote(client, "comanda_item", ["id", "comanda_id", "producto_id", "descripcion_libre", "nombre_snapshot", "precio_unitario",
    "precio_definido", "cantidad", "observacion", "estacion", "estado", "creado_en", "iniciado_en", "listo_en", "entregado_en", "anulado_en",
    "motivo_anulacion", "insumos_descontados"], fIt);

  await insertarLote(client, "comprobante", ["id", "sede_id", "atencion_id", "tipo", "serie", "numero", "cliente_nombre", "cliente_tipo_doc",
    "cliente_doc", "base_imponible", "igv", "total", "estado", "emitido_en", "detalles", "pagos"],
    h.comprobantes.map(c => [++idCp, c.sede, c.atencion.id, c.tipo, c.serie, c.numero, c.cliente ? c.cliente.nombre : null,
      c.cliente ? c.cliente.tipo : null, c.cliente ? c.cliente.num : null, c.base, c.igv, c.total, "EMITIDO", ts(c.emitidoEn),
      JSON.stringify(c.lineas), JSON.stringify(c.pagos)]));

  await insertarLote(client, "jornada_caja", ["sede_id", "abierta_en", "monto_inicial", "cerrada_en", "cerrada_por", "abierta_por_nombre",
    "efectivo_esperado", "efectivo_contado", "diferencia", "observacion", "resumen"],
    h.cierres.map(c => [c.sede, ts(c.desde), c.inicial, ts(c.hasta), c.cerradoPor, c.cerradoPor, c.esperado, c.contado, c.diferencia,
      c.observacion, JSON.stringify({ porMetodo: c.porMetodo, ventas: c.ventas, comprobantes: c.comprobantes })]));

  for (const [sede, j] of Object.entries(h.jornadasHoy)) {
    const abierta = await client.query("SELECT id FROM jornada_caja WHERE sede_id = $1 AND cerrada_en IS NULL", [sede]);
    if (abierta.rows.length) {
      await client.query("UPDATE jornada_caja SET abierta_en = $2, monto_inicial = $3, abierta_por_nombre = $4 WHERE id = $1",
        [abierta.rows[0].id, ts(j.desde), j.inicial, j.abiertaPor]);
    } else {
      await client.query("INSERT INTO jornada_caja (sede_id, abierta_en, monto_inicial, abierta_por_nombre) VALUES ($1, $2, $3, $4)",
        [sede, ts(j.desde), j.inicial, j.abiertaPor]);
    }
  }
  for (const [sede, n] of Object.entries(h.correl)) {
    await client.query("UPDATE correlativo SET ultimo_numero = $2 WHERE sede_id = $1 AND tipo = 'BOLETA'", [sede, n]);
  }
  for (const [sede, n] of Object.entries(h.correlFactura)) {
    await client.query("UPDATE correlativo SET ultimo_numero = $2 WHERE sede_id = $1 AND tipo = 'FACTURA'", [sede, n]);
  }
  for (const [k, n] of Object.entries(h.correlPedido)) {
    const [sede, fecha] = k.split("|");
    await client.query(
      `INSERT INTO correlativo_pedido (sede_id, fecha, ultimo) VALUES ($1, $2, $3)
       ON CONFLICT (sede_id, fecha) DO UPDATE SET ultimo = GREATEST(correlativo_pedido.ultimo, EXCLUDED.ultimo)`, [sede, fecha, n]);
  }
  const aud = [];
  for (const c of h.cierres) {
    aud.push([c.sede, c.cerradoPor, "Caja abierta", `Monto inicial S/ ${c.inicial.toFixed(2)}`, ts(c.desde)]);
    aud.push([c.sede, c.cerradoPor, "Caja cerrada", `Contado S/ ${c.contado.toFixed(2)} · esperado S/ ${c.esperado.toFixed(2)} · diferencia S/ ${c.diferencia.toFixed(2)}`, ts(c.hasta)]);
  }
  for (const [sede, j] of Object.entries(h.jornadasHoy)) aud.push([Number(sede), j.abiertaPor, "Caja abierta", `Monto inicial S/ ${j.inicial.toFixed(2)}`, ts(j.desde)]);
  for (const a of h.atenciones) for (const c of a.comandas) for (const i of c.items) {
    if (i.estado === "ANULADO") aud.push([a.sede, a.mozoNombre, "Pedido cancelado", `${a.codigo} · ${i.cant}× ${i.nombre} · ${i.motivo}`, ts(i.anuladoEn)]);
  }
  aud.sort((x, y) => x[4] - y[4]);
  await insertarLote(client, "auditoria", ["sede_id", "usuario", "accion", "detalle", "cuando"], aud);
  for (const t of ["atencion", "comanda", "comanda_item", "comprobante", "jornada_caja", "auditoria"]) {
    await client.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 1))`);
  }
  return { atenciones: h.atenciones.length, comprobantes: h.comprobantes.length, cierres: h.cierres.length };
}
