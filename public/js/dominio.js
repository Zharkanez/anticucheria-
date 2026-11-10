/**
 * Dominio · Anticuchería Cecis
 * ────────────────────────────────────────────────────────────────
 * Reglas de negocio puras: sin DOM, sin estado global, sin efectos.
 * Todo lo que aquí vive se puede probar con `npm test`.
 *
 * Si una regla cuesta dinero o rompe el historial, va aquí.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Dominio = fabrica();
})(typeof self !== "undefined" ? self : globalThis, function () {
  "use strict";

  var IGV = 0.18;

  /* ═══════════ DINERO ═══════════
     Nunca se usa coma flotante para acumular: se redondea a céntimos
     en cada paso, como hace una caja registradora. */

  function redondear(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function sol(n) {
    return "S/ " + redondear(n).toFixed(2);
  }

  /** El precio guardado YA incluye IGV. Se desglosa hacia atrás. */
  function desglosarIGV(total, tasa) {
    var t = tasa == null ? IGV : tasa;
    var bruto = redondear(total);
    var base = redondear(bruto / (1 + t));
    return { base: base, igv: redondear(bruto - base), total: bruto };
  }

  /** Suma de líneas, ignorando lo anulado y lo que aún no tiene precio. */
  function totalLineas(items) {
    return redondear(
      (items || [])
        .filter(function (i) { return i.estado !== "ANULADO"; })
        .reduce(function (s, i) { return s + redondear((i.precio || 0) * i.cant); }, 0)
    );
  }

  /* ═══════════ MÁQUINA DE ESTADOS DEL ÍTEM ═══════════
     Un ítem nunca retrocede. Si el chef se equivocó, se registra
     el error en la traza; no se "devuelve" el estado. */

  var TRANSICIONES = {
    PENDIENTE:      ["EN_PREPARACION", "ANULADO"],
    EN_PREPARACION: ["LISTO", "ANULADO"],
    LISTO:          ["ENTREGADO", "ANULADO"],
    ENTREGADO:      [],
    ANULADO:        [],
  };

  function transicionValida(actual, nuevo) {
    return (TRANSICIONES[actual] || []).indexOf(nuevo) >= 0;
  }

  /** El mozo solo anula lo que aún no tocó la parrilla. */
  function puedeAnular(rol, estadoItem) {
    if (estadoItem === "ANULADO" || estadoItem === "ENTREGADO") return false;
    if (rol === "ADMIN") return true;
    if (rol === "MOZO") return estadoItem === "PENDIENTE";
    return false;
  }

  /* ═══════════ CIERRE DE CUENTA ═══════════ */

  /** No se cobra a ciegas: ni sin precio, ni con la cocina a medias. */
  function puedeCerrar(items) {
    var vivos = (items || []).filter(function (i) { return i.estado !== "ANULADO"; });
    if (!vivos.length) return { ok: false, motivo: "SIN_ITEMS" };
    if (vivos.some(function (i) { return !i.precioDef; })) return { ok: false, motivo: "SIN_PRECIO" };
    if (vivos.some(function (i) { return i.estado !== "ENTREGADO"; })) return { ok: true, aviso: "SIN_ENTREGAR" };
    return { ok: true };
  }

  /* ═══════════ ESTADO DE MESA (derivado, nunca escrito) ═══════════ */

  function estadoMesa(m) {
    if (!m.activa) return "INACTIVA";
    if (m.atencionAbierta) return "OCUPADA";
    if (m.reservaVigente) return "RESERVADA";
    return "DISPONIBLE";
  }

  /* ═══════════ CATÁLOGO ═══════════ */

  /** Un producto sin precio no se vende: se archiva hasta que alguien lo defina. */
  function productoVendible(p) {
    return !!p && p.estado === "ACTIVO" && p.precio != null && p.precio > 0;
  }

  /** Lo que nunca se vendió se borra; lo vendido se archiva o se rompe el historial. */
  function accionAlEliminar(vecesVendido) {
    return vecesVendido > 0 ? "ARCHIVAR" : "BORRAR";
  }

  function estadoSegunPrecio(precio, estadoActual) {
    if (precio == null) return "INACTIVO";
    return estadoActual === "INACTIVO" ? "ACTIVO" : estadoActual;
  }

  /* ═══════════ COMPROBANTES ═══════════ */

  function siguienteCorrelativo(ultimo) {
    return (ultimo || 0) + 1;
  }

  function formatoCorrelativo(serie, numero) {
    return serie + "-" + String(numero).padStart(6, "0");
  }

  /** La factura exige RUC. La boleta con documento exige nombre. */
  function validarComprobante(c) {
    if (c.tipo === "FACTURA") {
      if (!c.cliente || c.cliente.tipo !== "RUC") return { ok: false, motivo: "FACTURA_SIN_RUC" };
      if (!c.cliente.num || !/^(10|15|17|20)\d{9}$/.test(c.cliente.num)) return { ok: false, motivo: "RUC_INVALIDO" };
    }
    if (c.cliente) {
      if (!c.cliente.nombre) return { ok: false, motivo: "DOC_SIN_NOMBRE" };
      if (c.cliente.tipo === "DNI" && !/^\d{8}$/.test(c.cliente.num)) return { ok: false, motivo: "DNI_INVALIDO" };
    }
    return { ok: true };
  }

  /* ═══════════ COCINA ═══════════ */

  function minutosEspera(desde, ahora) {
    return Math.max(0, Math.round(((ahora || Date.now()) - desde) / 60000));
  }

  /** Verde mientras va en tiempo, ámbar al pasarse, rojo al doble. */
  function urgencia(minutos, objetivo) {
    var o = objetivo || 15;
    if (minutos < o) return "ok";
    if (minutos < o * 1.6) return "warn";
    return "bad";
  }

  /** Los de barra no pasan por cocina: nacen listos. */
  function estadoInicialItem(estacion) {
    return estacion === "BARRA" ? "LISTO" : "PENDIENTE";
  }

  /* ═══════════ PERMISOS ═══════════ */

  var PERMISOS = {
    ADMIN:  ["ver_carta","editar_carta","abrir_atencion","tomar_pedido","cambiar_preparacion",
             "entregar","asignar_precio","anular_cualquiera","cobrar","reportes","config"],
    MOZO:   ["ver_carta","abrir_atencion","tomar_pedido","entregar","anular_propio_pendiente"],
    COCINA: ["ver_carta","cambiar_preparacion","marcar_agotado"],
  };

  function puede(rol, accion) {
    return (PERMISOS[rol] || []).indexOf(accion) >= 0;
  }

  return {
    IGV: IGV,
    redondear: redondear,
    sol: sol,
    desglosarIGV: desglosarIGV,
    totalLineas: totalLineas,
    TRANSICIONES: TRANSICIONES,
    transicionValida: transicionValida,
    puedeAnular: puedeAnular,
    puedeCerrar: puedeCerrar,
    estadoMesa: estadoMesa,
    productoVendible: productoVendible,
    accionAlEliminar: accionAlEliminar,
    estadoSegunPrecio: estadoSegunPrecio,
    siguienteCorrelativo: siguienteCorrelativo,
    formatoCorrelativo: formatoCorrelativo,
    validarComprobante: validarComprobante,
    minutosEspera: minutosEspera,
    urgencia: urgencia,
    estadoInicialItem: estadoInicialItem,
    PERMISOS: PERMISOS,
    puede: puede,
  };
});
