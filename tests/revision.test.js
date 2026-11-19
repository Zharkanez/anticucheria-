/**
 * Defectos de la revisión antes de la entrega:
 *  1. No se puede cobrar dos veces la misma cuenta (antes salían B001-154 y B001-155).
 *  2. Un pedido reenviado (corte de Wi-Fi) no se duplica: la tablet manda una llave única.
 *  3. Facturas y boletas llevan contadores distintos.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Revisión: cobro doble, pedidos duplicados y correlativos", async () => {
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
  const cuenta = (id) => db.memState.atenciones.find((a) => a.id === id);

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

  test("cobrar dos veces la misma cuenta: la segunda se rechaza y no gasta correlativo", async () => {
    const admin = await entrar("admin", "admin");
    const at = await db.abrirAtencion({ mesaId: 60, mozoId: 3, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 1 }], usuarioId: 3 });
    const cobro = { atencionId: at, tipo: "BOLETA", pagos: [{ metodo: "Efectivo", monto: 18 }] };

    const primero = await pedir("/api/comprobantes", { metodo: "POST", token: admin, body: cobro });
    assert.equal(primero.status, 201);
    const correl = db.memState.correl[1];
    const segundo = await pedir("/api/comprobantes", { metodo: "POST", token: admin, body: cobro });
    assert.equal(segundo.status, 409);
    assert.equal(db.memState.correl[1], correl, "no se saltó ningún número");
    assert.equal(db.memState.comprobantes.filter((c) => c.atencionId === at).length, 1);
  });

  test("el mismo pedido reenviado con la misma llave no se duplica", async () => {
    const mozo = await entrar("mozo1", "mozo1");
    const at = await db.abrirAtencion({ mesaId: 61, mozoId: 3, comensales: 2, sede: 1 });
    const body = { lineas: [{ pid: 2, cant: 1 }], envioId: "3-prueba-abc123" };
    const r1 = await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body });
    const r2 = await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body });
    assert.equal(r1.status, 201);
    assert.equal(r2.status, 201);
    assert.equal(r2.datos.resultado.repetido, true);
    assert.equal(cuenta(at).comandas.length, 1, "cocina recibe el pedido una sola vez");

    // un pedido distinto (otra llave) sí se agrega
    await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body: { ...body, envioId: "3-prueba-xyz789" } });
    assert.equal(cuenta(at).comandas.length, 2);
  });

  test("no se agregan pedidos a una cuenta ya cobrada o liberada (409)", async () => {
    const mozo = await entrar("mozo1", "mozo1");
    const at = await db.abrirAtencion({ mesaId: 62, mozoId: 3, comensales: 2, sede: 1 });
    cuenta(at).estado = "ANULADA";
    const r = await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body: { lineas: [{ pid: 1, cant: 1 }] } });
    assert.equal(r.status, 409);
    assert.equal(cuenta(at).comandas.length, 0);
  });

  test("facturas y boletas llevan contadores separados", async () => {
    const admin = await entrar("admin", "admin");
    const nueva = async (mesa) => {
      const at = await db.abrirAtencion({ mesaId: mesa, mozoId: 3, comensales: 2, sede: 1 });
      await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 1 }], usuarioId: 3 });
      return at;
    };
    const boletaAntes = db.memState.correl[1];
    const f = await pedir("/api/comprobantes", { metodo: "POST", token: admin, body: {
      atencionId: await nueva(63), tipo: "FACTURA", cliente: { nombre: "Empresa SAC", tipo: "RUC", num: "20123456789" },
      pagos: [{ metodo: "Yape", monto: 18 }] } });
    assert.equal(f.status, 201);
    assert.equal(f.datos.comprobante.serie, "F001");
    assert.equal(db.memState.correl[1], boletaAntes, "una factura no consume número de boleta");
    const b = await pedir("/api/comprobantes", { metodo: "POST", token: admin, body: {
      atencionId: await nueva(64), tipo: "BOLETA", pagos: [{ metodo: "Efectivo", monto: 18 }] } });
    assert.equal(b.datos.comprobante.numero, boletaAntes + 1);
  });
});
