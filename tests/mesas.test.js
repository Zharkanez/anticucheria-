/**
 * Mesas y cancelaciones del mozo.
 *  - Única regla de tiempo: una mesa ocupada SIN pedidos se libera a los 20 minutos.
 *    Una mesa con pedidos no se libera sola (aunque pasen horas).
 *  - El mozo cancela pedidos ya tomados: lo no iniciado se anula al momento y lo que ya
 *    está en cocina queda como solicitud. Administración recibe una notificación.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Mesas y cancelaciones", async () => {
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
  async function entrar(user, password) {
    return (await pedir("/api/auth/login", { metodo: "POST", body: { user, password } })).datos.token;
  }
  const buscar = (id) => db.memState.atenciones.find((a) => a.id === id);
  const items = (id) => buscar(id).comandas.flatMap((c) => c.items);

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

  test("el límite para una mesa sin pedidos es de 20 minutos", () => {
    assert.equal(db.MESA_SIN_PEDIDO_MS, 20 * 60 * 1000);
  });

  test("solo se libera la mesa sin pedidos que pasó los 20 minutos", async () => {
    const ahora = Date.now();
    const vacia = await db.abrirAtencion({ mesaId: 20, mozoId: 1, comensales: 2, sede: 1 });
    const vaciaReciente = await db.abrirAtencion({ mesaId: 21, mozoId: 1, comensales: 2, sede: 1 });
    const conPedido = await db.abrirAtencion({ mesaId: 22, mozoId: 1, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: conPedido, lineas: [{ pid: 1, cant: 1 }], usuarioId: 1 });
    const llevar = await db.abrirAtencion({ mesaId: null, mozoId: 1, nombreRef: "Juan", sede: 1 });

    buscar(vacia).abiertaEn = ahora - 21 * 60000;
    buscar(vaciaReciente).abiertaEn = ahora - 19 * 60000;
    buscar(conPedido).abiertaEn = ahora - 5 * 60 * 60000;           // 5 horas: NO se libera
    buscar(conPedido).comandas.forEach((c) => { c.creadaEn = ahora - 5 * 60 * 60000; });
    buscar(llevar).abiertaEn = ahora - 5 * 60 * 60000;

    const liberadas = await db.liberarMesasVencidas(ahora);
    assert.deepEqual(liberadas.map((l) => l.id), [vacia]);
    assert.equal(buscar(vacia).estado, "ANULADA");
    assert.equal(buscar(vaciaReciente).estado, "ABIERTA");
    assert.equal(buscar(conPedido).estado, "ABIERTA");
    assert.equal(buscar(llevar).estado, "ABIERTA");

    const estado = await db.getEstado();
    assert.ok(!estado.atenciones.some((a) => a.mesaId === 20), "la mesa 20 queda libre");
    assert.ok(estado.auditoria.some((x) => x.accion === "Mesa liberada automáticamente"));
  });

  test("el mozo cancela: lo pendiente se anula y lo que está en cocina queda como solicitud", async () => {
    const mozo = await entrar("mozo1", "mozo1");
    const at = await db.abrirAtencion({ mesaId: 23, mozoId: 4, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 1 }, { pid: 2, cant: 1 }], usuarioId: 4 });
    const [pendiente, enCocina] = items(at);
    await db.moverItems({ ids: [enCocina.id], nuevoEstado: "EN_PREPARACION" });

    const r = await pedir("/api/items/cancelar", {
      metodo: "POST", token: mozo, body: { ids: [pendiente.id, enCocina.id], motivo: "No hay (se acabó)" }
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.datos.anulados, [pendiente.id]);
    assert.deepEqual(r.datos.solicitados, [enCocina.id]);
    assert.equal(pendiente.estado, "ANULADO");
    assert.equal(enCocina.estado, "EN_PREPARACION", "lo que está en cocina espera a administración");

    const estado = await db.getEstado();
    const solicitud = estado.notificaciones.find((n) => n.tipo === "CANCELACION" && n.itemIds.includes(enCocina.id));
    const aviso = estado.notificaciones.find((n) => n.tipo === "AVISO" && n.itemIds.includes(pendiente.id));
    assert.ok(solicitud && solicitud.estado === "PENDIENTE");
    assert.ok(aviso && aviso.motivo === "No hay (se acabó)");

    // El mozo no puede aprobar su propia solicitud
    assert.equal((await pedir(`/api/notificaciones/${solicitud.id}/resolver`, {
      metodo: "POST", token: mozo, body: { accion: "APROBAR" } })).status, 403);

    // Administración la aprueba y el ítem se anula
    const admin = await entrar("admin", "admin");
    const ok = await pedir(`/api/notificaciones/${solicitud.id}/resolver`, {
      metodo: "POST", token: admin, body: { accion: "APROBAR" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.datos.estado, "APROBADA");
    assert.equal(enCocina.estado, "ANULADO");
  });

  test("administración puede rechazar una solicitud y el ítem sigue en cocina", async () => {
    const mozo = await entrar("mozo1", "mozo1");
    const admin = await entrar("admin", "admin");
    const at = await db.abrirAtencion({ mesaId: 24, mozoId: 4, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 2 }], usuarioId: 4 });
    const [it] = items(at);
    await db.moverItems({ ids: [it.id], nuevoEstado: "EN_PREPARACION" });
    await db.moverItems({ ids: [it.id], nuevoEstado: "LISTO" });

    const r = await pedir("/api/items/cancelar", {
      metodo: "POST", token: mozo, body: { ids: [it.id], motivo: "El cliente cambió su pedido" } });
    const nid = r.datos.notificaciones[0];
    const no = await pedir(`/api/notificaciones/${nid}/resolver`, {
      metodo: "POST", token: admin, body: { accion: "RECHAZAR" } });
    assert.equal(no.datos.estado, "RECHAZADA");
    assert.equal(it.estado, "LISTO");
  });

  test("una mesa cuyos pedidos se cancelaron todos vuelve a contar 20 minutos sin pedido", async () => {
    const ahora = Date.now();
    const at = await db.abrirAtencion({ mesaId: 25, mozoId: 4, comensales: 2, sede: 1 });
    await db.agregarComanda({ atencionId: at, lineas: [{ pid: 1, cant: 1 }], usuarioId: 4 });
    buscar(at).abiertaEn = ahora - 60 * 60000;
    buscar(at).comandas[0].creadaEn = ahora - 60 * 60000;
    await db.cancelarItems({ ids: [items(at)[0].id], motivo: "No hay", usuario: "Mozo", rol: "MOZO" });
    assert.deepEqual(await db.liberarMesasVencidas(ahora), [], "recién cancelado: aún no se libera");
    const liberadas = await db.liberarMesasVencidas(ahora + 21 * 60000);
    assert.ok(liberadas.some((l) => l.id === at));
  });

  test("una mesa nunca tiene dos cuentas abiertas: abrirla otra vez devuelve la misma", async () => {
    const primera = await db.abrirAtencion({ mesaId: 26, mozoId: 3, comensales: 2, sede: 1 });
    const segunda = await db.abrirAtencion({ mesaId: 26, mozoId: 4, comensales: 2, sede: 1 });
    assert.equal(segunda, primera);
    const abiertas = db.memState.atenciones.filter((a) => a.mesaId === 26 && a.estado === "ABIERTA");
    assert.equal(abiertas.length, 1);
  });

  test("si la mesa sin pedidos ya venció, abrirla crea una cuenta nueva", async () => {
    const vieja = await db.abrirAtencion({ mesaId: 27, mozoId: 3, comensales: 2, sede: 1 });
    buscar(vieja).abiertaEn = Date.now() - 21 * 60000;
    const nueva = await db.abrirAtencion({ mesaId: 27, mozoId: 3, comensales: 2, sede: 1 });
    assert.notEqual(nueva, vieja);
    assert.equal(buscar(vieja).estado, "ANULADA");
  });
});
