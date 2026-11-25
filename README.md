# Anticuchería Cecis

Landing pública e intranet de gestión. Callao, Perú · desde 1949.

---

## Cómo correrlo en VS Code

**Solo necesitas Node 18 o superior.** No hay dependencias que instalar: `node_modules` no existe en este proyecto.

1. Abre la carpeta en VS Code (`Archivo → Abrir carpeta…`).
2. Cuando te pregunte por las extensiones recomendadas, acepta.
3. Abre la terminal integrada con **Ctrl + Ñ** (o `Terminal → Nueva terminal`).
4. Escribe:

```bash
npm run dev
```

5. Abre http://localhost:5173

| Página | URL |
|---|---|
| Landing pública | http://localhost:5173/ |
| Sistema interno | http://localhost:5173/sistema.html |

El acceso al sistema también está enlazado al pie de la landing: **Personal del restaurante · Acceso al sistema**.

Guarda cualquier archivo y recarga el navegador: el servidor no cachea nada, siempre ves la última versión.

**Atajo:** `Ctrl + Shift + B` levanta el servidor sin escribir nada. Y en la pestaña *Ejecutar y depurar* tienes «Abrir la landing en Chrome», que arranca el navegador ya conectado al depurador — puedes poner puntos de interrupción en el JavaScript.

---

## Qué hay en cada carpeta

```
public/                 Todo lo que ve el navegador
  index.html            Landing pública
  sistema.html          Intranet (mozo, cocina, admin) — incluye el acceso
  css/                  Un archivo por página
  js/
    landing.js          Animaciones y comportamiento de la landing
    sistema.js          Interfaz del sistema (pantallas, eventos, render)
    dominio.js          Reglas de negocio puras — sin DOM, probadas con node --test
  assets/img/           Fotos y logos
  assets/video/         Video del hero, ya limpio y en bucle

tests/
  dominio.test.js       43 pruebas de las reglas de negocio
  datos.test.js         7 pruebas de integridad de los datos sembrados
  api / seguridad …     API, permisos por rol, cola sin conexión, auditoría
  caja.test.js          Arqueo ciego de caja (HU-09)
  insumos.test.js       Inventario y descuento por receta (CC-006)
src/
  api.mjs               Rutas de la API y permisos por rol
  db.mjs                PostgreSQL o modo local en memoria
  cuentas.mjs           Cuentas, códigos de un solo uso, sesiones, superadmin, plataforma
  seguridad.mjs         Política de contraseñas, Argon2id, límite de intentos, tema
  migraciones.mjs       Migración de seguridad (v3): reglas CHECK, sesiones, auditoría inmutable
  auth.mjs              Cookie de sesión HttpOnly y defensa CSRF
db/
  esquema_actual.sql    Esquema REAL (pg_dump). Solo para leer: el servidor crea la base solo
  diseno-original/      Modelo de la etapa 1 (ya no se ejecuta)
scripts/superadmin.mjs  Recuperar al superadministrador por consola
SEGURIDAD.md            Qué se protege, cómo y por qué
docs/
  dossier-tecnico.html  Arquitectura y decisiones (ábrelo en el navegador)
  plan-de-pruebas.md    Plan de pruebas y criterios de aceptación
scripts/build.mjs       Empaqueta cada página en un solo archivo
server.mjs              Servidor de desarrollo, sin dependencias
docker-compose.yml      PostgreSQL 16 + Adminer
```

Los tres módulos son independientes: puedes tocar el CSS de la landing sin riesgo de romper el sistema.

---

## Comandos

| Comando | Qué hace |
|---|---|
| `npm start` | Levanta el servidor en modo producción |
| `npm run dev` | Levanta el servidor de desarrollo en el puerto 5173 |
| `npm test` | Corre las 135 pruebas automatizadas (dominio, datos, API, seguridad, cuentas, caja, insumos…) |
| `npm run superadmin -- recuperar <usuario>` | Genera un código de recuperación para un superadmin (requiere `DATABASE_URL`) |
| `npm run build` | Genera `dist/` con cada página en **un solo archivo** |
| `npm run db:up` | Levanta PostgreSQL local con Docker |
| `npm run db:sql` | Abre `psql` dentro del contenedor |
| `npm run db:reset` | Borra la base y la vuelve a crear desde cero |

`npm run build` sirve para mandar la landing por WhatsApp o abrirla sin servidor: incrusta el CSS, el JavaScript, las fotos y el video dentro del HTML.

---

## Calidad y pruebas

Las reglas que cuestan dinero o rompen el historial no viven dentro de la interfaz: están aisladas en `public/js/dominio.js`, un módulo sin DOM y sin estado global. Eso permite probarlas de verdad.

```bash
npm test
```

Corre con el ejecutor de pruebas propio de Node — sin instalar nada.

- **43 casos de dominio** (`tests/dominio.test.js`): dinero e IGV, máquina de estados del ítem, permisos de anulación, cierre de cuenta, estado derivado de la mesa, catálogo, comprobantes, cocina y un escenario completo de una mesa de principio a fin.
- **7 casos de integridad de datos** (`tests/datos.test.js`): que ningún pedido de prueba apunte a un usuario borrado, que ningún producto quede sin categoría, que no haya ids repetidos y que todo usuario de prueba tenga contraseña y sede válida. Nacieron de un defecto real que dejaba el sistema en blanco.

El resto —lo que solo se puede comprobar mirando la pantalla— está en **`docs/plan-de-pruebas.md`**: nueve recorridos manuales (R1 a R9) con su criterio de aceptación, la matriz de dispositivos y los límites declarados de esta maqueta.

---

## La base de datos y Backend Dinámico

El backend ahora cuenta con soporte completo y nativo para **PostgreSQL**, así como sincronización en tiempo real vía Server-Sent Events (SSE).

### Conexión a PostgreSQL:
Solo necesitas definir la variable de entorno `DATABASE_URL` (en tu archivo `.env` o en tu proveedor de nube como Railway, Render, Supabase o Neon):

```env
DATABASE_URL=postgresql://usuario:password@host:5432/nombre_base_datos
```

Al arrancar el servidor (`npm start` o `npm run dev`), detectará automáticamente la base de datos, creará las tablas y sembrará los datos maestros automáticamente si está vacía.

Si no se define `DATABASE_URL`, el sistema opera automáticamente en **Modo Local Reactivo**, permitiendo probar y operar la plataforma sin interrupciones.

### Despliegue en Producción (Subir a una Página Web):

El proyecto incluye configuración lista para desplegar en cualquier plataforma en la nube:

1. **Railway** (`railway.json` incluido):
   - Conecta tu repositorio Git o ejecuta `railway up`.
   - Agrega un plugin de PostgreSQL en Railway.
   - Railway inyectará automáticamente `DATABASE_URL` y desplegará la aplicación web.

2. **Render** (`render.yaml` incluido):
   - Sube tu repositorio a GitHub / GitLab.
   - Crea un "Blueprint" en Render apuntando a `render.yaml`.
   - Creará automáticamente el servicio web y la base de datos PostgreSQL gestionada.

3. **Docker**:
   - `docker build -t anticucheria-cecis .`
   - `docker run -p 5173:5173 -e DATABASE_URL=... anticucheria-cecis`

---

## Probar el sistema

Abre `sistema.html`. Trae cargada una noche de trabajo y un mes de historial de ventas.

Entras con usuario y contraseña. Las contraseñas se guardan con **Argon2id** y la sesión viaja en una **cookie HttpOnly** que el servidor puede revocar en cualquier momento. El detalle de la seguridad está en **`SEGURIDAD.md`**.

### Roles

| Rol | Qué hace | Qué NO ve |
|---|---|---|
| **Superadministrador** | Crea administradores (uno por sede), agrega o desactiva sedes, ve **en vivo** las dos sedes y su historial de pedidos (solo lectura), colores, política de seguridad, sesiones abiertas | No opera: no toma pedidos, no cobra, no abre caja |
| **Administrador** | Operación diaria de **su** sede: caja, cobros, carta, insumos, historial de pedidos, comprobantes, reportes, personal | La otra sede, cuentas de administración, configuración de la plataforma |
| **Mozo** | Mesas y pedidos de **su** sede (con la caja abierta), pedidos fuera de carta con precio, liberar una mesa sin pedidos | Ventas, clientes, auditoría, otras sedes |
| **Cocina** | Pantalla de pedidos de **su** sede y botón de agotados | Ventas, clientes, auditoría, insumos, otras sedes |

### Operación por sede

- **Código de pedido:** cada cuenta recibe un código único `SP-261125-0007` (sede · fecha de Lima · correlativo del día). Aparece en la mesa, en el historial, en los comprobantes y en la vista en vivo.
- **Caja cerrada:** sin caja abierta no se pueden abrir mesas ni enviar pedidos.
- **Agotar o desactivar** un plato o un insumo afecta solo a la sede de quien lo hace. Precio, foto y receta son de la carta común.
- **Historial de pedidos** (pestaña *Pedidos*): filtros por fecha, estado, mozo y texto (código, mesa, plato), con el detalle de cada ronda.
- **Comprobantes y reportes** se consultan al servidor por rango de fechas.
- **Sedes:** el superadmin crea una sede con su código, zonas y mesas (las series de boleta y factura se asignan solas). Una sede se **desactiva**, no se borra: exige caja cerrada y ninguna cuenta abierta, y su personal pierde el acceso hasta reactivarla.
- **Hora:** todo se muestra y se guarda con la hora de Lima.

### Contraseñas: nadie escribe la de otro

1. Quien administra crea la cuenta **sin contraseña**. El sistema muestra **una sola vez** un código de un solo uso (`K7QM-X2PD-9RTA`).
2. Se lo entrega a la persona. Ella entra a *sistema.html → «Tengo un código de activación»*, escribe su usuario, el código y **elige su contraseña**.
3. **¿Olvidó la contraseña?** Quien administra pulsa **«Restablecer acceso»**: la contraseña vieja deja de funcionar, se cierran sus sesiones y sale un código nuevo.

El código se guarda cifrado (Argon2id), vence en 24 horas y admite 5 intentos.

### Primera instalación en producción

Con `NODE_ENV=production` **no se crean usuarios de prueba**. Al abrir `sistema.html` aparece **«Configuración inicial»**: pide el código de instalación (variable `SETUP_TOKEN`, o el que imprime el servidor en el log) y crea el primer superadministrador. Desde su panel se crean los administradores.

> Si la base ya estaba en producción con las claves de prueba (admin/admin…), al arrancar la v3 esas cuentas **quedan bloqueadas**. Haz la configuración inicial y luego «Restablecer acceso» a cada una.

**Usuarios de prueba (solo en desarrollo y en modo local):**

| Usuario | Contraseña | Rol | Sede |
|---|---|---|---|
| `super` | `super` | Superadministrador | Plataforma |
| `admin` | `admin` | Administración | Sáenz Peña |
| `admin2` | `admin2` | Administración | Fernandini |
| `mozo1` / `mozo2` | igual al usuario | Mozo | Sáenz Peña |
| `cocina1` | `cocina1` | Cocina | Sáenz Peña |
| `mozo3` | `mozo3` | Mozo | Fernandini |
| `cocina2` | `cocina2` | Cocina | Fernandini |

### Variables de entorno de seguridad

| Variable | Para qué |
|---|---|
| `NODE_ENV=production` | Exige base de datos, sin usuarios demo, sin «Reiniciar datos», cookies Secure y HSTS |
| `SETUP_TOKEN` | Código de la configuración inicial (si falta, se imprime uno en el log) |
| `TRUST_PROXY=1` | Detrás de Railway/Render: usa la IP real para el límite de intentos |
| `DB_SSL_CA` | Opcional: certificado de la base para verificar TLS |
| `SEMBRAR_HISTORIAL` | `1` carga semanas de pedidos y ventas en una base **sin ventas** (también en producción). `0` lo desactiva en desarrollo |

Ya no hay rol de Caja: caja y administración son la misma persona, así que cobrar, ver comprobantes y administrar la carta viven todos dentro de **Admin**.

**Recorrido de prueba**

1. **Mozo** (`mozo1`) — abre una mesa, agrega platos, ponle una nota a un ítem, manda un pedido fuera de carta y envía a cocina. En el celular, lo ya pedido aparece arriba, sin desplazarte.
2. **Cocina** (`cocina1`) — INICIAR y luego LISTO. Prueba la vista «Por producto».
3. **Mozo otra vez** — entrega lo que salió listo.
4. **Admin** (`admin`) — la Mesa 07 tiene un ítem sin precio. Valorízalo y cobra.
5. **Admin → Comprobantes** — filtra por fechas, busca por número, cliente, mesa o producto.
6. **Admin → Productos** — crea uno nuevo, edítalo, márcalo agotado o elimínalo.
7. **Admin → Sede** — cambia a Fernandini y comprueba que las mesas y las ventas cambian con ella.
8. **Admin → Caja** — cierra la caja con arqueo ciego, mira el faltante o sobrante y vuelve a abrirla.
9. **Admin → Insumos** — revisa el stock; en Productos abre la **Receta** de un plato. Como cocina, usa el botón **Insumos** para registrar mercadería que llegó.
10. **Cobro con cliente** — cobra con nombre y DNI; en el siguiente cobro, escribe el DNI y se completan los datos.

El recorrido detallado, con lo que debe pasar en cada paso, está en `docs/plan-de-pruebas.md`.

Los datos viven en PostgreSQL (o en memoria del servidor si no hay `DATABASE_URL`). El botón **Reiniciar datos** devuelve todo al estado inicial.

---

## Decisiones que conviene conocer antes de tocar el código

**El estado de la mesa no se guarda en ningún lado.** Se calcula: si hay una cuenta abierta, la mesa está ocupada. Por eso es imposible que quede marcada como ocupada con nadie sentado.

**El precio se congela en el ítem.** Cada línea de un pedido guarda su propia copia del precio y del nombre. Si el anticucho sube de S/ 18 a S/ 20, la boleta de anoche sigue diciendo S/ 18.

**Nada se borra.** Los trabajadores se desactivan, los ítems se anulan con motivo, y un producto que ya se vendió se archiva en lugar de eliminarse. Borrar de verdad rompería las boletas antiguas.

**Un producto sin precio no se puede vender.** Queda archivado hasta que alguien le ponga uno.

**La interfaz no decide nada de dinero.** Los totales, el IGV, los permisos de anulación y las validaciones de comprobante los resuelve `dominio.js`. Si mañana se reescribe la pantalla en React, las reglas y sus pruebas se mudan intactas.

El razonamiento completo está en `docs/dossier-tecnico.html`.

---

## Estado del proyecto

Lo que antes figuraba como pendiente para producción ya está hecho:

1. ✅ Backend propio en Node sobre PostgreSQL (`src/db.mjs`, `src/api.mjs`)
2. ✅ Autenticación real: Argon2id y sesión firmada con permisos por rol
3. ✅ Tiempo real entre tablets con Server-Sent Events
4. ✅ Cierre de caja con arqueo ciego (HU-09)
5. ✅ Buscador de clientes con autocompletado al cobrar
6. ✅ Despliegue listo (Railway, Render, Docker) y cola sin conexión en la tablet
7. ✅ Tercera versión: superadministrador, códigos de un solo uso, sesiones revocables, esquema único con reglas en la base (ver `SEGURIDAD.md`)
8. ✅ Cuarta versión: operación por sede, código único de pedido, historial de pedidos, sedes administrables, vista en vivo para el superadmin, hora de Lima

Fuera de alcance por decisión: facturación electrónica con SUNAT (los comprobantes son internos).

---

## Segunda versión (completa)

- **Caja con arqueo ciego (HU-09).** En *Caja*, quien cierra escribe el efectivo contado sin ver lo esperado. Luego el sistema muestra esperado (monto inicial + cobros en efectivo), faltante o sobrante y las ventas por método. Con la caja cerrada no se puede cobrar hasta abrir otra jornada. Rutas: `POST /api/caja/cerrar` y `POST /api/caja/abrir`.
- **Inventario de insumos (CC-006).** En *Insumos* se ve el stock por sede con aviso de mínimo, ingresos y ajustes por conteo. Cada producto tiene su **Receta** (en *Productos*). Cuando cocina marca un plato como listo, se descuentan sus insumos del stock de la sede, una sola vez por ítem. Rutas: `POST /api/insumos`, `POST /api/insumos/:id/movimiento` y `POST /api/recetas/:productoId`. En la pantalla de cocina, el botón **Insumos** permite registrar la mercadería que llega (solo ingresos).
- **Buscador de clientes.** Al cobrar con datos, el nombre sugiere clientes de boletas y facturas anteriores; escribir un DNI o RUC ya usado completa el resto.

## Pendiente de tu parte

- El logo en PNG con **transparencia real**, o el archivo original del diseñador. El actual trae el cuadriculado pintado dentro de los píxeles y por eso deja restos sobre fondos oscuros.
- Fotos de: criadilla, mollejitas, combinados, fuentes familiares, la fachada del local, y fotos del barrio para la sección Callao.
- Enlaces de Instagram, TikTok y Google Maps de cada sede.
