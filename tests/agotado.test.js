/**
 * Botón rápido de "Agotado" (control de cambios CC-001). Nació de un defecto real: el botón
 * solo cambiaba la pantalla y la siguiente sincronización lo devolvía a "Activo".
 * Ahora se guarda en el servidor; admin, cocina y mozo pueden usarlo.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Botón de agotado", async () => {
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

  test("admin marca un producto como agotado y sigue agotado al volver a cargar", async () => {
    const admin = await entrar("admin", "admin");
    const r = await pedir("/api/productos/6/estado", { metodo: "POST", token: admin, body: { estado: "AGOTADO" } });
    assert.equal(r.status, 200);
    const estado = await db.getEstado();
    assert.equal(estado.productos.find((p) => p.id === 6).porSede[1], "AGOTADO", "se agota solo en la sede del admin");
    assert.notEqual(estado.productos.find((p) => p.id === 6).porSede[2], "AGOTADO", "la otra sede no se toca");
    assert.ok(estado.auditoria.some((a) => a.accion === "Producto agotado"));
    await pedir("/api/productos/6/estado", { metodo: "POST", token: admin, body: { estado: "ACTIVO" } });
  });

  test("cocina y mozo también pueden marcar agotado y reactivar", async () => {
    for (const [u, p] of [["cocina1", "cocina1"], ["mozo1", "mozo1"]]) {
      const t = await entrar(u, p);
      const r = await pedir("/api/productos/4/estado", { metodo: "POST", token: t, body: { estado: "AGOTADO" } });
      assert.equal(r.status, 200, u);
      const vuelta = await pedir("/api/productos/4/estado", { metodo: "POST", token: t, body: { estado: "ACTIVO" } });
      assert.equal(vuelta.datos.producto.estado, "ACTIVO", u);
    }
  });

  test("no acepta otros estados ni funciona sin sesión", async () => {
    const cocina = await entrar("cocina1", "cocina1");
    assert.equal((await pedir("/api/productos/4/estado", { metodo: "POST", token: cocina, body: { estado: "INACTIVO" } })).status, 400);
    assert.equal((await pedir("/api/productos/4/estado", { metodo: "POST", body: { estado: "AGOTADO" } })).status, 401);
  });

  test("un producto archivado no se puede reactivar con este botón", async () => {
    db.memState.productos.find((p) => p.id === 5).estado = "INACTIVO";
    const admin = await entrar("admin", "admin");
    assert.equal((await pedir("/api/productos/5/estado", { metodo: "POST", token: admin, body: { estado: "ACTIVO" } })).status, 404);
  });
});
