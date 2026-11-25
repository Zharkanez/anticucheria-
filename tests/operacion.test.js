/**
 * Operación por sede (v4): cada administrador ve solo su sede, la caja cerrada impide pedir,
 * pedidos fuera de carta con precio, código único de pedido, historial, liberar mesa,
 * sedes administradas por el superadmin y vigencia del código en minutos.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test.describe("Operación por sede", async () => {
  let server, base, db;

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
  test.beforeEach(async () => (await import("../src/seguridad.mjs")).limpiarLimitador());

  async function pedir(ruta, { metodo = "GET", body, token } = {}) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (token) headers["Authorization"] = "Bearer " + token;
    const res = await fetch(base + ruta, { method: metodo, headers, body: body ? JSON.stringify(body) : undefined });
    let datos = null;
    try { datos = await res.json(); } catch {}
    return { status: res.status, datos };
  }
  const entrar = async (u, p = u) => (await pedir("/api/auth/login", { metodo: "POST", body: { user: u, password: p } })).datos.token;
  const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());

  test("cada pedido recibe un código único sede-fecha-correlativo", async () => {
    const mozo = await entrar("mozo1");
    const a = await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 2, comensales: 2 } });
    const b = await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 3, comensales: 2 } });
    const ats = db.memState.atenciones.filter(x => [a.datos.id, b.datos.id].includes(x.id));
    assert.equal(ats.length, 2);
    for (const x of ats) assert.match(x.codigo, /^SP-\d{6}-\d{4}$/);
    assert.notEqual(ats[0].codigo, ats[1].codigo);
    const fecha = hoy().slice(2).replace(/-/g, "");
    assert.ok(ats.every(x => x.codigo.includes(fecha)), "la fecha del código es la de Lima");
  });

  test("pedido fuera de carta: el mozo pone el precio; se valida lo que llega", async () => {
    const mozo = await entrar("mozo1");
    const at = (await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 5, comensales: 2 } })).datos.id;
    const ok = await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo,
      body: { lineas: [{ libre: "Anticucho de pescado", cant: 2, precio: 20 }, { pid: 1, cant: 1, precio: 1 }], envioId: "fc-1" } });
    assert.equal(ok.status, 201, JSON.stringify(ok.datos));
    const items = ok.datos.resultado.items;
    assert.equal(items[0].precio, 20);
    assert.equal(items[0].precioDef, true);
    assert.equal(items[1].precio, 18, "el precio de un plato de carta lo pone el servidor, no la tablet");
    for (const mala of [[{ libre: "", cant: 1, precio: 5 }], [{ libre: "X", cant: 0, precio: 5 }], [{ libre: "X", cant: 1, precio: -3 }], [{ pid: 999, cant: 1 }], []]) {
      assert.equal((await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body: { lineas: mala } })).status, 400, JSON.stringify(mala));
    }
  });

  test("con la caja cerrada el mozo no puede abrir mesas ni enviar pedidos", async () => {
    const admin = await entrar("admin");
    const mozo = await entrar("mozo1");
    const at = (await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 8, comensales: 2 } })).datos.id;
    // Se cobran las cuentas que impiden cerrar la caja de forma limpia: aquí basta con cerrarla
    assert.equal((await pedir("/api/caja/cerrar", { metodo: "POST", token: admin, body: { contado: 0 } })).status, 200);
    const abrir = await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 9 } });
    assert.equal(abrir.status, 409);
    assert.match(abrir.datos.error, /caja/i);
    const enviar = await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body: { lineas: [{ pid: 1, cant: 1 }] } });
    assert.equal(enviar.status, 409);
    // La otra sede sigue trabajando
    const mozo3 = await entrar("mozo3");
    assert.equal((await pedir("/api/atenciones", { metodo: "POST", token: mozo3, body: { mesaId: 16 } })).status, 201);
    assert.equal((await pedir("/api/caja/abrir", { metodo: "POST", token: admin, body: { inicial: 200 } })).status, 201);
    assert.equal((await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body: { lineas: [{ pid: 1, cant: 1 }] } })).status, 201);
  });

  test("el mozo libera una mesa sin pedidos, pero no una con consumo", async () => {
    const mozo = await entrar("mozo2");
    const vacia = (await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 10 } })).datos.id;
    const r = await pedir(`/api/atenciones/${vacia}/liberar`, { metodo: "POST", token: mozo });
    assert.equal(r.status, 200);
    assert.equal(db.memState.atenciones.find(a => a.id === vacia).estado, "ANULADA");
    const conPedido = (await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 12 } })).datos.id;
    await pedir(`/api/atenciones/${conPedido}/comandas`, { metodo: "POST", token: mozo, body: { lineas: [{ pid: 2, cant: 1 }] } });
    assert.equal((await pedir(`/api/atenciones/${conPedido}/liberar`, { metodo: "POST", token: mozo })).status, 409);
    const cocina = await entrar("cocina1");
    assert.equal((await pedir(`/api/atenciones/${conPedido}/liberar`, { metodo: "POST", token: cocina })).status, 403);
  });

  test("el administrador solo ve y opera su sede", async () => {
    const admin = await entrar("admin");    // Sáenz Peña
    const s = (await pedir("/api/estado", { token: admin })).datos.s;
    for (const k of ["mesas", "atenciones", "comprobantes", "usuarios", "notificaciones", "auditoria"]) {
      assert.ok(s[k].every(x => x.sede === undefined || x.sede === null || Number(x.sede) === 1), `${k} solo de su sede`);
    }
    assert.deepEqual(Object.keys(s.jornada), ["1"]);
    assert.ok(s.sedes.every(x => x.id === 1));
    assert.equal(s.usuarios.find(u => u.user === "admin").multi, false);
    // Una cuenta de Fernandini no se puede tocar desde Sáenz Peña
    const mozo3 = await entrar("mozo3");
    const ajena = (await pedir("/api/atenciones", { metodo: "POST", token: mozo3, body: { mesaId: 17 } })).datos.id;
    await pedir(`/api/atenciones/${ajena}/comandas`, { metodo: "POST", token: mozo3, body: { lineas: [{ pid: 14, cant: 1 }] } });
    assert.equal((await pedir("/api/comprobantes", { metodo: "POST", token: admin, body: { atencionId: ajena, tipo: "BOLETA", pagos: [{ metodo: "Efectivo", monto: 5 }] } })).status, 403);
    assert.equal((await pedir(`/api/atenciones/${ajena}/comandas`, { metodo: "POST", token: admin, body: { lineas: [{ pid: 1, cant: 1 }] } })).status, 403);
    assert.equal((await pedir("/api/atenciones", { metodo: "POST", token: admin, body: { mesaId: 18 } })).status, 403);
    // Crea personal solo para su sede, aunque pida otra
    const nuevo = await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "mozo.sp", nombres: "Pablo", rol: "MOZO", sede: 2 } });
    assert.equal(nuevo.datos.user.sede, 1);
    // No ve ni gestiona personal de la otra sede
    const cuentas = (await pedir("/api/cuentas", { token: admin })).datos.cuentas;
    assert.ok(cuentas.every(c => c.sede === 1));
    assert.equal((await pedir("/api/usuarios/7/restablecer", { metodo: "POST", token: admin })).status, 403);
  });

  test("agotar o desactivar un plato o insumo afecta solo a la sede propia", async () => {
    const admin = await entrar("admin");
    const admin2 = await entrar("admin2");
    assert.equal((await pedir("/api/productos/3/estado", { metodo: "POST", token: admin, body: { estado: "OCULTO" } })).status, 200);
    const s1 = (await pedir("/api/estado", { token: admin })).datos.s;
    const s2 = (await pedir("/api/estado", { token: admin2 })).datos.s;
    assert.equal(s1.productos.find(p => p.id === 3).estado, "OCULTO");
    assert.equal(s2.productos.find(p => p.id === 3).estado, "ACTIVO");
    // En Sáenz Peña ya no se puede pedir
    const mozo = await entrar("mozo1");
    const at = (await pedir("/api/atenciones", { metodo: "POST", token: mozo, body: { mesaId: 13 } })).datos.id;
    assert.equal((await pedir(`/api/atenciones/${at}/comandas`, { metodo: "POST", token: mozo, body: { lineas: [{ pid: 3, cant: 1 }] } })).status, 409);
    await pedir("/api/productos/3/estado", { metodo: "POST", token: admin, body: { estado: "ACTIVO" } });

    assert.equal((await pedir("/api/insumos/5/sede", { metodo: "POST", token: admin2, body: { activo: false } })).status, 200);
    const i1 = (await pedir("/api/estado", { token: admin })).datos.s.insumos.find(i => i.id === 5);
    const i2 = (await pedir("/api/estado", { token: admin2 })).datos.s.insumos.find(i => i.id === 5);
    assert.equal(i1.activo, true);
    assert.equal(i2.activo, false);
  });

  test("historial de pedidos: filtra por fecha, estado y texto; detalle solo de la sede propia", async () => {
    const admin = await entrar("admin");
    const r = await pedir(`/api/pedidos?desde=${hoy()}&hasta=${hoy()}`, { token: admin });
    assert.equal(r.status, 200);
    assert.ok(r.datos.pedidos.length > 0);
    assert.ok(r.datos.pedidos.every(p => p.sede === 1 && /^SP-/.test(p.codigo)));
    const cod = r.datos.pedidos[0].codigo;
    const porCodigo = await pedir(`/api/pedidos?desde=${hoy()}&q=${cod}`, { token: admin });
    assert.deepEqual(porCodigo.datos.pedidos.map(p => p.codigo), [cod]);
    const anulados = await pedir(`/api/pedidos?desde=${hoy()}&estado=ANULADA`, { token: admin });
    assert.ok(anulados.datos.pedidos.every(p => p.estado === "ANULADA"));
    const det = await pedir(`/api/pedidos/${r.datos.pedidos[0].id}`, { token: admin });
    assert.equal(det.status, 200);
    assert.ok(Array.isArray(det.datos.rondas));
    const ajeno = db.memState.atenciones.find(a => a.sede === 2);
    assert.equal((await pedir(`/api/pedidos/${ajeno.id}`, { token: admin })).status, 404);
    assert.equal((await pedir(`/api/pedidos?desde=2026-13-40`, { token: admin })).status, 400, "una fecha imposible se rechaza");
    assert.equal((await pedir("/api/pedidos", { token: await entrar("mozo1") })).status, 403);
    const desde = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date(Date.now() - 30 * 86400000));
    const comp = await pedir(`/api/comprobantes?desde=${desde}&hasta=${hoy()}`, { token: admin });
    assert.equal(comp.status, 200);
    assert.ok(comp.datos.comprobantes.length > 0 && comp.datos.comprobantes.every(c => c.sede === 1));
    assert.equal((await pedir(`/api/comprobantes?desde=2020-01-01&hasta=${hoy()}`, { token: admin })).status, 400, "más de un año se rechaza");
  });

  test("superadmin: crea una sede con mesas y series, y la desactiva con reglas", async () => {
    const sup = await entrar("super");
    const mala = await pedir("/api/super/sedes", { metodo: "POST", token: sup, body: { nombre: "X", dir: "Y", apertura: "16:00", cierre: "23:00", codigo: "1", zonas: [{ nombre: "Salón", mesas: 4 }] } });
    assert.equal(mala.status, 400);
    const r = await pedir("/api/super/sedes", { metodo: "POST", token: sup, body: {
      nombre: "La Perla", codigo: "lp", dir: "Av. La Paz 300, La Perla", telefono: "+51 999 111 222", apertura: "16:00", cierre: "23:30",
      zonas: [{ nombre: "Salón", mesas: 6 }, { nombre: "Terraza", mesas: 3 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const sede = r.datos.sede;
    assert.equal(sede.codigo, "LP");
    assert.equal(sede.serie, "B003");
    assert.deepEqual(sede.zonas, ["Salón", "Terraza"]);
    assert.equal(db.memState.mesas.filter(m => m.sede === sede.id).length, 9);
    assert.equal((await pedir("/api/super/sedes", { metodo: "POST", token: sup, body: { nombre: "Otra", codigo: "LP", dir: "Z", apertura: "16:00", cierre: "23:00", zonas: [{ nombre: "S", mesas: 2 }] } })).status, 409);

    // Administrador para la sede nueva
    const adm = await pedir("/api/usuarios", { metodo: "POST", token: sup, body: { user: "admin.lp", nombres: "Teresa", rol: "ADMIN", sede: sede.id } });
    assert.equal(adm.status, 201);
    await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "admin.lp", codigo: adm.datos.codigo, password: "Parrilla-Perla-77" } });
    const tLp = await entrar("admin.lp", "Parrilla-Perla-77");
    assert.ok(tLp);
    // Sede con caja abierta no se desactiva; cerrada sí, y su personal pierde el acceso
    await pedir("/api/caja/abrir", { metodo: "POST", token: tLp, body: { inicial: 100 } });
    assert.equal((await pedir(`/api/super/sedes/${sede.id}/estado`, { metodo: "POST", token: sup, body: { activa: false } })).status, 409);
    await pedir("/api/caja/cerrar", { metodo: "POST", token: tLp, body: { contado: 100 } });
    assert.equal((await pedir(`/api/super/sedes/${sede.id}/estado`, { metodo: "POST", token: sup, body: { activa: false } })).status, 200);
    assert.equal((await pedir("/api/estado", { token: tLp })).status, 401, "su sesión deja de valer");
    assert.equal((await pedir("/api/auth/login", { metodo: "POST", body: { user: "admin.lp", password: "Parrilla-Perla-77" } })).status, 401);
    assert.equal((await pedir(`/api/super/sedes/${sede.id}/estado`, { metodo: "POST", token: sup, body: { activa: true } })).status, 200);
    assert.ok(await entrar("admin.lp", "Parrilla-Perla-77"));

    // El resumen en vivo incluye todas las sedes
    const panel = (await pedir("/api/super/estado", { token: sup })).datos.s;
    assert.ok(panel.operacion.some(o => o.sede.id === 1) && panel.operacion.some(o => o.sede.id === sede.id));
    assert.ok(panel.operacion.every(o => typeof o.ventas.total === "number"));
  });

  test("la vigencia del código se configura en minutos", async () => {
    const sup = await entrar("super");
    assert.equal((await pedir("/api/super/seguridad", { metodo: "POST", token: sup, body: { codigoMinutos: 2 } })).status, 400);
    assert.equal((await pedir("/api/super/seguridad", { metodo: "POST", token: sup, body: { codigoMinutos: 30 } })).status, 200);
    const admin = await entrar("admin");
    const r = await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "mozo.min", nombres: "Iván", rol: "MOZO" } });
    const minutos = (r.datos.expira - Date.now()) / 60000;
    assert.ok(minutos > 29 && minutos <= 30, `vence en ${minutos} min`);
    await pedir("/api/super/seguridad", { metodo: "POST", token: sup, body: { codigoMinutos: 1440 } });
  });

  test("la auditoría del administrador muestra solo su sede", async () => {
    const admin2 = await entrar("admin2");
    const r = await pedir(`/api/auditoria?desde=${Date.now() - 86400000}&hasta=${Date.now() + 1000}`, { token: admin2 });
    assert.equal(r.status, 200);
    assert.ok(r.datos.registros.length > 0);
    assert.ok(r.datos.registros.every(a => Number(a.sede) === 2));
  });
});
