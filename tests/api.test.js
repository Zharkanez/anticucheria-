const test = require("node:test");
const assert = require("node:assert/strict");

test.describe("Capa de Base de Datos y API Dinámica", async () => {
  let db;

  test.before(async () => {
    db = await import("../src/db.mjs");
    await db.initDb();
  });

  test("autentica correctamente a usuarios con hash argon2 o clave", async () => {
    const admin = await db.autenticarUsuario("admin", "admin");
    assert.ok(admin, "admin debe autenticarse");
    assert.equal(admin.rol, "ADMIN");
    assert.equal(admin.multi, false, "el administrador trabaja en una sola sede");

    const mozo = await db.autenticarUsuario("mozo1", "mozo1");
    assert.ok(mozo, "mozo1 debe autenticarse");
    assert.equal(mozo.rol, "MOZO");
    assert.equal(mozo.sede, 1);

    const fallo = await db.autenticarUsuario("admin", "clave_incorrecta");
    assert.equal(fallo, null, "clave errónea debe rechazarse");
  });

  test("recupera el estado completo con mesas, productos y categorias", async () => {
    const estado = await db.getEstado();
    assert.ok(Array.isArray(estado.mesas), "debe incluir mesas");
    assert.equal(estado.mesas.length, 26, "debe contener 26 mesas entre ambas sedes");
    assert.ok(Array.isArray(estado.productos), "debe incluir productos");
    assert.ok(estado.productos.length >= 18, "debe contener al menos 18 productos");
    assert.ok(Array.isArray(estado.cats), "debe incluir categorías");
    assert.ok(Array.isArray(estado.atenciones), "debe incluir atenciones");
  });

  test("flujo completo de atención: abrir mesa, enviar comanda, avanzar cocina y cobrar", async () => {
    // 1. Abrir atención en mesa 2
    const atId = await db.abrirAtencion({ mesaId: 2, mozoId: 3, comensales: 2, sede: 1 });
    assert.ok(atId, "debe retornar ID de atención");

    // 2. Agregar comanda con 2 anticuchos
    const comanda = await db.agregarComanda({
      atencionId: atId,
      lineas: [{ pid: 1, cant: 2, obs: "bien dorado" }],
      usuarioId: 3
    });
    assert.ok(comanda, "debe registrar comanda");

    // Verificar en estado
    const estado1 = await db.getEstado();
    const at = estado1.atenciones.find(a => a.id === atId);
    assert.ok(at, "atención debe figurar abierta");
    assert.ok(at.comandas.length > 0, "debe tener comandas");
    const item = at.comandas[0].items[0];
    assert.equal(item.nombre, "Porción de anticucho");
    assert.equal(item.estado, "PENDIENTE");

    // 3. Cocina avanza estado a EN_PREPARACION y luego LISTO
    await db.moverItems({ ids: [item.id], nuevoEstado: "EN_PREPARACION" });
    await db.moverItems({ ids: [item.id], nuevoEstado: "LISTO" });
    await db.moverItems({ ids: [item.id], nuevoEstado: "ENTREGADO" });

    // 4. Cobrar y emitir comprobante
    const cp = await db.emitirComprobante({
      atencionId: atId,
      tipo: "BOLETA",
      cliente: null,
      pagos: [{ metodo: "Efectivo", monto: 36 }],
      usuarioId: 1
    });
    assert.ok(cp, "debe emitir comprobante");
    assert.equal(cp.total, 36);

    // Verificar que la mesa quedó libre y la cuenta cerrada ya no está activa
    const estado2 = await db.getEstado();
    const atCerrada = estado2.atenciones.find(a => a.id === atId);
    assert.equal(atCerrada, undefined, "atención cerrada ya no debe figurar como activa");
  });

  test("catálogo de productos: crear, actualizar y archivar producto", async () => {
    // Crear producto nuevo
    const pId = await db.guardarProducto({
      nombre: "Anticucho de Pez Espada",
      desc: "Especial marino",
      cat: 1,
      precio: 25,
      est: "PARRILLA",
      estado: "ACTIVO"
    });
    assert.ok(pId, "debe retornar id generado");

    // Actualizar precio
    await db.guardarProducto({
      id: pId,
      nombre: "Anticucho de Pez Espada Criollo",
      desc: "Especial marino con chimichurri",
      cat: 1,
      precio: 27,
      est: "PARRILLA",
      estado: "ACTIVO"
    });

    // Eliminar / archivar
    const accion = await db.eliminarProducto(pId);
    assert.ok(accion === "ELIMINADO" || accion === "ARCHIVADO");
  });

  test("registra y persiste eventos de auditoría", async () => {
    const reg = await db.registrarAuditoria({
      usuario: "Cecilia",
      accion: "Precio cambiado",
      detalle: "Porción de anticucho: S/ 18.00 → S/ 20.00"
    });
    assert.ok(reg, "debe retornar registro");
    assert.equal(reg.usuario, "Cecilia");
    assert.equal(reg.accion, "Precio cambiado");

    const estado = await db.getEstado();
    const existe = estado.auditoria.find(a => a.detalle === "Porción de anticucho: S/ 18.00 → S/ 20.00");
    assert.ok(existe, "el evento de auditoría debe persistir en el estado");
  });

  test("gestión de usuarios: crear con código, activar, restablecer acceso, desactivar y auditar", async () => {
    const cuentas = await import("../src/cuentas.mjs");
    const admin = { id: 1, user: "admin", nombre: "Cecilia", rol: "ADMIN", sede: 1 };

    // 1. Crear: la cuenta nace SIN contraseña y con un código de un solo uso
    const creada = await cuentas.crearCuenta(admin, { user: "mozo_test", nombres: "Mateo", apellidos: "Gómez", rol: "MOZO", sede: 1 });
    assert.equal(creada.usuario.user, "mozo_test");
    assert.equal(creada.usuario.estadoCuenta, "PENDIENTE");
    assert.match(creada.codigo, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // 2. Figura en el estado general
    const est1 = await db.getEstado();
    assert.ok((est1.usuarios || []).find(x => x.user === "mozo_test"), "el nuevo usuario debe figurar en getEstado().usuarios");

    // 3. El trabajador canjea el código y elige su contraseña; el código no sirve dos veces
    await cuentas.canjearCodigo({ user: "mozo_test", codigo: creada.codigo, password: "Brasa-Chalaca-2026" });
    const loginOk = await db.autenticarUsuario("mozo_test", "Brasa-Chalaca-2026");
    assert.ok(loginOk, "debe poder iniciar sesión con la contraseña que eligió");
    assert.equal(loginOk.rol, "MOZO");
    await assert.rejects(() => cuentas.canjearCodigo({ user: "mozo_test", codigo: creada.codigo, password: "Otra-Clave-2026x" }));

    // 4. Restablecer acceso: la contraseña vieja deja de funcionar y hay un código nuevo
    const rest = await cuentas.restablecerAcceso(admin, creada.usuario.id);
    assert.equal(await db.autenticarUsuario("mozo_test", "Brasa-Chalaca-2026"), null, "la contraseña anterior queda anulada");
    await cuentas.canjearCodigo({ user: "mozo_test", codigo: rest.codigo, password: "Carbon-Callao-1949" });
    assert.ok(await db.autenticarUsuario("mozo_test", "Carbon-Callao-1949"));

    // 5. Desactivar (baja lógica): ya no entra
    const des = await cuentas.editarCuenta(admin, creada.usuario.id, { activo: false });
    assert.equal(des.activo, false);
    assert.equal(await db.autenticarUsuario("mozo_test", "Carbon-Callao-1949"), null);

    // 6. Todo quedó en auditoría, sin el código ni la contraseña
    const estFinal = await db.getEstado();
    const aud = estFinal.auditoria.filter(a => (a.detalle || "").includes("mozo_test"));
    for (const accion of ["Cuenta creada", "Cuenta activada", "Acceso restablecido", "Contraseña restablecida", "Cuenta desactivada"]) {
      assert.ok(aud.find(a => a.accion === accion), `debe existir auditoría de «${accion}»`);
    }
    const texto = JSON.stringify(estFinal.auditoria);
    assert.ok(!texto.includes(creada.codigo) && !texto.includes(rest.codigo), "los códigos nunca se guardan en claro");
    assert.ok(!texto.includes("Carbon-Callao-1949"), "las contraseñas nunca se guardan");
  });
});
