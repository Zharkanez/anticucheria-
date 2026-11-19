/**
 * Una mesa ocupada se libera sola cuando su atención supera las 4 horas.
 * Los pedidos para llevar (sin mesa) no se tocan.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

test.describe("Liberación automática de mesas (4 horas)", async () => {
  let db;

  test.before(async () => {
    delete process.env.DATABASE_URL;
    db = await import("../src/db.mjs");
    await db.initDb();
  });

  test("el límite es de 4 horas", () => {
    assert.equal(db.MAX_OCUPACION_MS, 4 * 60 * 60 * 1000);
  });

  test("libera la mesa que pasó las 4 horas y deja las demás", async () => {
    const ahora = Date.now();
    const vieja = await db.abrirAtencion({ mesaId: 20, mozoId: 1, comensales: 2, sede: 1 });
    const nueva = await db.abrirAtencion({ mesaId: 21, mozoId: 1, comensales: 2, sede: 1 });
    const llevar = await db.abrirAtencion({ mesaId: null, mozoId: 1, nombreRef: "Juan", sede: 1 });
    const buscar = (id) => db.memState.atenciones.find((a) => a.id === id);
    buscar(vieja).abiertaEn = ahora - (4 * 60 + 1) * 60000;
    buscar(nueva).abiertaEn = ahora - (3 * 60 + 59) * 60000;
    buscar(llevar).abiertaEn = ahora - 5 * 60 * 60000;

    const liberadas = await db.liberarMesasVencidas(ahora);
    assert.deepEqual(liberadas.map((l) => l.id), [vieja]);
    assert.equal(buscar(vieja).estado, "ANULADA");
    assert.equal(buscar(nueva).estado, "ABIERTA");
    assert.equal(buscar(llevar).estado, "ABIERTA");

    const estado = await db.getEstado();
    assert.ok(!estado.atenciones.some((a) => a.mesaId === 20), "la mesa 20 debe quedar libre");
    assert.ok(estado.atenciones.some((a) => a.mesaId === 21), "la mesa 21 sigue ocupada");
    assert.ok(estado.auditoria.some((x) => x.accion === "Mesa liberada automáticamente"));
  });
});
