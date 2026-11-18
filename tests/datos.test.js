/**
 * Pruebas de integridad de los datos de la maqueta.
 *
 * Nacieron de un defecto real (D1 en docs/plan-de-pruebas.md): al quitar el rol
 * CAJA quedó un pedido de prueba apuntando a un usuario borrado y el sistema
 * abría en blanco. Estas pruebas leen `public/js/sistema.js` y comprueban que
 * los datos sembrados se refieran solo a cosas que existen.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const FUENTE = readFileSync(join(__dirname, "..", "public", "js", "sistema.js"), "utf8");

/** Extrae los enteros del campo `id:` de un bloque `var NOMBRE = [ … ];` */
function ids(nombre) {
  const m = FUENTE.match(new RegExp("var " + nombre + "\\s*=\\s*\\[([\\s\\S]*?)\\n\\];"));
  assert.ok(m, "no se encontró el bloque " + nombre);
  return [...m[1].matchAll(/\bid:\s*(\d+)/g)].map((x) => Number(x[1]));
}
function bloque(nombre) {
  const m = FUENTE.match(new RegExp("var " + nombre + "\\s*=\\s*\\[([\\s\\S]*?)\\n\\];"));
  return m[1];
}

test.describe("Datos de la maqueta", () => {
  const usuarios = ids("USUARIOS");
  const cats = ids("CATS");
  const productos = ids("PRODUCTOS");

  test("cada pedido sembrado pertenece a un usuario que existe", () => {
    // abrirAtencion(mesa, mozoId, …) y agregarComanda(at, líneas, usuarioId, …)
    const refs = [
      ...FUENTE.matchAll(/abrirAtencion\([^,]+,\s*(\d+)\s*,/g),
      ...FUENTE.matchAll(/agregarComanda\([^,]+,\s*\[[^\]]*\]\s*,\s*(\d+)\s*,/g),
    ].map((m) => Number(m[1]));
    assert.ok(refs.length >= 6, "se esperaban varios pedidos sembrados");
    for (const id of refs) {
      assert.ok(usuarios.includes(id), "el pedido apunta al usuario " + id + ", que no existe");
    }
  });

  test("cada producto pertenece a una categoría que existe", () => {
    const refs = [...bloque("PRODUCTOS").matchAll(/\bcat:\s*(\d+)/g)].map((m) => Number(m[1]));
    assert.equal(refs.length, productos.length);
    for (const c of refs) {
      assert.ok(cats.includes(c), "hay un producto en la categoría " + c + ", que no existe");
    }
  });

  test("no hay ids repetidos", () => {
    for (const [nombre, lista] of [["USUARIOS", usuarios], ["CATS", cats], ["PRODUCTOS", productos]]) {
      assert.equal(new Set(lista).size, lista.length, "ids repetidos en " + nombre);
    }
  });

  test("no quedan rastros del rol CAJA", () => {
    assert.equal(/rol\s*:\s*"CAJA"/.test(FUENTE), false);
    assert.equal(/USUARIOS/.test(FUENTE) && /"CAJA"/.test(bloque("USUARIOS")), false);
  });

  test("cada usuario de prueba tiene sede válida y su contraseña NO viaja al navegador", () => {
    const filas = [...bloque("USUARIOS").matchAll(/\{[^}]*\}/g)].map((m) => m[0]);
    assert.equal(filas.length, usuarios.length);
    for (const f of filas) {
      assert.match(f, /user:\s*"[a-z0-9]+"/, "usuario sin nombre de acceso: " + f);
      assert.doesNotMatch(f, /clave\s*:/, "contraseña expuesta en el código del navegador: " + f);
      assert.match(f, /rol:\s*"(ADMIN|MOZO|COCINA)"/, "rol inválido: " + f);
      assert.match(f, /sede:\s*[12]/, "sede inválida: " + f);
    }
  });

  test("todo producto activo tiene precio: nada se vende a ciegas", () => {
    for (const f of [...bloque("PRODUCTOS").matchAll(/\{[^}]*\}/g)].map((m) => m[0])) {
      const precio = f.match(/precio:\s*([\d.]+|null)/);
      assert.ok(precio, "producto sin campo precio: " + f);
      if (precio[1] !== "null") assert.ok(Number(precio[1]) > 0, "precio no positivo: " + f);
    }
  });

  test("la carta incluye choclo y papa con su precio", () => {
    assert.match(FUENTE, /nombre:"Porción de choclo",[^}]*precio:6\b/);
    assert.match(FUENTE, /nombre:"Porción de papa",[^}]*precio:5\b/);
  });
});
