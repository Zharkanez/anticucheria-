/**
 * Inventario de insumos con descuento automático (control de cambios CC-006).
 * Cada plato tiene receta; al quedar LISTO (o entregarse) se descuenta el stock de la sede,
 * una sola vez por ítem. Admin gestiona insumos y recetas; cocina puede registrar ingresos.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Insumos y recetas", async () => {
  let db, server, base;

  async function pedir(ruta, { metodo = "GET", token, body } = {}) {
    const res = await fetch(base + ruta, {
      method: metodo,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    let datos = null;
    try { datos = await res.json(); } catch (e) {}
    return { status: res.status, datos };
  }
  const entrar = async (u, p) => (await pedir("/api/auth/login", { metodo: "POST", body: { user: u, password: p } })).datos.token;
  const stock = async (insumoId, sede) => (await db.getEstado()).insumos.find((i) => i.id === insumoId).stock[sede];
  async function itemsDe(atId) {
    const at = (await db.getEstado()).atenciones.find((a) => a.id === atId);
    return at.comandas.flatMap((c) => c.items);
  }

  test.before(async () => {
    delete process.env.DATABASE_URL;
    db = await import("../src/db.mjs");
    const { handleApiRequest } = await import("../src/api.mjs");
    await db.initDb();
    await db.resetDatabase();
    server = http.createServer(async (req, res) => {
      if (!(await handleApiRequest(req, res))) res.writeHead(404).end();
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  test.after(() => server.close());

  test("el estado trae insumos con stock por sede y recetas", async () => {
    const est = await db.getEstado();
    assert.equal(est.insumos.length, 14);
    const corazon = est.insumos.find((i) => i.id === 1);
    assert.deepEqual(corazon.stock, { 1: 12, 2: 8 });
    assert.ok(est.recetas[1].some((l) => l.insumoId === 1 && l.cantidad === 0.2));
  });

  test("al quedar listo se descuenta según la receta, solo en la sede de la mesa", async () => {
    const c1 = await stock(1, 1), p1 = await stock(10, 1), c2 = await stock(1, 2);
    const at = await db.abrirAtencion({ mesaId: null, nombreRef: "Prueba insu 1", mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 3 }], usuarioId: 3 });
    const [it] = await itemsDe(at);

    await db.moverItems({ ids: [it.id], nuevoEstado: "EN_PREPARACION" });
    assert.equal(await stock(1, 1), c1, "en preparación aún no descuenta");

    await db.moverItems({ ids: [it.id], nuevoEstado: "LISTO" });
    assert.equal(await stock(1, 1), Math.round((c1 - 0.6) * 1000) / 1000);
    assert.equal(await stock(10, 1), Math.round((p1 - 0.45) * 1000) / 1000);
    assert.equal(await stock(1, 2), c2, "la otra sede no cambia");

    // Entregar no vuelve a descontar
    await db.moverItems({ ids: [it.id], nuevoEstado: "ENTREGADO" });
    assert.equal(await stock(1, 1), Math.round((c1 - 0.6) * 1000) / 1000);

    const est = await db.getEstado();
    assert.ok(est.movInsumos.some((m) => m.tipo === "SALIDA" && m.insumoId === 1 && /3× /.test(m.detalle)));
  });

  test("un pedido anulado antes de cocinarse no descuenta", async () => {
    const g = await stock(12, 1);
    const at = await db.abrirAtencion({ mesaId: null, nombreRef: "Prueba insu 2", mozoId: 3, comensales: 1, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 14, cant: 2 }], usuarioId: 3 });
    const [it] = await itemsDe(at);
    await db.anularItem({ id: it.id, motivo: "Se arrepintió", usuario: "Mozo" });
    assert.equal(await stock(12, 1), g);
  });

  test("admin registra un ingreso y un ajuste por conteo físico en SU sede", async () => {
    const admin = await entrar("admin2", "admin2");   // administradora de Fernandini
    const antes = await stock(13, 2);
    const otra = await stock(13, 1);
    const r = await pedir("/api/insumos/13/movimiento", { metodo: "POST", token: admin,
      body: { sede: 2, tipo: "ENTRADA", cantidad: 24, detalle: "Compra distribuidor" } });
    assert.equal(r.status, 200);
    assert.equal(await stock(13, 2), antes + 24);

    const aj = await pedir("/api/insumos/13/movimiento", { metodo: "POST", token: admin,
      body: { sede: 2, tipo: "AJUSTE", cantidad: 50 } });
    assert.equal(aj.status, 200);
    assert.equal(aj.datos.stock, 50);
    assert.equal(await stock(13, 1), otra, "la sede Sáenz Peña no cambia");
    const est = await db.getEstado();
    assert.ok(est.auditoria.some((a) => a.accion === "Ajuste de insumo"));
  });

  test("cocina puede registrar ingresos pero no ajustes ni recetas; mozo nada", async () => {
    const cocina = await entrar("cocina1", "cocina1");
    assert.equal((await pedir("/api/insumos/10/movimiento", { metodo: "POST", token: cocina,
      body: { sede: 1, tipo: "ENTRADA", cantidad: 5 } })).status, 200);
    assert.equal((await pedir("/api/insumos/10/movimiento", { metodo: "POST", token: cocina,
      body: { sede: 1, tipo: "AJUSTE", cantidad: 5 } })).status, 403);
    assert.equal((await pedir("/api/recetas/1", { metodo: "POST", token: cocina, body: { lineas: [] } })).status, 403);
    const mozo = await entrar("mozo1", "mozo1");
    assert.equal((await pedir("/api/insumos/10/movimiento", { metodo: "POST", token: mozo,
      body: { sede: 1, tipo: "ENTRADA", cantidad: 5 } })).status, 403);
  });

  test("valida cantidades, tipos y nombres", async () => {
    const admin = await entrar("admin", "admin");
    for (const body of [{ sede: 1, tipo: "ENTRADA", cantidad: 0 }, { sede: 1, tipo: "ENTRADA", cantidad: -3 },
      { sede: 1, tipo: "SALIDA", cantidad: 2 }]) {
      assert.equal((await pedir("/api/insumos/1/movimiento", { metodo: "POST", token: admin, body })).status, 400, JSON.stringify(body));
    }
    assert.equal((await pedir("/api/insumos", { metodo: "POST", token: admin,
      body: { nombre: "Pancita", unidad: "kg", minimo: 1 } })).status, 400, "nombre repetido");
    assert.equal((await pedir("/api/insumos", { metodo: "POST", token: admin,
      body: { nombre: "Sal", unidad: "toneladas", minimo: 1 } })).status, 400, "unidad");
  });

  test("admin crea un insumo nuevo y lo pone en la receta de un producto", async () => {
    const admin = await entrar("admin", "admin");
    const r = await pedir("/api/insumos", { metodo: "POST", token: admin, body: { nombre: "Ají panca", unidad: "kg", minimo: 0.5 } });
    assert.equal(r.status, 201);
    const id = r.datos.id;
    assert.deepEqual(await stock(id, 1), 0);
    await pedir(`/api/insumos/${id}/movimiento`, { metodo: "POST", token: admin, body: { sede: 1, tipo: "ENTRADA", cantidad: 2 } });

    const rec = await pedir("/api/recetas/1", { metodo: "POST", token: admin,
      body: { lineas: [{ insumoId: 1, cantidad: 0.2 }, { insumoId: 10, cantidad: 0.15 }, { insumoId: id, cantidad: 0.02 }] } });
    assert.equal(rec.status, 200);
    assert.equal((await pedir("/api/recetas/1", { metodo: "POST", token: admin,
      body: { lineas: [{ insumoId: 1, cantidad: 0.2 }, { insumoId: 1, cantidad: 0.1 }] } })).status, 400, "repetido");
    assert.equal((await pedir("/api/recetas/1", { metodo: "POST", token: admin,
      body: { lineas: [{ insumoId: 999, cantidad: 0.2 }] } })).status, 400, "insumo inexistente");

    const at = await db.abrirAtencion({ mesaId: null, nombreRef: "Prueba insu 3", mozoId: 3, comensales: 1, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 5 }], usuarioId: 3 });
    const [it] = await itemsDe(at);
    await db.moverItems({ ids: [it.id], nuevoEstado: "EN_PREPARACION" });
    await db.moverItems({ ids: [it.id], nuevoEstado: "LISTO" });
    assert.equal(await stock(id, 1), 1.9);
  });
});
