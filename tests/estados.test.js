/**
 * Orden de los estados de un ítem: PENDIENTE → EN_PREPARACION → LISTO → ENTREGADO.
 * Nació de un defecto real: cocina podía volver a poner "Listo" un producto que el
 * mozo ya había recogido. Además, las bebidas no pasan por cocina: quedan listas
 * para que el mozo las lleve.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

test.describe("Estados de los ítems", async () => {
  let db;
  const items = (id) => db.memState.atenciones.find((a) => a.id === id).comandas.flatMap((c) => c.items);

  test.before(async () => {
    delete process.env.DATABASE_URL;
    db = await import("../src/db.mjs");
    await db.initDb();
  });

  test("un producto ya recogido no vuelve a Listo ni a preparación", async () => {
    const at = await db.abrirAtencion({ mesaId: 30, mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 1 }], usuarioId: 3 });
    const [it] = items(at);
    assert.deepEqual(await db.moverItems({ ids: [it.id], nuevoEstado: "EN_PREPARACION" }), [it.id]);
    assert.deepEqual(await db.moverItems({ ids: [it.id], nuevoEstado: "LISTO" }), [it.id]);
    assert.deepEqual(await db.moverItems({ ids: [it.id], nuevoEstado: "ENTREGADO" }), [it.id]);
    assert.deepEqual(await db.moverItems({ ids: [it.id], nuevoEstado: "LISTO" }), []);
    assert.deepEqual(await db.moverItems({ ids: [it.id], nuevoEstado: "EN_PREPARACION" }), []);
    assert.equal(it.estado, "ENTREGADO");
  });

  test("no se salta pasos: un pendiente no pasa directo a Listo o Entregado", async () => {
    const at = await db.abrirAtencion({ mesaId: 31, mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 1 }], usuarioId: 3 });
    const [it] = items(at);
    assert.deepEqual(await db.moverItems({ ids: [it.id], nuevoEstado: "LISTO" }), []);
    assert.deepEqual(await db.moverItems({ ids: [it.id], nuevoEstado: "ENTREGADO" }), []);
    assert.equal(it.estado, "PENDIENTE");
  });

  test("las bebidas quedan listas para que el mozo las lleve", async () => {
    const at = await db.abrirAtencion({ mesaId: 32, mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 16, cant: 2 }, { pid: 1, cant: 1 }], usuarioId: 3 });
    const [cerveza, anticucho] = items(at);
    assert.equal(cerveza.est, "BARRA");
    assert.equal(cerveza.estado, "LISTO");
    assert.equal(cerveza.entregadoEn, null);
    assert.equal(anticucho.estado, "PENDIENTE");
    assert.deepEqual(await db.moverItems({ ids: [cerveza.id], nuevoEstado: "ENTREGADO" }), [cerveza.id]);
  });
});
