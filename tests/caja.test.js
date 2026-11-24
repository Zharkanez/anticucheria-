/**
 * Arqueo ciego de caja (HU-09). Quien cierra declara el efectivo contado sin ver lo que
 * espera el sistema; luego se calcula esperado = monto inicial + cobros en efectivo.
 * Con la caja cerrada no se puede cobrar hasta abrir una nueva jornada.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Arqueo ciego de caja", async () => {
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

  test("resumenPagos suma por método", () => {
    const r = db.resumenPagos([
      { total: 30, pagos: [{ metodo: "Efectivo", monto: 20 }, { metodo: "Yape", monto: 10 }] },
      { total: 15, pagos: [{ metodo: "Efectivo", monto: 15 }] }
    ]);
    assert.deepEqual(r.porMetodo, { Efectivo: 35, Yape: 10 });
    assert.equal(r.ventas, 45);
    assert.equal(r.comprobantes, 2);
  });

  test("la jornada abierta aparece en el estado sin revelar el esperado", async () => {
    const admin = await entrar("admin", "admin");
    const r = await pedir("/api/estado", { token: admin });
    assert.equal(r.status, 200);
    const j = r.datos.s.jornada;
    assert.equal(j[1].abierta, true);
    assert.equal(j[1].inicial, 200);
    assert.equal(j[1].esperado, undefined);
  });

  test("mozo y cocina no pueden cerrar la caja", async () => {
    for (const [u, p] of [["mozo1", "mozo1"], ["cocina1", "cocina1"]]) {
      const t = await entrar(u, p);
      const r = await pedir("/api/caja/cerrar", { metodo: "POST", token: t, body: { sede: 1, contado: 300 } });
      assert.equal(r.status, 403, u);
    }
  });

  test("rechaza montos inválidos", async () => {
    const admin = await entrar("admin", "admin");
    for (const contado of [-5, "abc", null]) {
      const r = await pedir("/api/caja/cerrar", { metodo: "POST", token: admin, body: { sede: 1, contado } });
      assert.equal(r.status, 400, String(contado));
    }
    assert.equal((await pedir("/api/caja/cerrar", { metodo: "POST", token: admin, body: { sede: 9, contado: 10 } })).status, 400);
  });

  test("el cierre calcula esperado, diferencia y ventas por método", async () => {
    const admin = await entrar("admin", "admin");
    // Una venta nueva mixta en sede 1: 20 efectivo + 12 Yape
    const at = await db.abrirAtencion({ mesaId: null, nombreRef: "Prueba caja 1", mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 2, cant: 2 }], usuarioId: 3 });
    await db.emitirComprobante({ atencionId: at, tipo: "BOLETA", cliente: null,
      pagos: [{ metodo: "Efectivo", monto: 20 }, { metodo: "Yape", monto: 12 }], usuarioId: 1 });

    // Sede 1 sembrada: inicial 200 + efectivo 52 + 106 + 20 nuevo = 378
    const r = await pedir("/api/caja/cerrar", { metodo: "POST", token: admin,
      body: { sede: 1, contado: 370, observacion: "Faltan monedas" } });
    assert.equal(r.status, 200);
    const c = r.datos.cierre;
    assert.equal(c.esperado, 378);
    assert.equal(c.contado, 370);
    assert.equal(c.diferencia, -8);
    assert.equal(c.porMetodo.Efectivo, 178);
    assert.equal(c.porMetodo.Yape, 74);
    assert.equal(c.comprobantes, 4);
    assert.equal(c.observacion, "Faltan monedas");

    const est = await db.getEstado();
    assert.equal(est.jornada[1].abierta, false);
    assert.equal(est.cierres[0].diferencia, -8);
    assert.ok(est.auditoria.some((a) => a.accion === "Caja cerrada" && /diferencia S\/ -8\.00/.test(a.detalle)));
  });

  test("no se puede cerrar dos veces ni cobrar con la caja cerrada", async () => {
    const admin = await entrar("admin", "admin");
    assert.equal((await pedir("/api/caja/cerrar", { metodo: "POST", token: admin, body: { sede: 1, contado: 0 } })).status, 409);

    const at = await db.abrirAtencion({ mesaId: null, nombreRef: "Prueba caja 2", mozoId: 3, comensales: 1, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 14, cant: 1 }], usuarioId: 3 });
    const r = await pedir("/api/comprobantes", { metodo: "POST", token: admin,
      body: { atencionId: at, tipo: "BOLETA", cliente: null, pagos: [{ metodo: "Efectivo", monto: 5 }] } });
    assert.equal(r.status, 409);
    assert.match(r.datos.error, /caja .*cerrada/i);
  });

  test("la otra sede sigue cobrando con su caja abierta", async () => {
    const at = await db.abrirAtencion({ mesaId: null, nombreRef: "Prueba caja 3", mozoId: 7, comensales: 1, sede: 2 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 14, cant: 1 }], usuarioId: 7 });
    const cp = await db.emitirComprobante({ atencionId: at, tipo: "BOLETA", cliente: null,
      pagos: [{ metodo: "Efectivo", monto: 5 }], usuarioId: 1 });
    assert.ok(cp && cp.id);
  });

  test("abrir una nueva jornada permite volver a cobrar y empieza de cero", async () => {
    const admin = await entrar("admin", "admin");
    const r = await pedir("/api/caja/abrir", { metodo: "POST", token: admin, body: { sede: 1, inicial: 100 } });
    assert.equal(r.status, 201);
    assert.equal(r.datos.jornada.inicial, 100);
    assert.equal((await pedir("/api/caja/abrir", { metodo: "POST", token: admin, body: { sede: 1, inicial: 50 } })).status, 409);

    const est = await db.getEstado();
    const at = est.atenciones.find((a) => a.nombreRef === "Prueba caja 2" && a.estado !== "CERRADA");
    const pago = await pedir("/api/comprobantes", { metodo: "POST", token: admin,
      body: { atencionId: at.id, tipo: "BOLETA", cliente: null, pagos: [{ metodo: "Efectivo", monto: 5 }] } });
    assert.equal(pago.status, 201);

    const cierre = await pedir("/api/caja/cerrar", { metodo: "POST", token: admin, body: { sede: 1, contado: 105 } });
    assert.equal(cierre.datos.cierre.esperado, 105);
    assert.equal(cierre.datos.cierre.diferencia, 0);
    assert.equal(cierre.datos.cierre.comprobantes, 1);
    await pedir("/api/caja/abrir", { metodo: "POST", token: admin, body: { sede: 1, inicial: 200 } });
  });
});
