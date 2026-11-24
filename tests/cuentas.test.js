/**
 * Pruebas de seguridad de cuentas (v3): superadmin, códigos de un solo uso, política de
 * contraseñas, bloqueo por intentos, sesiones revocables, CSRF, separación de roles.
 * Levantan la API real y la atacan como lo haría un extraño o un empleado curioso.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");

test.describe("Cuentas y credenciales", async () => {
  let server, base, db, cuentas;

  test.before(async () => {
    delete process.env.DATABASE_URL;
    db = await import("../src/db.mjs");
    cuentas = await import("../src/cuentas.mjs");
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
  // Cada prueba empieza con el limitador por IP limpio (todas salen de 127.0.0.1)
  test.beforeEach(async () => (await import("../src/seguridad.mjs")).limpiarLimitador());

  async function pedir(ruta, { metodo = "GET", body, token, cookie, csrf = false } = {}) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (token) headers["Authorization"] = "Bearer " + token;
    if (cookie) headers["Cookie"] = cookie;
    if (csrf) headers["X-Requested-With"] = "cecis";
    const res = await fetch(base + ruta, { method: metodo, headers, body: body ? JSON.stringify(body) : undefined });
    let datos = null;
    try { datos = await res.json(); } catch {}
    return { status: res.status, datos, headers: res.headers };
  }
  const entrar = async (user, password) => (await pedir("/api/auth/login", { metodo: "POST", body: { user, password } })).datos?.token;

  async function crearYActivar(tokenAdmin, user, rol = "MOZO", clave = "Fogon-Chalaco-2026") {
    const r = await pedir("/api/usuarios", { metodo: "POST", token: tokenAdmin, body: { user, nombres: "Prueba", rol, sede: 1 } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const c = await pedir("/api/auth/canjear", { metodo: "POST", body: { user, codigo: r.datos.codigo, password: clave } });
    assert.equal(c.status, 200, JSON.stringify(c.datos));
    return { id: r.datos.user.id, token: c.datos.token };
  }

  test("crear una cuenta NO acepta contraseña: devuelve un código de un solo uso", async () => {
    const admin = await entrar("admin", "admin");
    const conClave = await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "con.clave", nombres: "X", rol: "MOZO", sede: 1, password: "Algo-Seguro-123" } });
    assert.equal(conClave.status, 400);
    const r = await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "nuevo.mozo", nombres: "Nuevo", rol: "MOZO", sede: 1 } });
    assert.equal(r.status, 201);
    assert.match(r.datos.codigo, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(r.datos.user.estadoCuenta, "PENDIENTE");
    // Una cuenta pendiente no puede entrar con nada
    assert.equal((await pedir("/api/auth/login", { metodo: "POST", body: { user: "nuevo.mozo", password: r.datos.codigo } })).status, 401);
    // La ruta antigua para fijar contraseñas ajenas ya no existe
    assert.equal((await pedir(`/api/usuarios/${r.datos.user.id}/password`, { metodo: "POST", token: admin, body: { password: "Algo-Seguro-123" } })).status, 410);
  });

  test("la política rechaza contraseñas débiles sin gastar el código", async () => {
    const admin = await entrar("admin", "admin");
    const r = await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "luis.quispe", nombres: "Luis", apellidos: "Quispe", rol: "MOZO", sede: 1 } });
    const codigo = r.datos.codigo;
    for (const mala of ["corta1", "soloLetrasLargas", "1234567890", "anticucho1", "luis.quispe2026", "Quispe20261", "aaaaaaaaaaaa"]) {
      const c = await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "luis.quispe", codigo, password: mala } });
      assert.equal(c.status, 422, `«${mala}» debería rechazarse`);
    }
    // Tras 7 rechazos por política el código sigue sirviendo (no se contaron como intentos)
    const ok = await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "luis.quispe", codigo: codigo.toLowerCase().replace(/-/g, " "), password: "Parrilla-Fuego-77" } });
    assert.equal(ok.status, 200);
    assert.ok(ok.datos.token, "canjear deja la sesión iniciada");
  });

  test("un código se anula tras 5 intentos equivocados y vence con el tiempo", async () => {
    const admin = await entrar("admin", "admin");
    const r = await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "intentos", nombres: "Intentos", rol: "COCINA", sede: 1 } });
    for (let i = 0; i < 5; i++) {
      const c = await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "intentos", codigo: "AAAA-BBBB-CCCC", password: "Fogon-Chalaco-2026" } });
      assert.equal(c.status, 400);
    }
    const tarde = await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "intentos", codigo: r.datos.codigo, password: "Fogon-Chalaco-2026" } });
    assert.equal(tarde.status, 400, "el código correcto ya no sirve tras 5 fallos");

    // Vencimiento: se adelanta el reloj del código
    const r2 = await pedir(`/api/usuarios/${r.datos.user.id}/restablecer`, { metodo: "POST", token: admin });
    const u = db.memState.usuarios.find(x => x.user === "intentos");
    u.codigo.expira = Date.now() - 1000;
    const vencido = await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "intentos", codigo: r2.datos.codigo, password: "Fogon-Chalaco-2026" } });
    assert.equal(vencido.status, 400);
    // Mismo mensaje para usuario inexistente: no se puede averiguar quién existe
    const fantasma = await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "no.existe", codigo: r2.datos.codigo, password: "Fogon-Chalaco-2026" } });
    assert.equal(fantasma.datos.error, vencido.datos.error);
  });

  test("varios intentos fallidos bloquean la cuenta; restablecer acceso la desbloquea", async () => {
    const admin = await entrar("admin", "admin");
    const { id } = await crearYActivar(admin, "bloqueo", "MOZO", "Clave-Correcta-99");
    for (let i = 0; i < 5; i++) {
      assert.equal((await pedir("/api/auth/login", { metodo: "POST", body: { user: "bloqueo", password: "equivocada" + i } })).status, 401);
    }
    const conLaBuena = await pedir("/api/auth/login", { metodo: "POST", body: { user: "bloqueo", password: "Clave-Correcta-99" } });
    assert.equal(conLaBuena.status, 401, "bloqueada: ni con la contraseña correcta");
    const fantasma = await pedir("/api/auth/login", { metodo: "POST", body: { user: "nadie.asi", password: "x" } });
    assert.equal(conLaBuena.datos.error, fantasma.datos.error, "el mensaje no delata si la cuenta existe o está bloqueada");

    const rest = await pedir(`/api/usuarios/${id}/restablecer`, { metodo: "POST", token: admin });
    assert.equal(rest.status, 200);
    const c = await pedir("/api/auth/canjear", { metodo: "POST", body: { user: "bloqueo", codigo: rest.datos.codigo, password: "Clave-Nueva-2026" } });
    assert.equal(c.status, 200);
    assert.equal((await pedir("/api/auth/login", { metodo: "POST", body: { user: "bloqueo", password: "Clave-Correcta-99" } })).status, 401, "la contraseña anterior quedó anulada");
  });

  test("restablecer acceso, desactivar y cerrar sesión revocan los tokens al instante", async () => {
    const admin = await entrar("admin", "admin");
    const { id, token } = await crearYActivar(admin, "revocar", "MOZO", "Llave-Segura-77");
    assert.equal((await pedir("/api/estado", { token })).status, 200);
    await pedir(`/api/usuarios/${id}/restablecer`, { metodo: "POST", token: admin });
    assert.equal((await pedir("/api/estado", { token })).status, 401, "tras restablecer, la sesión vieja muere");

    const otro = await crearYActivar(admin, "desactivar", "COCINA", "Llave-Cocina-77");
    assert.equal((await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { id: otro.id, activo: false } })).status, 200);
    assert.equal((await pedir("/api/estado", { token: otro.token })).status, 401, "tras desactivar, la sesión muere");

    const t = await entrar("mozo2", "mozo2");
    assert.equal((await pedir("/api/auth/salir", { metodo: "POST", token: t })).status, 200);
    assert.equal((await pedir("/api/estado", { token: t })).status, 401, "cerrar sesión revoca el token en el servidor");
  });

  test("cambiar mi contraseña exige la actual y cierra mis otras sesiones", async () => {
    const admin = await entrar("admin", "admin");
    await crearYActivar(admin, "propia", "MOZO", "Brasa-Lenta-11");
    const t1 = await entrar("propia", "Brasa-Lenta-11");
    const t2 = await entrar("propia", "Brasa-Lenta-11");
    assert.equal((await pedir("/api/auth/cambiar", { metodo: "POST", token: t1, body: { actual: "mal", nueva: "Brasa-Lenta-22" } })).status, 400);
    assert.equal((await pedir("/api/auth/cambiar", { metodo: "POST", token: t1, body: { actual: "Brasa-Lenta-11", nueva: "corta" } })).status, 422);
    assert.equal((await pedir("/api/auth/cambiar", { metodo: "POST", token: t1, body: { actual: "Brasa-Lenta-11", nueva: "Brasa-Lenta-22" } })).status, 200);
    assert.equal((await pedir("/api/estado", { token: t1 })).status, 200, "la sesión desde la que se cambió sigue");
    assert.equal((await pedir("/api/estado", { token: t2 })).status, 401, "las demás sesiones se cierran");
    assert.ok(await entrar("propia", "Brasa-Lenta-22"));
  });

  test("el administrador no puede crear ni tocar cuentas de administración", async () => {
    const admin = await entrar("admin", "admin");
    assert.equal((await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "jefe2", nombres: "Jefe", rol: "ADMIN", sede: 1 } })).status, 403);
    assert.equal((await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { user: "jefe3", nombres: "Jefe", rol: "SUPERADMIN", sede: 1 } })).status, 403);
    // id 2 = cecis (ADMIN), id 9 = super
    assert.equal((await pedir("/api/usuarios/2/restablecer", { metodo: "POST", token: admin })).status, 403);
    assert.equal((await pedir("/api/usuarios/9/restablecer", { metodo: "POST", token: admin })).status, 403);
    assert.equal((await pedir("/api/usuarios", { metodo: "POST", token: admin, body: { id: 3, rol: "ADMIN" } })).status, 403, "no puede ascender a un mozo");
    assert.equal((await pedir("/api/super/estado", { token: admin })).status, 403);
    const est = await pedir("/api/estado", { token: admin });
    assert.ok(!est.datos.s.usuarios.some(u => u.rol === "SUPERADMIN"), "el superadmin no aparece en la operación");
  });

  test("el superadministrador configura la plataforma pero no entra a la operación", async () => {
    const sup = await entrar("super", "super");
    for (const [ruta, metodo] of [["/api/estado", "GET"], ["/api/comprobantes", "POST"], ["/api/atenciones", "POST"], ["/api/caja/cerrar", "POST"], ["/api/productos", "POST"], ["/api/auditoria", "POST"]]) {
      assert.equal((await pedir(ruta, { metodo, token: sup, body: metodo === "POST" ? {} : undefined })).status, 403, `${metodo} ${ruta}`);
    }
    const panel = await pedir("/api/super/estado", { token: sup });
    assert.equal(panel.status, 200);
    assert.ok(panel.datos.s.cuentas.every(c => ["ADMIN", "SUPERADMIN"].includes(c.rol)), "solo ve cuentas de administración");
    assert.ok(!JSON.stringify(panel.datos).includes("$argon2"), "ningún hash sale del servidor");

    // Crea un administrador y no puede crear mozos (eso es del administrador)
    const r = await pedir("/api/usuarios", { metodo: "POST", token: sup, body: { user: "admin.nuevo", nombres: "Rosa", rol: "ADMIN", sede: 1 } });
    assert.equal(r.status, 201);
    assert.equal((await pedir("/api/usuarios", { metodo: "POST", token: sup, body: { user: "mozo.x", nombres: "X", rol: "MOZO", sede: 1 } })).status, 403);

    // No puede desactivarse a sí mismo (sería quedarse sin superadmin)
    assert.equal((await pedir("/api/usuarios", { metodo: "POST", token: sup, body: { id: 9, activo: false } })).status, 400);

    // Tema: se valida el contraste y queda público para la pantalla de acceso
    assert.equal((await pedir("/api/super/tema", { metodo: "POST", token: sup, body: { primario: "#FFFF00", acento: "#D9782B", fondo: "#F6EBD8" } })).status, 400);
    assert.equal((await pedir("/api/super/tema", { metodo: "POST", token: sup, body: { primario: "javascript:alert(1)" } })).status, 400);
    assert.equal((await pedir("/api/super/tema", { metodo: "POST", token: sup, body: { primario: "#1F4E79", acento: "#C8102E", fondo: "#EEF3F8" } })).status, 200);
    assert.equal((await pedir("/api/tema")).datos.tema.primario, "#1F4E79");

    // Política: fuera de rango se rechaza
    assert.equal((await pedir("/api/super/seguridad", { metodo: "POST", token: sup, body: { minLongitud: 4 } })).status, 400);
    assert.equal((await pedir("/api/super/seguridad", { metodo: "POST", token: sup, body: { minLongitud: 12 } })).status, 200);
    assert.equal((await pedir("/api/tema")).datos.minLongitud, 12);
    await pedir("/api/super/seguridad", { metodo: "POST", token: sup, body: { minLongitud: 10 } });

    // Sedes
    assert.equal((await pedir("/api/super/sedes/1", { metodo: "POST", token: sup, body: { apertura: "25:00" } })).status, 400);
    assert.equal((await pedir("/api/super/sedes/1", { metodo: "POST", token: sup, body: { telefono: "+51 907 905 953" } })).status, 200);

    // Sesiones: puede cerrar la de otra persona a distancia
    const tMozo = await entrar("mozo3", "mozo3");
    const ses = (await pedir("/api/super/estado", { token: sup })).datos.s.sesiones.find(s => s.user === "mozo3");
    assert.ok(ses);
    assert.equal((await pedir(`/api/super/sesiones/${ses.id}/cerrar`, { metodo: "POST", token: sup })).status, 200);
    assert.equal((await pedir("/api/estado", { token: tMozo })).status, 401);

    // La configuración inicial ya no se puede repetir
    assert.equal((await pedir("/api/setup", { metodo: "POST", body: { token: "x", user: "otro", nombres: "Otro", password: "Clave-Larga-2026x" } })).status, 409);
  });

  test("un mozo solo ve su sede y nada de ventas, clientes ni auditoría", async () => {
    const t = await entrar("mozo3", "mozo3");   // sede 2
    const s = (await pedir("/api/estado", { token: t })).datos.s;
    assert.ok(s.mesas.length > 0 && s.mesas.every(m => m.sede === 2));
    assert.ok(s.atenciones.every(a => a.sede === 2));
    assert.deepEqual(s.comprobantes, []);
    assert.deepEqual(s.auditoria, []);
    assert.ok(s.usuarios.every(u => u.user === undefined && u.estadoCuenta === undefined), "sin logins ni estados de cuenta ajenos");
  });

  test("sesión por cookie: HttpOnly + SameSite=Strict, sin token en el cuerpo y con defensa CSRF", async () => {
    const r = await pedir("/api/auth/login", { metodo: "POST", csrf: true, body: { user: "admin", password: "admin" } });
    assert.equal(r.status, 200);
    assert.equal(r.datos.token, undefined, "la página no recibe el token: queda en la cookie");
    const sc = r.headers.get("set-cookie");
    assert.match(sc, /cecis_sid=/);
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Strict/);
    const cookie = sc.split(";")[0];
    assert.equal((await pedir("/api/auth/sesion", { cookie })).status, 200);
    // Un formulario de otro sitio no puede poner la cabecera propia
    const sinCabecera = await pedir("/api/usuarios", { metodo: "POST", cookie, body: { user: "csrf.x", nombres: "X", rol: "MOZO", sede: 1 } });
    assert.equal(sinCabecera.status, 403);
    const conCabecera = await pedir("/api/usuarios", { metodo: "POST", cookie, csrf: true, body: { user: "csrf.ok", nombres: "Ok", rol: "MOZO", sede: 1 } });
    assert.equal(conCabecera.status, 201);
    // Sin "Access-Control-Allow-Origin: *"
    assert.equal(r.headers.get("access-control-allow-origin"), null);
  });

  test("la auditoría registra bloqueos y códigos, nunca secretos", async () => {
    const aud = await cuentas.auditoriaPlataforma(500);
    assert.ok(aud.some(a => a.accion === "Cuenta bloqueada por intentos fallidos"));
    assert.ok(aud.some(a => a.accion === "Código anulado por intentos fallidos"));
    assert.ok(aud.some(a => a.accion === "Cuenta creada" || a.accion === "Cuenta activada"));
    const texto = JSON.stringify(db.memState.auditoria);
    assert.ok(!/[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/.test(texto), "ningún código en claro");
    assert.ok(!texto.includes("Fogon-Chalaco-2026") && !texto.includes("Clave-Nueva-2026"), "ninguna contraseña");
  });

  test("demasiados intentos desde una misma IP responden 429", async () => {
    let ultimo;
    for (let i = 0; i < 12; i++) {
      ultimo = await pedir("/api/auth/login", { metodo: "POST", body: { user: "fuerza.bruta", password: "x" + i } });
    }
    assert.equal(ultimo.status, 429);
    assert.ok(ultimo.headers.get("retry-after"));
  });
});

test.describe("Arranque y servidor", () => {
  test("en producción no arranca sin base de datos (nada de modo memoria con usuarios demo)", () => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", "const m = await import('./src/db.mjs'); await m.initDb();"], {
      cwd: RAIZ, env: { ...process.env, NODE_ENV: "production", DATABASE_URL: "", PGHOST: "" }, encoding: "utf8", timeout: 20000,
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /exige DATABASE_URL/);
  });

  test("cabeceras de seguridad y página 404 sin inyección", async () => {
    const puerto = 5600 + Math.floor(Math.random() * 300);
    const proc = spawn(process.execPath, ["server.mjs"], { cwd: RAIZ, env: { ...process.env, PORT: String(puerto), DATABASE_URL: "", NODE_ENV: "test" }, stdio: "ignore" });
    try {
      let res;
      for (let i = 0; i < 40; i++) {
        try { res = await fetch(`http://127.0.0.1:${puerto}/sistema.html`); break; } catch { await new Promise(r => setTimeout(r, 150)); }
      }
      assert.ok(res, "el servidor debe responder");
      assert.match(res.headers.get("content-security-policy"), /script-src 'self'/);
      assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("x-frame-options"), "DENY");
      const r404 = await fetch(`http://127.0.0.1:${puerto}/%3Cscript%3Ealert(1)%3C/script%3E`);
      const html = await r404.text();
      assert.equal(r404.status, 404);
      assert.ok(!html.includes("<script>alert(1)</script>"), "la URL se muestra escapada");
    } finally {
      proc.kill();
    }
  });
});
