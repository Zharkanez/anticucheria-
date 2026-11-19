/**
 * Compromisos del Taller Semana 14 (retrospectiva y control de cambios):
 *  - Pago mixto Efectivo / Yape: los pagos deben sumar el total de la cuenta.
 * (El botón de "Agotado", CC-001, tiene sus pruebas en agotado.test.js.)
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Taller Semana 14", async () => {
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
    server = http.createServer(async (req, res) => {
      if (!(await handleApiRequest(req, res))) res.writeHead(404).end();
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  test.after(() => server.close());

  test("validarPagos acepta pago mixto que suma el total", () => {
    const p = db.validarPagos([{ metodo: "Efectivo", monto: 20 }, { metodo: "Yape", monto: 16 }], 36);
    assert.deepEqual(p, [{ metodo: "Efectivo", monto: 20 }, { metodo: "Yape", monto: 16 }]);
  });

  test("validarPagos rechaza montos que no cuadran o métodos desconocidos", () => {
    assert.throws(() => db.validarPagos([{ metodo: "Efectivo", monto: 20 }], 36), /Pago inválido/);
    assert.throws(() => db.validarPagos([{ metodo: "Bitcoin", monto: 36 }], 36), /Pago inválido/);
    assert.throws(() => db.validarPagos([{ metodo: "Yape", monto: -1 }, { metodo: "Efectivo", monto: 37 }], 36), /Pago inválido/);
    assert.throws(() => db.validarPagos([], 36), /Pago inválido/);
  });

  test("caja cobra con Efectivo + Yape y un pago incompleto se rechaza sin gastar correlativo", async () => {
    const admin = await entrar("admin", "admin");
    const at = await db.abrirAtencion({ mesaId: 40, mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 2 }], usuarioId: 3 }); // 2 × 18 = 36
    const correlAntes = db.memState.correl[1];

    const malo = await pedir("/api/comprobantes", { metodo: "POST", token: admin,
      body: { atencionId: at, tipo: "BOLETA", pagos: [{ metodo: "Yape", monto: 10 }] } });
    assert.equal(malo.status, 400);
    assert.equal(db.memState.correl[1], correlAntes, "un cobro rechazado no consume número de boleta");

    const ok = await pedir("/api/comprobantes", { metodo: "POST", token: admin,
      body: { atencionId: at, tipo: "BOLETA", pagos: [{ metodo: "Efectivo", monto: 20 }, { metodo: "Yape", monto: 16 }] } });
    assert.equal(ok.status, 201);
    const cp = db.memState.comprobantes.find((c) => c.atencionId === at);
    assert.deepEqual(cp.pagos.map((p) => p.metodo), ["Efectivo", "Yape"]);
  });
});
