/**
 * Cada acción queda registrada con quién la hizo (por id), desde qué IP y su categoría,
 * y cada comprobante guarda quién lo cobró. Antes la operación solo guardaba un nombre
 * («Caja», «Administrador») y el id de quien cobraba llegaba al servidor y se descartaba.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Registro de quién hace cada acción", async () => {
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

  test("el comprobante guarda quién lo cobró, aunque el cuerpo diga otra cosa", async () => {
    const admin = await entrar("admin", "admin");
    const at = await db.abrirAtencion({ mesaId: null, nombreRef: "Registro 1", mozoId: 3, comensales: 1, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 14, cant: 1 }], usuarioId: 3 });
    const r = await pedir("/api/comprobantes", { metodo: "POST", token: admin,
      body: { atencionId: at, tipo: "BOLETA", cliente: null, pagos: [{ metodo: "Efectivo", monto: 5 }], usuarioId: 99 } });
    assert.equal(r.status, 201);
    const est = (await pedir("/api/estado", { token: admin })).datos.s;
    const cp = est.comprobantes.find((c) => c.atencionId === at);
    assert.equal(cp.emitidoPor, 1, "debe ser el id de la sesión (admin), no el del cuerpo");
  });

  test("la auditoría de la operación guarda id, IP, categoría y el nombre real", async () => {
    const admin = await entrar("admin", "admin");
    const est = (await pedir("/api/estado", { token: admin })).datos.s;
    const reg = est.auditoria.filter((a) => a.accion === "Comprobante emitido").pop();
    assert.equal(reg.usuarioId, 1);
    assert.equal(reg.usuario, "Cecilia", "ya no dice solo «Caja»");
    assert.equal(reg.categoria, "OPERACION");
    assert.ok(reg.ip, "guarda la IP");
  });

  test("un registro manual y un producto editado también llevan quién los hizo", async () => {
    const admin = await entrar("admin", "admin");
    const m = await pedir("/api/auditoria", { metodo: "POST", token: admin, body: { accion: "Nota", detalle: "Prueba" } });
    assert.equal(m.datos.auditoria.usuarioId, 1);
    await pedir("/api/productos", { metodo: "POST", token: admin, body: { id: 17, nombre: "Choclo con queso", precio: 8, cat: 4, est: "COCINA", estado: "ACTIVO" } });
    const est = (await pedir("/api/estado", { token: admin })).datos.s;
    const reg = est.auditoria.filter((a) => a.accion === "Producto editado").pop();
    assert.equal(reg.usuario, "Cecilia");
    assert.equal(reg.usuarioId, 1);
  });

  test("las tareas internas sin sesión quedan como Sistema y sin id", async () => {
    await db.registrarAuditoria({ accion: "Tarea interna", detalle: "sin petición" });
    const est = await db.getEstado();
    const reg = est.auditoria.filter((a) => a.accion === "Tarea interna").pop();
    assert.equal(reg.usuario, "Sistema");
    assert.equal(reg.usuarioId, null);
  });
});
