# Plan de pruebas · Anticuchería Cecis

Versión 0.2 · maqueta funcional

---

## 1. Qué se prueba y cómo

| Nivel | Qué cubre | Cómo se ejecuta |
|---|---|---|
| **Unitario** | Reglas de negocio puras: dinero, IGV, estados, permisos, catálogo, comprobantes | `npm test` — 50 casos, sin dependencias |
| **Manual guiado** | Recorridos completos por rol, en el navegador | Sección 3 de este documento |
| **Compatibilidad** | Tamaños de pantalla y navegadores | Sección 4 |

El código de negocio vive separado de la interfaz en `public/js/dominio.js`.
Esa separación es lo que permite probarlo sin abrir un navegador: si una regla
cuesta dinero o rompe el historial, va ahí y tiene prueba.

---

## 2. Cobertura de las pruebas unitarias

`npm test` verifica 50 casos. Los 43 primeros, en `tests/dominio.test.js`, se agrupan en nueve bloques:

1. **Dinero** — redondeo a céntimos sin error de coma flotante, formato en soles,
   desglose de IGV hacia atrás, y que `base + IGV` dé exactamente el total para
   los diez precios de la carta.
2. **Estados del ítem** — el camino pendiente → preparación → listo → entregado
   es válido, y ningún ítem retrocede.
3. **Permisos de anulación** — el mozo solo anula lo que aún no tocó la parrilla;
   administración anula en cualquier momento; nadie anula lo ya entregado.
4. **Cierre de cuenta** — no se cierra vacía, no se cobra con ítems sin precio,
   avisa si algo no se entregó, y lo anulado no bloquea.
5. **Estado de mesa** — se deriva de la cuenta abierta y la reserva; una mesa dada
   de baja nunca aparece ocupada.
6. **Catálogo** — un producto sin precio no se vende, quitarle el precio lo archiva,
   lo nunca vendido se borra y lo vendido se archiva.
7. **Comprobantes** — el correlativo avanza de uno en uno, la factura exige RUC
   válido, con documento el nombre es obligatorio, el DNI tiene ocho dígitos.
8. **Cocina** — minutos de espera nunca negativos, y el color del cronómetro
   sigue el tiempo objetivo de cada plato.
9. **Escenarios completos** — una mesa real de S/ 108 que cuadra con IGV, el precio
   congelado que no cambia al subir la carta, y el pedido fuera de carta que
   bloquea el cobro hasta valorizarse.

```bash
npm test
# tests 50 · pass 50 · fail 0
```

---

### Integridad de los datos sembrados

`tests/datos.test.js` añade 7 casos que leen el código de la maqueta y comprueban
que no haya referencias rotas: ningún pedido apuntando a un usuario borrado,
ningún producto sin categoría, ningún id repetido, ningún usuario de prueba sin
contraseña o sede, ningún producto activo sin precio, y ni un rastro del rol
CAJA. Nacieron del defecto D1, que dejaba el sistema en blanco.

---

## 3. Recorridos manuales

Cada recorrido tiene un criterio de aceptación observable. Si uno falla, se anota
el paso exacto y el navegador.

### R1 · Mozo toma un pedido
1. Entrar con `mozo1` / `mozo1`.
2. Tocar una mesa libre → debe abrirse la vista de la mesa.
3. Agregar 2 anticuchos y 1 pancita con el botón `+`.
4. Poner una nota al anticucho con el icono ✎.
5. Enviar a cocina.

**Acepta si:** el resumen de la ronda aparece **arriba** y no hay que bajar para
verlo; al enviar sale el aviso y la ronda queda en «Ya en la mesa» con estado
Pendiente; la mesa aparece Ocupada en el salón con el total correcto.

### R2 · Pedido fuera de carta
1. Como mozo, en una mesa abierta, tocar «+ Pedido fuera de carta».
2. Escribir «Rachi con mollejitas», enviar.
3. Cambiar a **Admin** → pestaña **Por cobrar**.

**Acepta si:** el ítem se ve en cocina de inmediato (sin esperar precio); la mesa
muestra «Sin precio» en el salón; administración lo lista con el botón «Poner
precio»; el botón «Cobrar» no aparece hasta valorizarlo.

### R3 · Cocina despacha
1. Entrar con `cocina1` / `cocina1`.
2. Tocar INICIAR en una comanda, luego LISTO.
3. Cambiar a la vista **Por producto**.

**Acepta si:** el estado cambia en la tarjeta; el cronómetro pinta verde, ámbar
y rojo según el tiempo objetivo; la vista agrupada suma unidades sin perder de
qué mesa es cada una.

### R4 · Entrega y cobro
1. Como mozo, entregar lo que salió listo desde el aviso verde.
2. Como admin, cobrar la mesa: boleta sin datos, pago en efectivo.

**Acepta si:** el comprobante muestra serie y correlativo de seis dígitos, el
detalle con los precios congelados, y el aviso «no válido ante SUNAT»; la mesa
vuelve a Libre sola, sin que nadie la libere a mano.

### R5 · Precio histórico
1. Como admin → **Productos** → cambiar el precio del anticucho de S/ 18 a S/ 20.
2. Abrir **Comprobantes** y ver una boleta anterior.

**Acepta si:** la boleta antigua sigue diciendo S/ 18.

### R6 · Gestión de la carta
1. Crear un producto nuevo, incluso con una categoría nueva.
2. Crear otro **sin precio**.
3. Intentar eliminar uno que ya se vendió, y otro que no.

**Acepta si:** el producto sin precio queda archivado y no aparece en la tablet
del mozo; el vendido se archiva con aviso; el nunca vendido se borra de verdad;
todo queda registrado en Auditoría.

### R7 · Búsqueda de ventas
1. Admin → **Comprobantes** → «Últimos 7 días».
2. Buscar «rachi».

**Acepta si:** filtra por rango de fechas, encuentra por número, cliente, mesa y
producto, y la suma del filtro corresponde a las filas visibles.

### R8 · Cambio de sede
1. Como admin, alternar entre Sáenz Peña y Fernandini.

**Acepta si:** cambian mesas, cuentas abiertas, comprobantes y numeración; el mozo
y la cocina **no** ven el selector.

### R9 · Landing
1. Abrir `/`, dejar correr la carga, bajar hasta el pie.

**Acepta si:** el video no muestra corte al repetirse; el encabezado aparece al
bajar y queda fijo; nada parpadea durante el scroll; «Acceso al sistema» abre el
sistema.

### R10 · Arqueo ciego de caja (HU-09)
1. Admin → **Caja** → «Cerrar caja».
2. Escribir el efectivo contado **sin** que la pantalla muestre lo esperado.
3. Intentar cobrar una cuenta con la caja cerrada; luego «Abrir caja» con un monto inicial.

**Acepta si:** el resultado muestra esperado (inicial + efectivo cobrado), contado,
faltante o sobrante y ventas por método; con la caja cerrada el cobro se rechaza;
la otra sede sigue cobrando; el cierre queda en Auditoría.

### R11 · Inventario de insumos (CC-006)
1. Admin → **Productos** → «Receta» de un anticucho; revisar sus insumos.
2. Anotar el stock del corazón en **Insumos**; como cocina, llevar ese plato a LISTO.
3. Como cocina, botón **Insumos** → tocar un insumo → registrar un ingreso.

**Acepta si:** el stock baja exactamente lo que dice la receta y solo una vez por
ítem; un ítem anulado antes de cocinarse no descuenta; cocina puede registrar
ingresos pero no ajustes; los insumos bajo el mínimo se marcan en rojo.

### R12 · Buscador de clientes
1. Cobrar una cuenta «Con nombre y documento».
2. Abrir el cobro de otra cuenta y empezar a escribir el nombre o el documento.

**Acepta si:** aparecen los clientes anteriores y, al elegir uno o escribir su
documento completo, se rellenan nombre, tipo y número.

---

## 4. Defectos encontrados y corregidos en esta ronda

Registro honesto de lo que falló durante las pruebas de esta versión. Los cuatro
primeros se detectaron **automatizando el navegador**, no mirando la pantalla.

| # | Defecto | Cómo se detectó | Corrección |
|---|---|---|---|
| D1 | Pantalla en blanco al abrir el sistema. Al quitar el rol CAJA quedó un pedido de prueba apuntando a un usuario que ya no existía (`usuario(2)` → `undefined.sede`). | Error de consola en la carga | Se reasignó el pedido a un mozo y `usuario()` ahora devuelve un sustituto en vez de reventar |
| D2 | Los productos no aparecían en el celular al tomar un pedido. | Reporte del cliente | «Ya en la mesa» salió del ticket plegable a su propia tarjeta |
| D3 | Lo ya pedido quedaba al final: el mozo tenía que deslizar toda la carta. | Medición de posición en 390 px | La tarjeta se ordena arriba en pantallas angostas, con la lista interna acotada a 40 % de alto |
| D4 | Choclo y papa no tenían categoría: entraban sin filtro propio. | Revisión de los chips | Se creó la categoría «Acompañamientos» y se subió la versión de `localStorage` para que los datos viejos no la escondan |
| D5 | La barra de pruebas decía «Admin / Caja» y se salía de la pantalla en móvil. | Captura a 390 px | Dice «Admin», encoge en móvil y los botones de rol solo aparecen con sesión iniciada |
| D6 | Se podía saltar entre roles sin pasar por el login. | Revisión del pedido del cliente | La barra de roles se oculta mientras no hay sesión |
| D7 | El login aceptaba cualquier contraseña. | Prueba dirigida | La contraseña se compara; si falla muestra el error y limpia el campo |
| D8 | Parpadeo al hacer scroll en la landing. | Reporte del cliente | Se quitó el `backdrop-filter`, el revelado pasó a CSS y el canvas descansa cuando no hay partículas |
| D9 | «Acceso al sistema» no abría nada. | Reporte del cliente | Enlaza a `sistema.html` |

---

## 5. Compatibilidad

| Entorno | Estado |
|---|---|
| Chrome / Edge de escritorio | Probado |
| Tablet 820 × 1180 (vista del mozo) | Probado |
| Móvil 390 × 844 | Probado |
| Pantalla 1920 (vista de cocina) | Probado |
| Safari / iOS | **Pendiente** — hace falta un iPad o iPhone real |
| Firefox | **Pendiente** |

---

## 6. Límites conocidos de esta versión

Se declaran para que nadie los confunda con defectos:

- ~~Tiempo real solo dentro de una pestaña~~ → resuelto: el servidor avisa a todas
  las tablets por Server-Sent Events.
- ~~Datos en `localStorage`~~ → resuelto: PostgreSQL cuando hay `DATABASE_URL`;
  sin ella corre en modo local para pruebas.
- ~~Sin autenticación real~~ → resuelto: Argon2id y sesión firmada de 12 horas.
- ~~Sin cierre de caja ni buscador de clientes~~ → resuelto en la segunda versión
  (R10 y R12). Inventario de insumos agregado (R11).
- El buscador de clientes usa los últimos 200 comprobantes; no hay un padrón de
  clientes aparte.
- Sin integración con SUNAT, por decisión: los comprobantes son internos.

---

## 7. Criterios para dar por lista la maqueta

- [x] Los 111 casos automatizados en verde (`npm test`)
- [ ] Los doce recorridos manuales aceptados
- [ ] Probado en la tablet real que usará el mozo
- [ ] Probado en la pantalla real de cocina, con las manos grasosas
- [ ] Dos o tres noches en paralelo con el cuaderno, sin depender del sistema
- [ ] Lista de cambios del equipo recogida y priorizada

---

## Tercera versión · Recorridos de seguridad (R10–R13)

| # | Recorrido | Criterio de aceptación |
|---|---|---|
| R10 | Admin crea la cuenta `rosa.mozo` en **Personal** | No pide contraseña; muestra un código `XXXX-XXXX-XXXX` una sola vez; la cuenta figura «Por activar» |
| R11 | Rosa entra a «Tengo un código», escribe usuario, código y una contraseña | Las reglas se marcan en verde; entra directo a su salón; el mismo código ya no sirve |
| R12 | Rosa falla la contraseña 5 veces; el admin pulsa «Restablecer acceso» | Queda bloqueada aunque escriba la correcta; tras restablecer, la clave vieja no sirve y la tablet donde estaba abierta pide iniciar sesión |
| R13 | `super` entra al panel de plataforma | Ve Inicio, Administradores, Sedes, Apariencia, Seguridad, Sesiones y Auditoría; no ve mesas ni caja; al cambiar los colores las tablets los toman al actualizarse |

Las pruebas automáticas equivalentes están en `tests/cuentas.test.js`.

---

## Cuarta versión · Operación por sede (R14–R19)

| # | Recorrido | Criterio de aceptación |
|---|---|---|
| R14 | `admin` cierra la caja; `mozo1` intenta abrir una mesa | El salón muestra «Caja cerrada» y no deja tomar pedidos; Fernandini sigue atendiendo |
| R15 | `mozo1` agrega un pedido fuera de carta | Pide nombre y precio; el pedido llega a cocina con su precio |
| R16 | `mozo1` ocupa una mesa y la libera sin pedir | La mesa vuelve a «Libre»; con pedidos no se puede liberar |
| R17 | `admin` desactiva un plato en Sáenz Peña | En Sáenz Peña no se puede pedir; en Fernandini sigue disponible |
| R18 | `admin` abre **Pedidos**, filtra «Últimos 7 días» y busca un código | Aparece el pedido con su detalle por ronda y su comprobante |
| R19 | `super` crea la sede «La Perla» y la desactiva | Se crean sus mesas y series; con caja abierta no se desactiva; desactivada, su personal no entra |

Las pruebas automáticas equivalentes están en `tests/operacion.test.js`.
