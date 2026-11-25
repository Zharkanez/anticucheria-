# Seguridad · Anticuchería Cecis (v3)

Qué se corrigió, cómo funciona ahora y cómo comprobarlo. Las referencias son a **OWASP ASVS 4.0**, **OWASP Top 10 (2021)** y **NIST SP 800-63B**.

Todo lo de esta página tiene prueba automatizada en `tests/cuentas.test.js` y `tests/seguridad.test.js` (`npm test`).

---

## 1. Problemas encontrados en la versión anterior

| # | Problema | Riesgo | Referencia |
|---|---|---|---|
| 1 | En producción se sembraban `admin/admin`, `mozo1/mozo1`… y los hashes estaban escritos en el código | Cualquiera entra como administrador | A07 · ASVS 2.1, 2.3 |
| 2 | Si PostgreSQL fallaba al arrancar, el servidor seguía **en memoria con los usuarios de prueba** | Una caída de la base daba acceso con `admin/admin` | A05 |
| 3 | `POST /api/reset` borraba ventas y comprobantes también en producción | Pérdida de datos contables | A01 |
| 4 | El administrador escribía la contraseña de cada trabajador (mínimo 4 caracteres) | El admin conoce las claves; claves débiles | ASVS 2.1.1, 2.5 |
| 5 | Sesión = token firmado de 12 h, sin forma de anularlo | Desactivar a alguien no lo sacaba del sistema | ASVS 3.3 |
| 6 | Token guardado en `sessionStorage` y enviado en la URL del canal en tiempo real (`?token=`) | Robo por XSS; queda en logs | ASVS 3.1.1, 3.4 |
| 7 | Sin límite de intentos ni bloqueo | Fuerza bruta contra el login | A07 · ASVS 2.2.1 |
| 8 | `Access-Control-Allow-Origin: *` en toda la API | Otro sitio podía leer la API | A05 |
| 9 | `/api/estado` entregaba a **cualquier rol** ventas, clientes con DNI/RUC y auditoría; el canal SSE difundía comprobantes completos a todas las tablets | Fuga de datos personales | A01 · Ley 29733 |
| 10 | Un mozo podía pedir los datos de la otra sede | Acceso fuera de su ámbito | A01 |
| 11 | La página 404 mostraba la URL sin escapar | XSS reflejado | A03 |
| 12 | Sin cabeceras de seguridad (CSP, X-Frame-Options…) | Clickjacking, XSS más fácil | A05 |
| 13 | **Dos esquemas de base de datos distintos**: `db/01_schema.sql` (ENUM, CHECK) lo ejecutaba Docker, y el servidor creaba otro con `TEXT` y sin restricciones | Las reglas del negocio solo existían en el código | Integridad |
| 14 | La auditoría se podía modificar o borrar con un `UPDATE`/`DELETE` | Se puede reescribir la historia | ASVS 7.3 |
| 15 | Postgres de Docker expuesto en todas las interfaces | Acceso a la base desde la red | A05 |

---

## 2. Cómo funciona ahora

### Roles separados

- **Superadministrador**: plataforma (administradores, sedes, colores, política, sesiones, auditoría de seguridad) y vista en vivo de las sedes de **solo lectura**. No toma pedidos, no cobra ni abre caja: el servidor le responde 403.
- **Administrador**: operación de **su sede** y cuentas de **mozos y cocina** de esa sede. Toda acción se comprueba contra la sede de la sesión (mesas, cuentas, ítems, caja, insumos, comprobantes, auditoría).
- **Mozo / Cocina**: solo su sede; sin ventas, clientes ni auditoría.

La regla vive en el servidor (`src/cuentas.mjs → puedeGestionar`), no en la pantalla.

### Credenciales

- **Nadie escribe la contraseña de otro.** Crear una cuenta genera un **código de un solo uso** de 12 caracteres (60 bits de entropía, alfabeto sin 0/O/1/I).
- El código se muestra **una vez**; en la base solo queda su hash **Argon2id**. Vence en 24 h (configurable en minutos, de 5 a 4320) y se anula a los 5 intentos fallidos.
- **Restablecer acceso** anula la contraseña actual, cierra las sesiones de la persona, quita el bloqueo y entrega un código nuevo.
- **Política** (NIST 800-63B): mínimo 10 caracteres (configurable 8–32), letras y números, sin el usuario ni el nombre, contra una lista de claves comunes. La configuración inicial del superadmin exige 12.
- **Argon2id** con m=19 MiB, t=2, p=1 (parámetros recomendados por OWASP).
- **Bloqueo**: 5 fallos seguidos bloquean 15 min (configurable). El bloqueo impide adivinar, pero no expulsa a quien ya tiene sesión abierta.
- **Mensajes iguales** exista o no el usuario, y el mismo tiempo de respuesta (se ejecuta un Argon2 de relleno).
- **Límite por IP**: 30 intentos de login cada 10 min, 10 por usuario, 10 canjes de código cada 15 min → `429`.

### Sesiones

- Token aleatorio de 256 bits. En la tabla `sesion_usuario` se guarda solo su **SHA-256**.
- Viaja en una cookie **`HttpOnly; SameSite=Strict; Secure`**. El JavaScript de la página no la puede leer.
- Cada petición vuelve a leer **rol, sede y estado** desde la base: un cambio de rol o una desactivación aplica al instante.
- **Revocación**: al salir, al restablecer, al desactivar, al cambiar la propia contraseña (cierra las demás) y desde el panel del superadmin.
- El canal en tiempo real se corta si su sesión se revoca y ya no transporta datos: solo avisa *qué* cambió.
- **CSRF**: toda escritura con cookie exige la cabecera `X-Requested-With: cecis`.

### Base de datos

- **Un solo esquema**: lo crea y migra el servidor (`src/db.mjs`, `src/migraciones.mjs`). `db/esquema_actual.sql` es la foto real (pg_dump).
- **25 restricciones CHECK** en la base: estados válidos, precios positivos, formato de usuario, hash Argon2id, coherencia del código, toda cuenta activa con una forma de entrar… Se agregan `NOT VALID` y luego se validan: si una base antigua tiene datos que no cumplen, igual arranca y protege lo nuevo.
- **Usuario único sin distinguir mayúsculas** (`lower(username)`).
- **Comprobante único** por sede/tipo/serie/número.
- **Auditoría inmutable**: un trigger rechaza `UPDATE` y `DELETE`. Cada evento guarda sede, usuario, categoría (OPERACIÓN / SEGURIDAD / PLATAFORMA) e IP. Nunca guarda códigos ni contraseñas.
- **Baja lógica**: las cuentas se desactivan, no se borran (el historial queda íntegro).
- TLS hacia la base; con `DB_SSL_CA` se verifica el certificado.

### Servidor

- `NODE_ENV=production` → sin base de datos **no arranca**; sin usuarios demo; las cuentas con clave demo quedan bloqueadas; sin `/api/reset`.
- Cabeceras: `Content-Security-Policy` (solo scripts propios), `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-*` y `HSTS` en producción.
- Sin CORS abierto. Tiempo límite de cabeceras y de petición. Docker corre como usuario `node`.

---

## 3. Primera puesta en marcha

1. Despliega con `NODE_ENV=production`, `DATABASE_URL`, `TRUST_PROXY=1` y un `SETUP_TOKEN` largo.
2. Abre `/sistema.html` → **Configuración inicial** → escribe el `SETUP_TOKEN` y crea tu superadministrador.
3. En **Administradores**, crea la cuenta de quien administra y entrégale el código.
4. Esa persona activa su cuenta y crea al personal desde **Personal**.
5. Revisa **Sedes**, **Apariencia** y **Seguridad**.

**Si se pierde el acceso del único superadmin:** con acceso al servidor, `npm run superadmin -- recuperar <usuario>`.

---

## 4. Pendiente (fuera de esta versión)

- Segundo factor (TOTP) para superadmin y administradores.
- Rol de base de datos con permisos mínimos separado del que migra (hoy la app usa el dueño del esquema).
- Respaldos automáticos y su prueba de restauración.
- Limitador de intentos compartido (Redis) si algún día hay más de una instancia del servidor.
