/**
 * Auditoría: búsqueda por fechas en la base de datos.
 * También cubre un defecto real: se cargaban los 200 registros más ANTIGUOS,
 * así que pasados los 200 los movimientos nuevos no aparecían.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Auditoría por fechas", async () => {
  let db, server, base;
  const DIA = 86400000;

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
    const ahora = Date.now();
    db.memState.auditoria.push(
      { id: 9001, usuario: "Carlos", accion: "Ítem anulado", detalle: "Mesa 04 · Rachi", cuando: ahora - 3 * DIA, sede: 1 },
      { id: 9002, usuario: "Ana", accion: "Precio asignado", detalle: "Mesa 07", cuando: ahora - 1 * DIA, sede: 1 },
      { id: 9003, usuario: "Carlos", accion: "Pedido cancelado", detalle: "Mesa 02", cuando: ahora, sede: 1 }
    );
  });
  test.after(() => server.close());

  test("filtra por rango de fechas, lo más reciente primero", async () => {
    const r = await db.buscarAuditoria({ desde: Date.now() - 2 * DIA, hasta: Date.now() + 1000 });
    const ids = r.registros.map((a) => a.id);
    assert.ok(ids.includes(9002) && ids.includes(9003));
    assert.ok(!ids.includes(9001), "lo de hace 3 días queda fuera");
    assert.ok(ids.indexOf(9003) < ids.indexOf(9002), "orden: más reciente primero");
  });

  test("busca también por texto dentro del rango", async () => {
    const r = await db.buscarAuditoria({ desde: Date.now() - 5 * DIA, hasta: Date.now() + 1000, q: "carlos" });
    assert.deepEqual(r.registros.map((a) => a.id).filter((id) => id > 9000).sort(), [9001, 9003]);
  });

  test("por la API: admin y caja pueden buscar; mozo no; rango inválido da 400", async () => {
    const desde = Date.now() - DIA, hasta = Date.now() + 1000;
    for (const [u, p] of [["admin", "admin"], ["caja", "caja"]]) {
      const r = await pedir(`/api/auditoria?desde=${desde}&hasta=${hasta}`, { token: await entrar(u, p) });
      assert.equal(r.status, 200, u);
      assert.ok(r.datos.registros.some((a) => a.id === 9003));
    }
    assert.equal((await pedir(`/api/auditoria?desde=${desde}&hasta=${hasta}`, { token: await entrar("mozo1", "mozo1") })).status, 403);
    assert.equal((await pedir(`/api/auditoria?desde=${hasta}&hasta=${desde}`, { token: await entrar("admin", "admin") })).status, 400);
  });
});
