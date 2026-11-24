/**
 * Recuperación del superadministrador por consola · Anticuchería Cecis
 *
 * Para cuando nadie puede entrar al panel de plataforma (se olvidó la contraseña del
 * único superadmin). Solo funciona con acceso al servidor y a DATABASE_URL, que es
 * justamente quien debe poder hacerlo.
 *
 *   npm run superadmin -- recuperar <usuario>
 *
 * Imprime un código de un solo uso. Se canjea en sistema.html → «Tengo un código».
 * La contraseña anterior queda anulada y todas sus sesiones se cierran.
 */
try { process.loadEnvFile?.(); } catch { /* sin .env */ }

const [accion, usuario] = process.argv.slice(2);
if (accion !== "recuperar" || !usuario) {
  console.log("Uso: npm run superadmin -- recuperar <usuario>");
  process.exit(1);
}

const db = await import("../src/db.mjs");
const { codigoDeRecuperacion } = await import("../src/cuentas.mjs");
await db.initDb();
if (!db.isPostgres) {
  console.error("Sin DATABASE_URL no hay nada que recuperar (el modo local vive en memoria).");
  process.exit(1);
}
try {
  const { codigo, expira } = await codigoDeRecuperacion(usuario);
  console.log(`\n  Código para ${usuario}: ${codigo}`);
  console.log(`  Vence: ${new Date(expira).toLocaleString("es-PE", { timeZone: "America/Lima" })}`);
  console.log("  Canjéalo en /sistema.html → «Tengo un código de activación».\n");
  process.exit(0);
} catch (err) {
  console.error("✖", err.message);
  process.exit(1);
}
