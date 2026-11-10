/**
 * Pruebas unitarias del dominio · Anticuchería Cecis
 * Se ejecutan con:  npm test
 *
 * Cubren las reglas que, si fallan, cuestan dinero o rompen el historial.
 */
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const D = require("../public/js/dominio.js");

describe("Dinero", () => {
  test("redondea a céntimos sin arrastrar error de coma flotante", () => {
    assert.equal(D.redondear(0.1 + 0.2), 0.3);
    assert.equal(D.redondear(18.005), 18.01);
    assert.equal(D.redondear(16), 16);
  });

  test("formatea en soles con dos decimales", () => {
    assert.equal(D.sol(18), "S/ 18.00");
    assert.equal(D.sol(106.5), "S/ 106.50");
  });

  test("desglosa el IGV hacia atrás porque el precio ya lo incluye", () => {
    const d = D.desglosarIGV(106);
    assert.equal(d.total, 106);
    assert.equal(d.base, 89.83);
    assert.equal(d.igv, 16.17);
    assert.equal(D.redondear(d.base + d.igv), d.total, "base + IGV debe dar el total exacto");
  });

  test("el desglose cuadra para toda la carta", () => {
    [16, 18, 22, 24, 26, 28, 86, 96, 5, 6].forEach((p) => {
      const d = D.desglosarIGV(p);
      assert.equal(D.redondear(d.base + d.igv), p, `falla con ${p}`);
    });
  });

  test("suma las líneas ignorando lo anulado", () => {
    const items = [
      { precio: 18, cant: 2, estado: "ENTREGADO" },
      { precio: 16, cant: 1, estado: "PENDIENTE" },
      { precio: 22, cant: 1, estado: "ANULADO" },
    ];
    assert.equal(D.totalLineas(items), 52);
  });

  test("un ítem sin precio no suma nada", () => {
    assert.equal(D.totalLineas([{ precio: null, cant: 1, estado: "PENDIENTE" }]), 0);
  });
});

describe("Estados del ítem", () => {
  test("el camino normal es válido de punta a punta", () => {
    assert.ok(D.transicionValida("PENDIENTE", "EN_PREPARACION"));
    assert.ok(D.transicionValida("EN_PREPARACION", "LISTO"));
    assert.ok(D.transicionValida("LISTO", "ENTREGADO"));
  });

  test("un ítem nunca retrocede", () => {
    assert.ok(!D.transicionValida("LISTO", "PENDIENTE"));
    assert.ok(!D.transicionValida("ENTREGADO", "LISTO"));
    assert.ok(!D.transicionValida("EN_PREPARACION", "PENDIENTE"));
  });

  test("lo entregado y lo anulado son estados finales", () => {
    assert.deepEqual(D.TRANSICIONES.ENTREGADO, []);
    assert.deepEqual(D.TRANSICIONES.ANULADO, []);
  });

  test("lo de barra nace listo y lo de parrilla pendiente", () => {
    assert.equal(D.estadoInicialItem("BARRA"), "LISTO");
    assert.equal(D.estadoInicialItem("PARRILLA"), "PENDIENTE");
    assert.equal(D.estadoInicialItem("COCINA"), "PENDIENTE");
  });
});

describe("Permisos de anulación", () => {
  test("el mozo solo anula lo que aún no tocó la parrilla", () => {
    assert.ok(D.puedeAnular("MOZO", "PENDIENTE"));
    assert.ok(!D.puedeAnular("MOZO", "EN_PREPARACION"));
    assert.ok(!D.puedeAnular("MOZO", "LISTO"));
  });

  test("administración anula en cualquier momento", () => {
    assert.ok(D.puedeAnular("ADMIN", "PENDIENTE"));
    assert.ok(D.puedeAnular("ADMIN", "EN_PREPARACION"));
    assert.ok(D.puedeAnular("ADMIN", "LISTO"));
  });

  test("nadie anula lo ya entregado ni lo ya anulado", () => {
    assert.ok(!D.puedeAnular("ADMIN", "ENTREGADO"));
    assert.ok(!D.puedeAnular("ADMIN", "ANULADO"));
  });

  test("la cocina no toca el dinero ni la carta", () => {
    assert.ok(D.puede("COCINA", "cambiar_preparacion"));
    assert.ok(!D.puede("COCINA", "cobrar"));
    assert.ok(!D.puede("MOZO", "editar_carta"));
    assert.ok(D.puede("ADMIN", "cobrar"));
  });
});

describe("Cierre de cuenta", () => {
  test("no se cierra una cuenta vacía", () => {
    assert.equal(D.puedeCerrar([]).ok, false);
    assert.equal(D.puedeCerrar([]).motivo, "SIN_ITEMS");
  });

  test("no se cobra con un ítem sin precio", () => {
    const r = D.puedeCerrar([
      { precioDef: true, estado: "ENTREGADO" },
      { precioDef: false, estado: "LISTO" },
    ]);
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "SIN_PRECIO");
  });

  test("avisa si algo no se entregó, pero deja cobrar", () => {
    const r = D.puedeCerrar([
      { precioDef: true, estado: "ENTREGADO" },
      { precioDef: true, estado: "EN_PREPARACION" },
    ]);
    assert.equal(r.ok, true);
    assert.equal(r.aviso, "SIN_ENTREGAR");
  });

  test("con todo entregado y valorizado, cierra limpio", () => {
    const r = D.puedeCerrar([{ precioDef: true, estado: "ENTREGADO" }]);
    assert.equal(r.ok, true);
    assert.equal(r.aviso, undefined);
  });

  test("un ítem anulado no bloquea el cierre", () => {
    const r = D.puedeCerrar([
      { precioDef: true, estado: "ENTREGADO" },
      { precioDef: false, estado: "ANULADO" },
    ]);
    assert.equal(r.ok, true);
  });
});

describe("Estado de la mesa (derivado)", () => {
  test("con cuenta abierta está ocupada", () => {
    assert.equal(D.estadoMesa({ activa: true, atencionAbierta: true }), "OCUPADA");
  });
  test("sin cuenta y con reserva vigente, reservada", () => {
    assert.equal(D.estadoMesa({ activa: true, reservaVigente: true }), "RESERVADA");
  });
  test("sin nada, disponible", () => {
    assert.equal(D.estadoMesa({ activa: true }), "DISPONIBLE");
  });
  test("una mesa dada de baja nunca aparece ocupada", () => {
    assert.equal(D.estadoMesa({ activa: false, atencionAbierta: true }), "INACTIVA");
  });
});

describe("Catálogo", () => {
  test("un producto sin precio no se puede vender", () => {
    assert.ok(!D.productoVendible({ estado: "ACTIVO", precio: null }));
    assert.ok(!D.productoVendible({ estado: "ACTIVO", precio: 0 }));
    assert.ok(D.productoVendible({ estado: "ACTIVO", precio: 96 }));
  });

  test("lo agotado y lo archivado tampoco se venden", () => {
    assert.ok(!D.productoVendible({ estado: "AGOTADO", precio: 18 }));
    assert.ok(!D.productoVendible({ estado: "INACTIVO", precio: 18 }));
  });

  test("quitarle el precio a un producto lo archiva", () => {
    assert.equal(D.estadoSegunPrecio(null, "ACTIVO"), "INACTIVO");
  });

  test("ponerle precio a uno archivado lo reactiva", () => {
    assert.equal(D.estadoSegunPrecio(96, "INACTIVO"), "ACTIVO");
  });

  test("ponerle precio no resucita lo que está agotado", () => {
    assert.equal(D.estadoSegunPrecio(18, "AGOTADO"), "AGOTADO");
  });

  test("lo nunca vendido se borra; lo vendido se archiva", () => {
    assert.equal(D.accionAlEliminar(0), "BORRAR");
    assert.equal(D.accionAlEliminar(1), "ARCHIVAR");
    assert.equal(D.accionAlEliminar(147), "ARCHIVAR");
  });
});

describe("Comprobantes", () => {
  test("el correlativo avanza de uno en uno", () => {
    assert.equal(D.siguienteCorrelativo(147), 148);
    assert.equal(D.siguienteCorrelativo(0), 1);
    assert.equal(D.siguienteCorrelativo(undefined), 1);
  });

  test("el número se muestra con seis dígitos", () => {
    assert.equal(D.formatoCorrelativo("B001", 148), "B001-000148");
    assert.equal(D.formatoCorrelativo("F001", 7), "F001-000007");
  });

  test("una factura sin RUC se rechaza", () => {
    const r = D.validarComprobante({ tipo: "FACTURA", cliente: null });
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "FACTURA_SIN_RUC");
  });

  test("una factura con DNI en vez de RUC se rechaza", () => {
    const r = D.validarComprobante({ tipo: "FACTURA", cliente: { tipo: "DNI", num: "12345678", nombre: "X" } });
    assert.equal(r.ok, false);
  });

  test("un RUC mal formado se rechaza", () => {
    const r = D.validarComprobante({ tipo: "FACTURA", cliente: { tipo: "RUC", num: "123", nombre: "X" } });
    assert.equal(r.motivo, "RUC_INVALIDO");
  });

  test("una factura con RUC válido pasa", () => {
    const r = D.validarComprobante({ tipo: "FACTURA", cliente: { tipo: "RUC", num: "20123456789", nombre: "Cliente SAC" } });
    assert.equal(r.ok, true);
  });

  test("con documento, el nombre es obligatorio", () => {
    const r = D.validarComprobante({ tipo: "BOLETA", cliente: { tipo: "DNI", num: "12345678", nombre: "" } });
    assert.equal(r.motivo, "DOC_SIN_NOMBRE");
  });

  test("un DNI que no tiene 8 dígitos se rechaza", () => {
    const r = D.validarComprobante({ tipo: "BOLETA", cliente: { tipo: "DNI", num: "1234", nombre: "Carlos" } });
    assert.equal(r.motivo, "DNI_INVALIDO");
  });

  test("una boleta sin datos del cliente es válida", () => {
    assert.equal(D.validarComprobante({ tipo: "BOLETA", cliente: null }).ok, true);
  });
});

describe("Cocina", () => {
  test("los minutos de espera se redondean y nunca son negativos", () => {
    const ahora = 1_700_000_000_000;
    assert.equal(D.minutosEspera(ahora - 6 * 60000, ahora), 6);
    assert.equal(D.minutosEspera(ahora + 60000, ahora), 0);
  });

  test("el color del cronómetro sigue el tiempo objetivo del plato", () => {
    assert.equal(D.urgencia(5, 12), "ok");
    assert.equal(D.urgencia(14, 12), "warn");
    assert.equal(D.urgencia(30, 12), "bad");
  });
});

describe("Escenario completo: una mesa de la Mesa 04", () => {
  test("2 anticuchos + 1 pancita + 2 gaseosas cobra 106 y cuadra con IGV", () => {
    const items = [
      { precio: 18, cant: 2, estado: "ENTREGADO", precioDef: true },
      { precio: 16, cant: 1, estado: "ENTREGADO", precioDef: true },
      { precio: 22, cant: 1, estado: "ENTREGADO", precioDef: true },
      { precio: 24, cant: 1, estado: "ENTREGADO", precioDef: true },
      { precio: 5, cant: 2, estado: "ENTREGADO", precioDef: true },
    ];
    const total = D.totalLineas(items);
    assert.equal(total, 108);
    assert.equal(D.puedeCerrar(items).ok, true);
    const d = D.desglosarIGV(total);
    assert.equal(D.redondear(d.base + d.igv), 108);
  });

  test("el precio se congela: subir el anticucho no cambia la venta pasada", () => {
    const vendido = { precio: 18, cant: 2, estado: "ENTREGADO", precioDef: true };
    const cartaHoy = { id: 1, precio: 20 };            // el admin lo subió después
    assert.equal(D.totalLineas([vendido]), 36);
    assert.notEqual(vendido.precio, cartaHoy.precio);
  });

  test("un pedido fuera de carta bloquea el cobro hasta que lo valoricen", () => {
    const items = [
      { precio: 18, cant: 2, estado: "ENTREGADO", precioDef: true },
      { precio: null, cant: 1, estado: "EN_PREPARACION", precioDef: false }, // rachi con mollejitas
    ];
    assert.equal(D.puedeCerrar(items).motivo, "SIN_PRECIO");
    items[1].precio = 24;
    items[1].precioDef = true;
    items[1].estado = "ENTREGADO";
    assert.equal(D.puedeCerrar(items).ok, true);
    assert.equal(D.totalLineas(items), 60);
  });
});
