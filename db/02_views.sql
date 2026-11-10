-- ═══════════════════════════════════════════════════════════════════
--  ANTICUCHERÍA CECIS · Vistas
--  El estado de la mesa y la cola de cocina se CALCULAN, no se escriben.
-- ═══════════════════════════════════════════════════════════════════

-- ★ Estado de mesa derivado. Nadie escribe este campo, por eso no se desincroniza.
--   Cerrar la cuenta libera la mesa como efecto automático, no como paso manual.
CREATE OR REPLACE VIEW v_mesa AS
SELECT
  m.id, m.sede_id, m.numero, m.nombre, m.capacidad, m.zona, m.orden,
  CASE
    WHEN NOT m.activa     THEN 'INACTIVA'
    WHEN a.id IS NOT NULL THEN 'OCUPADA'
    WHEN r.id IS NOT NULL THEN 'RESERVADA'
    ELSE 'DISPONIBLE'
  END AS estado,
  a.id       AS atencion_id,
  a.abierta_en,
  u.nombres  AS mozo,
  COALESCE(t.total, 0)      AS total_actual,
  COALESCE(t.sin_precio, 0) AS items_sin_precio,
  COALESCE(t.listos, 0)     AS items_listos
FROM mesa m
LEFT JOIN atencion a
       ON a.mesa_id = m.id AND a.estado IN ('ABIERTA','POR_COBRAR')
LEFT JOIN usuario u ON u.id = a.mozo_id
LEFT JOIN reserva r
       ON r.mesa_id = m.id AND r.estado = 'VIGENTE'
      AND now() BETWEEN r.para_cuando - interval '45 min'
                    AND r.para_cuando + (r.tolerancia_min * interval '1 min')
LEFT JOIN LATERAL (
  SELECT SUM(ci.cantidad * COALESCE(ci.precio_unitario,0))        AS total,
         COUNT(*) FILTER (WHERE NOT ci.precio_definido)           AS sin_precio,
         COUNT(*) FILTER (WHERE ci.estado = 'LISTO')              AS listos
  FROM comanda c
  JOIN comanda_item ci ON ci.comanda_id = c.id
  WHERE c.atencion_id = a.id AND ci.estado <> 'ANULADO'
) t ON true;

-- Cola de cocina: exactamente lo que ve la pantalla del parrillero.
CREATE OR REPLACE VIEW v_cola_cocina AS
SELECT
  ci.id, ci.estado, ci.estacion, ci.cantidad, ci.observacion,
  ci.nombre_snapshot AS producto,
  ci.producto_id,
  c.numero  AS ronda,
  a.id      AS atencion_id,
  a.sede_id,
  a.tipo,
  COALESCE('Mesa ' || m.numero::text, a.nombre_referencia) AS destino,
  u.nombres AS mozo,
  a.mozo_id,
  ci.creado_en,
  -- minutos esperando: alimenta el cronómetro de la tarjeta
  ROUND(EXTRACT(EPOCH FROM (now() - ci.creado_en))/60)::int AS minutos_espera
FROM comanda_item ci
JOIN comanda  c ON c.id = ci.comanda_id
JOIN atencion a ON a.id = c.atencion_id
LEFT JOIN mesa    m ON m.id = a.mesa_id
LEFT JOIN usuario u ON u.id = a.mozo_id
WHERE ci.estado IN ('PENDIENTE','EN_PREPARACION')
  AND ci.estacion <> 'BARRA';

-- Vista de producción agrupada: un GROUP BY, sin perder la trazabilidad.
-- Cada grupo lleva dentro sus mesas; nunca se mezclan los pedidos.
CREATE OR REPLACE VIEW v_produccion AS
SELECT
  sede_id,
  producto,
  estacion,
  SUM(cantidad) AS unidades_pendientes,
  jsonb_agg(jsonb_build_object('destino', destino, 'cant', cantidad, 'item', id, 'estado', estado)
            ORDER BY creado_en) AS desglose,
  MIN(creado_en)      AS espera_desde,
  MAX(minutos_espera) AS peor_espera
FROM v_cola_cocina
GROUP BY sede_id, producto, estacion;

-- Tablero "listos para recoger" que ven todos los mozos de la sede.
CREATE OR REPLACE VIEW v_listos AS
SELECT
  ci.id, ci.nombre_snapshot AS producto, ci.cantidad,
  a.sede_id, a.mozo_id,
  COALESCE('Mesa ' || m.numero::text, a.nombre_referencia) AS destino,
  ci.listo_en,
  ROUND(EXTRACT(EPOCH FROM (now() - ci.listo_en))/60)::int AS minutos_esperando
FROM comanda_item ci
JOIN comanda  c ON c.id = ci.comanda_id
JOIN atencion a ON a.id = c.atencion_id
LEFT JOIN mesa m ON m.id = a.mesa_id
WHERE ci.estado = 'LISTO';

-- Resumen de la jornada abierta: alimenta el dashboard.
CREATE OR REPLACE VIEW v_jornada_resumen AS
SELECT
  j.id AS jornada_id, j.sede_id, j.abierta_en, j.monto_inicial,
  COUNT(DISTINCT a.id)                                    AS atenciones,
  COUNT(DISTINCT cp.id) FILTER (WHERE cp.estado='EMITIDO') AS comprobantes,
  COALESCE(SUM(cp.total) FILTER (WHERE cp.estado='EMITIDO'), 0) AS vendido,
  CASE WHEN COUNT(DISTINCT cp.id) FILTER (WHERE cp.estado='EMITIDO') = 0 THEN 0
       ELSE ROUND(COALESCE(SUM(cp.total) FILTER (WHERE cp.estado='EMITIDO'),0)
            / COUNT(DISTINCT cp.id) FILTER (WHERE cp.estado='EMITIDO'), 2)
  END AS ticket_promedio,
  -- efectivo esperado en caja: inicial + cobros en efectivo + ingresos - egresos
  j.monto_inicial
    + COALESCE((SELECT SUM(p.monto) FROM pago p
                JOIN comprobante c2 ON c2.id = p.comprobante_id
                JOIN metodo_pago mp ON mp.id = p.metodo_id
                WHERE c2.jornada_id = j.id AND c2.estado='EMITIDO' AND mp.es_efectivo), 0)
    + COALESCE((SELECT SUM(mc.monto) FROM movimiento_caja mc
                WHERE mc.jornada_id = j.id AND mc.tipo='INGRESO'), 0)
    - COALESCE((SELECT SUM(mc.monto) FROM movimiento_caja mc
                WHERE mc.jornada_id = j.id AND mc.tipo='EGRESO'), 0)
  AS efectivo_esperado
FROM jornada_caja j
LEFT JOIN atencion    a  ON a.jornada_id  = j.id AND a.estado <> 'ANULADA'
LEFT JOIN comprobante cp ON cp.jornada_id = j.id
GROUP BY j.id;

-- Carta pública: lo único que necesita la landing.
CREATE OR REPLACE VIEW v_carta AS
SELECT
  p.id, p.nombre, p.slug, p.descripcion_corta, p.descripcion,
  p.imagen_url, p.imagen_ancho, p.imagen_alto, p.precio, p.estado, p.orden,
  cat.slug AS categoria_slug, cat.nombre AS categoria, cat.orden AS categoria_orden,
  COALESCE(
    (SELECT jsonb_agg(pc.descripcion ORDER BY pc.orden)
     FROM producto_componente pc WHERE pc.combo_id = p.id), '[]'::jsonb
  ) AS componentes
FROM producto p
JOIN categoria cat ON cat.id = p.categoria_id
WHERE p.visible_carta AND p.estado <> 'INACTIVO' AND cat.activa;
