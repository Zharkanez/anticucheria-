/**
 * "Vendidos" de cada producto. Nació de un defecto real: el contador se calculaba solo con
 * las cuentas abiertas y al cobrar la mesa volvía a cero. Ahora lo cuenta la base de datos.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

test.describe("Vendidos por producto", async () => {
  let db;
  const vendidos = async (pid) => (await db.getEstado()).productos.find((p) => p.id === pid).vendidos;

  test.before(async () => {
    delete process.env.DATABASE_URL;
    db = await import("../src/db.mjs");
    await db.initDb();
  });

  test("lo vendido se mantiene después de cobrar la mesa", async () => {
    const antes = await vendidos(2);            // Pancita
    const at = await db.abrirAtencion({ mesaId: 50, mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 2, cant: 3 }], usuarioId: 3 });
    assert.equal(await vendidos(2), antes + 3, "cuenta abierta");

    await db.emitirComprobante({ atencionId: at, tipo: "BOLETA", cliente: null,
      pagos: [{ metodo: "Efectivo", monto: 48 }], usuarioId: 1 });
    assert.equal(await vendidos(2), antes + 3, "después de cobrar no vuelve a cero");
  });

  test("lo anulado no cuenta como vendido", async () => {
    const antes = await vendidos(3);
    const at = await db.abrirAtencion({ mesaId: 51, mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 3, cant: 2 }], usuarioId: 3 });
    const it = db.memState.atenciones.find((a) => a.id === at).comandas[0].items[0];
    await db.anularItem({ id: it.id, motivo: "No hay", usuario: "Mozo" });
    assert.equal(await vendidos(3), antes);
  });
});
