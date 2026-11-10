-- ═══════════════════════════════════════════════════════════════════
--  ANTICUCHERÍA CECIS · Datos iniciales
--  2 sedes · 26 mesas · 13 productos · 4 roles · 5 métodos de pago
-- ═══════════════════════════════════════════════════════════════════

BEGIN;

-- ─────────────── SEDES ───────────────
INSERT INTO sede (nombre, direccion, distrito, hora_apertura, hora_cierre) VALUES
  ('Cecis Sáenz Peña', 'Av. Sáenz Peña 1480, cruce con Av. Guardia Chalaca', 'Callao', '16:00', '23:00'),
  ('Cecis Fernandini', 'Av. Fernandini, Urb. Fundo La Chalaca',              'Callao', '16:00', '23:00');

-- ─────────────── ROLES ───────────────
INSERT INTO rol (codigo, nombre) VALUES
  ('ADMIN',  'Administrador'),
  ('CAJA',   'Caja'),
  ('MOZO',   'Mozo'),
  ('COCINA', 'Cocina / Parrillero');

-- ─────────────── USUARIOS ───────────────
-- IMPORTANTE: reemplazar los hash por Argon2id reales antes de producción.
-- Generar con:  node -e "require('@node-rs/argon2').hash('tuClave').then(console.log)"
-- El valor de abajo es un marcador; el sistema rechaza el login hasta cambiarlo.
INSERT INTO usuario (sede_id, rol_id, nombres, apellidos, username, password_hash) VALUES
  (1, (SELECT id FROM rol WHERE codigo='ADMIN'),  'Cecilia', 'Propietaria', 'cecis',      '$argon2id$CAMBIAR'),
  (1, (SELECT id FROM rol WHERE codigo='CAJA'),   'Caja',    'Sáenz Peña',  'caja.sp',    '$argon2id$CAMBIAR'),
  (1, (SELECT id FROM rol WHERE codigo='MOZO'),   'Mozo 1',  'Sáenz Peña',  'mozo1.sp',   '$argon2id$CAMBIAR'),
  (1, (SELECT id FROM rol WHERE codigo='MOZO'),   'Mozo 2',  'Sáenz Peña',  'mozo2.sp',   '$argon2id$CAMBIAR'),
  (1, (SELECT id FROM rol WHERE codigo='COCINA'), 'Parrilla','Sáenz Peña',  'parrilla.sp','$argon2id$CAMBIAR'),
  (2, (SELECT id FROM rol WHERE codigo='CAJA'),   'Caja',    'Fernandini',  'caja.fd',    '$argon2id$CAMBIAR'),
  (2, (SELECT id FROM rol WHERE codigo='MOZO'),   'Mozo 1',  'Fernandini',  'mozo1.fd',   '$argon2id$CAMBIAR'),
  (2, (SELECT id FROM rol WHERE codigo='COCINA'), 'Parrilla','Fernandini',  'parrilla.fd','$argon2id$CAMBIAR');

-- Acceso a ambas sedes para quien administra y cobra.
-- El mozo y la cocina no van aquí: están físicamente en un solo local.
INSERT INTO usuario_sede (usuario_id, sede_id)
SELECT u.id, s.id
FROM usuario u
CROSS JOIN sede s
JOIN rol r ON r.id = u.rol_id
WHERE r.codigo IN ('ADMIN','CAJA');

-- ─────────────── MESAS ───────────────
-- Sede 1 · 7 en salón principal + 7 en salón interior
INSERT INTO mesa (sede_id, numero, capacidad, zona, orden)
SELECT 1, n, 4, 'Salón principal', n FROM generate_series(1,7) n;
INSERT INTO mesa (sede_id, numero, capacidad, zona, orden)
SELECT 1, n, 4, 'Salón interior',  n FROM generate_series(8,14) n;

-- Sede 2 · 12 mesas en una sola sala
INSERT INTO mesa (sede_id, numero, capacidad, zona, orden)
SELECT 2, n, 4, 'Salón', n FROM generate_series(1,12) n;

-- ─────────────── MÉTODOS DE PAGO ───────────────
INSERT INTO metodo_pago (nombre, es_efectivo) VALUES
  ('Efectivo', true), ('Yape', false), ('Plin', false),
  ('Tarjeta', false), ('Transferencia', false);

-- ─────────────── CORRELATIVOS ───────────────
INSERT INTO correlativo (sede_id, tipo, serie, ultimo_numero) VALUES
  (1,'BOLETA','B001',0), (1,'FACTURA','F001',0), (1,'NOTA_INTERNA','N001',0),
  (2,'BOLETA','B002',0), (2,'FACTURA','F002',0), (2,'NOTA_INTERNA','N002',0);

-- ─────────────── CATEGORÍAS ───────────────
INSERT INTO categoria (nombre, slug, orden) VALUES
  ('Parrilla',           'parrilla',   1),
  ('Combinados',         'combinados', 2),
  ('Fuentes familiares', 'fuentes',    3),
  ('Bebidas',            'bebidas',    4);

-- ─────────────── PRODUCTOS ───────────────
-- Precios FINALES al público, IGV incluido (régimen MYPE).
INSERT INTO producto
  (categoria_id, nombre, slug, descripcion_corta, precio, requiere_preparacion, estacion, estado, orden)
VALUES
  (1,'Porción de anticucho','porcion-de-anticucho','Dos palos de corazón de res al carbón, con papa', 18.00, true,'PARRILLA','ACTIVO',1),
  (1,'Pancita',             'pancita',             'Incluye papas',                                   16.00, true,'PARRILLA','ACTIVO',2),
  (1,'Choncholí',           'choncholi',           'Incluye papas',                                   16.00, true,'PARRILLA','ACTIVO',3),
  (1,'Criadilla',           'criadilla',           'Incluye papas',                                   16.00, true,'PARRILLA','ACTIVO',4),
  (1,'Mollejitas',          'mollejitas',          'Incluye papas',                                   18.00, true,'PARRILLA','ACTIVO',5),
  (1,'Rachi',               'rachi',               'Porción',                                         22.00, true,'PARRILLA','ACTIVO',6),
  (1,'Pechuga a la parrilla','pechuga-a-la-parrilla','Corte de pollo al carbón',                      24.00, true,'PARRILLA','ACTIVO',7),
  (1,'Chuleta a la parrilla','chuleta-a-la-parrilla','Corte de cerdo al carbón',                      24.00, true,'PARRILLA','ACTIVO',8),
  (1,'Hígado a la parrilla', 'higado-a-la-parrilla', 'Al carbón',                                     22.00, true,'PARRILLA','ACTIVO',9),
  (2,'Combinado 1','combinado-1','Pancita · choncholí · criadilla · 1 palo de anticucho',             26.00, true,'PARRILLA','ACTIVO',1),
  (2,'Mixto 2',    'mixto-2',    'Rachi · pancita · choncholí · criadilla · 1 palo',                  28.00, true,'PARRILLA','ACTIVO',2),
  (3,'Fuente Familiar 1','fuente-familiar-1','Pancita · choncholí · criadilla · 4 palos de anticucho',86.00, true,'PARRILLA','ACTIVO',1),
  (3,'Fuente Familiar 2','fuente-familiar-2','Pancita · choncholí · criadilla · 6 palos de anticucho',96.00, true,'PARRILLA','ACTIVO',2);

-- Marcar los combos como tales
UPDATE producto SET es_combo = true WHERE categoria_id IN (2,3);

-- Historial de precios: la fila de partida de cada producto
INSERT INTO producto_precio (producto_id, precio, motivo)
SELECT id, precio, 'Carga inicial del sistema' FROM producto WHERE precio IS NOT NULL;

-- ─────────────── COMPOSICIÓN DE COMBOS Y FUENTES ───────────────
INSERT INTO producto_componente (combo_id, componente_id, descripcion, cantidad, orden)
SELECT c.id, p.id, d.desc, d.cant, d.orden
FROM (VALUES
  ('combinado-1','pancita',              'Pancita',                  1, 1),
  ('combinado-1','choncholi',            'Choncholí',                1, 2),
  ('combinado-1','criadilla',            'Criadilla',                1, 3),
  ('combinado-1','porcion-de-anticucho', '1 palo de anticucho',      1, 4),
  ('mixto-2','rachi',                    'Rachi',                    1, 1),
  ('mixto-2','pancita',                  'Pancita',                  1, 2),
  ('mixto-2','choncholi',                'Choncholí',                1, 3),
  ('mixto-2','criadilla',                'Criadilla',                1, 4),
  ('mixto-2','porcion-de-anticucho',     '1 palo de anticucho',      1, 5),
  ('fuente-familiar-1','pancita',        'Pancita',                  1, 1),
  ('fuente-familiar-1','choncholi',      'Choncholí',                1, 2),
  ('fuente-familiar-1','criadilla',      'Criadilla',                1, 3),
  ('fuente-familiar-1','porcion-de-anticucho','4 palos de anticucho',4, 4),
  ('fuente-familiar-2','pancita',        'Pancita',                  1, 1),
  ('fuente-familiar-2','choncholi',      'Choncholí',                1, 2),
  ('fuente-familiar-2','criadilla',      'Criadilla',                1, 3),
  ('fuente-familiar-2','porcion-de-anticucho','6 palos de anticucho',6, 4)
) AS d(combo, comp, "desc", cant, orden)
JOIN producto c ON c.slug = d.combo
JOIN producto p ON p.slug = d.comp;

-- ─────────────── CONFIGURACIÓN ───────────────
INSERT INTO configuracion (sede_id, clave, valor) VALUES
  (1,'igv',              '{"tasa":0.18,"incluido_en_precio":true,"desglosar_en_boleta":false}'),
  (1,'propina',          '{"habilitada":false}'),
  (1,'tiempos_objetivo', '{"PARRILLA":12,"COCINA":15,"BARRA":1}'),
  (2,'igv',              '{"tasa":0.18,"incluido_en_precio":true,"desglosar_en_boleta":false}'),
  (2,'propina',          '{"habilitada":false}'),
  (2,'tiempos_objetivo', '{"PARRILLA":12,"COCINA":15,"BARRA":1}');

COMMIT;

-- ═══════════════ VERIFICACIÓN ═══════════════
--  SELECT nombre, (SELECT count(*) FROM mesa WHERE sede_id = sede.id) AS mesas FROM sede;
--    → Cecis Sáenz Peña · 14   |   Cecis Fernandini · 12
--  SELECT categoria, count(*), min(precio), max(precio) FROM v_carta GROUP BY categoria;
--    → Parrilla 9 (16–24) · Combinados 2 (26–28) · Fuentes familiares 2 (86–96)
--  SELECT numero, zona, estado FROM v_mesa WHERE sede_id = 1 ORDER BY zona, numero;
--    → las 14 mesas en DISPONIBLE
