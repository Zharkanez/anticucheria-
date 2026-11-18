/**
 * Fotos de productos: se guardan junto al producto (columna imagen_url)
 * al crearlo y al editarlo, y se rechazan valores que no sean imágenes.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

// JPEG mínimo de 1x1 px en data URL.
const FOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////////////////////8AAAsIAAEAAQEBEQD/xAAUAAEAAAAAAAAAAAAAAAAAAAAI/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwBUH//Z";

test.describe("Fotos de productos", async () => {
  let server, base, token;

  test.before(async () => {
    delete process.env.DATABASE_URL;
    const db = await import("../src/db.mjs");
    const { handleApiRequest } = await import("../src/api.mjs");
    await db.initDb();
    server = http.createServer(async (req, res) => {
      if (!(await handleApiRequest(req, res))) res.writeHead(404).end();
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
    token = (await pedir("/api/auth/login", { metodo: "POST", body: { user: "admin", password: "admin" } })).datos.token;
  });

  test.after(() => server && server.close());

  async function pedir(ruta, { metodo = "GET", body } = {}) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (token) headers["Authorization"] = "Bearer " + token;
    const res = await fetch(base + ruta, { method: metodo, headers, body: body ? JSON.stringify(body) : undefined });
    let datos = null;
    try { datos = await res.json(); } catch {}
    return { status: res.status, datos };
  }

  async function producto(id) {
    const r = await pedir("/api/estado");
    return r.datos.s.productos.find((p) => Number(p.id) === Number(id));
  }

  test("al crear un producto con foto, la foto queda guardada", async () => {
    const r = await pedir("/api/productos", { metodo: "POST", body: { id: 900, nombre: "Con foto", cat: 1, precio: 10, img: FOTO } });
    assert.equal(r.status, 201);
    assert.equal((await producto(900)).img, FOTO);
  });

  test("al editar se puede cambiar y quitar la foto", async () => {
    await pedir("/api/productos", { metodo: "POST", body: { id: 900, nombre: "Con foto", cat: 1, precio: 10, img: "assets/img/pancita.jpg" } });
    assert.equal((await producto(900)).img, "assets/img/pancita.jpg");
    await pedir("/api/productos", { metodo: "POST", body: { id: 900, nombre: "Con foto", cat: 1, precio: 10, img: null } });
    assert.equal((await producto(900)).img, null);
  });

  test("se rechaza lo que no es una imagen", async () => {
    const r = await pedir("/api/productos", { metodo: "POST", body: { id: 901, nombre: "Malo", cat: 1, precio: 10, img: "javascript:alert(1)" } });
    assert.equal(r.status, 400);
    assert.equal(await producto(901), undefined);
  });
});
