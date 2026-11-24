/**
 * Pruebas de seguridad de la API.
 * Levantan la API real en un puerto libre y la atacan como lo haría un extraño.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Seguridad de la API", async () => {
  let server, base, db;

  test.before(async () => {
    delete process.env.DATABASE_URL;
    db = await import("../src/db.mjs");
    const { handleApiRequest } = await import("../src/api.mjs");
    await db.initDb();
    server = http.createServer(async (req, res) => {
      const atendido = await handleApiRequest(req, res);
      if (!atendido) res.writeHead(404).end();
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  test.after(() => server && server.close());

  async function pedir(ruta, { metodo = "GET", body, token } = {}) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (token) headers["Authorization"] = "Bearer " + token;
    const res = await fetch(base + ruta, { method: metodo, headers, body: body ? JSON.stringify(body) : undefined });
    let datos = null;
    try { datos = await res.json(); } catch {}
    return { status: res.status, datos };
  }

  async function entrar(user, password) {
    const r = await pedir("/api/auth/login", { metodo: "POST", body: { user, password } });
    return r.datos && r.datos.token;
  }

  test("sin sesión no se puede reiniciar la base", async () => {
    const r = await pedir("/api/reset", { metodo: "POST" });
    assert.equal(r.status, 401);
  });

  test("sin sesión no se ve el estado (ventas, usuarios, auditoría)", async () => {
    const r = await pedir("/api/estado");
    assert.equal(r.status, 401);
  });

  test("sin sesión no se pueden crear usuarios ni productos", async () => {
    const u = await pedir("/api/usuarios", { metodo: "POST", body: { user: "intruso", password: "12345", rol: "ADMIN", sede: 1 } });
    assert.equal(u.status, 401);
    const p = await pedir("/api/productos", { metodo: "POST", body: { nombre: "x", precio: 1, cat: 1 } });
    assert.equal(p.status, 401);
  });

  test("sin sesión no se abre el canal de tiempo real", async () => {
    const r = await pedir("/api/events");
    assert.equal(r.status, 401);
  });

  test("un token inventado o alterado se rechaza", async () => {
    const r1 = await pedir("/api/estado", { token: "abc.def" });
    assert.equal(r1.status, 401);
    const bueno = await entrar("mozo1", "mozo1");
    // El token es aleatorio (256 bits) y el rol se lee de la base: cambiar un carácter no sirve de nada
    const ultimo = bueno.slice(-1) === "A" ? "B" : "A";
    const falso = bueno.slice(0, -1) + ultimo;
    const r2 = await pedir("/api/reset", { metodo: "POST", token: falso });
    assert.equal(r2.status, 401);
    // Y los tokens del formato anterior (payload.firma con rol dentro) tampoco
    const viejo = Buffer.from(JSON.stringify({ id: 1, rol: "ADMIN", exp: Date.now() + 1e6 })).toString("base64url") + ".firma";
    assert.equal((await pedir("/api/estado", { token: viejo })).status, 401);
  });

  test("las contraseñas comodín ya no funcionan", async () => {
    for (const [u, p] of [["admin", "123456"], ["admin", "admin123"], ["admin", "administrador"],
                          ["mozo1", "mozo123"], ["mozo1", "mozo"], ["cocina1", "123456"],
                          ["administrador", "admin"]]) {
      const r = await pedir("/api/auth/login", { metodo: "POST", body: { user: u, password: p } });
      assert.equal(r.status, 401, `${u}/${p} no debería entrar`);
    }
  });

  test("el login correcto entrega un token y con él se ve el estado", async () => {
    const token = await entrar("admin", "admin");
    assert.ok(token, "debe entregar token");
    const r = await pedir("/api/estado", { token });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.datos.s.mesas));
    for (const u of r.datos.s.usuarios) {
      assert.equal(u.clave, undefined, "el estado no debe incluir contraseñas ni hashes");
      assert.equal(u.password_hash, undefined);
    }
  });

  test("un mozo no puede hacer tareas de administración", async () => {
    const token = await entrar("mozo1", "mozo1");
    assert.equal((await pedir("/api/reset", { metodo: "POST", token })).status, 403);
    assert.equal((await pedir("/api/usuarios", { metodo: "POST", token, body: { user: "x", password: "12345", rol: "ADMIN", sede: 1 } })).status, 403);
    assert.equal((await pedir("/api/productos/1", { metodo: "DELETE", token })).status, 403);
    assert.equal((await pedir("/api/comprobantes", { metodo: "POST", token, body: {} })).status, 403);
  });

  test("cocina no puede abrir mesas ni anular ítems", async () => {
    const token = await entrar("cocina1", "cocina1");
    assert.equal((await pedir("/api/atenciones", { metodo: "POST", token, body: { mesaId: 3 } })).status, 403);
    assert.equal((await pedir("/api/items/anular", { metodo: "POST", token, body: { id: 1, motivo: "x" } })).status, 403);
  });

  test("la auditoría registra a quien tiene la sesión, no al nombre que manda el navegador", async () => {
    const token = await entrar("mozo1", "mozo1");
    const r = await pedir("/api/auditoria", { metodo: "POST", token, body: { accion: "Prueba", detalle: "suplantación", usuario: "Cecilia" } });
    assert.equal(r.status, 201);
    assert.equal(r.datos.auditoria.usuario, "Carlos");
  });

  test("un admin no puede borrar su propia cuenta", async () => {
    const token = await entrar("admin", "admin");
    const r = await pedir("/api/usuarios/1", { metodo: "DELETE", token });
    assert.equal(r.status, 400);
  });
});
