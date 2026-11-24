-- ═══════════════════════════════════════════════════════════════════
--  ANTICUCHERÍA CECIS · Esquema PostgreSQL 16
--  Etapa 1 · Callao, Perú · Régimen MYPE · precios con IGV incluido
-- ═══════════════════════════════════════════════════════════════════

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS citext;

-- unaccent() no es IMMUTABLE; se envuelve para poder indexarla
CREATE OR REPLACE FUNCTION f_norm(t text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS
  $$ SELECT lower(public.unaccent('public.unaccent', t)) $$;

-- ─────────────── TIPOS ───────────────
CREATE TYPE rol_codigo         AS ENUM ('ADMIN','CAJA','MOZO','COCINA');
CREATE TYPE estado_producto    AS ENUM ('ACTIVO','AGOTADO','INACTIVO');
CREATE TYPE estacion_prep      AS ENUM ('PARRILLA','COCINA','BARRA');
CREATE TYPE tipo_atencion      AS ENUM ('MESA','LLEVAR');
CREATE TYPE estado_atencion    AS ENUM ('ABIERTA','POR_COBRAR','CERRADA','ANULADA');
CREATE TYPE estado_item        AS ENUM ('PENDIENTE','EN_PREPARACION','LISTO','ENTREGADO','ANULADO');
CREATE TYPE tipo_comprobante   AS ENUM ('BOLETA','FACTURA','NOTA_INTERNA');
CREATE TYPE estado_comprobante AS ENUM ('EMITIDO','ANULADO');
CREATE TYPE tipo_documento     AS ENUM ('SIN_DOC','DNI','RUC','CE','PASAPORTE');
CREATE TYPE estado_reserva     AS ENUM ('VIGENTE','CUMPLIDA','EXPIRADA','CANCELADA');

-- ═══════════════ ORGANIZACIÓN ═══════════════

CREATE TABLE sede (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre       text        NOT NULL,
  direccion    text        NOT NULL,
  distrito     text        NOT NULL DEFAULT 'Callao',
  telefono     text,
  whatsapp     text,
  zona_horaria text        NOT NULL DEFAULT 'America/Lima',
  hora_apertura time       NOT NULL DEFAULT '16:00',
  hora_cierre   time       NOT NULL DEFAULT '23:00',
  activa       boolean     NOT NULL DEFAULT true,
  creado_en    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rol (
  id     smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo rol_codigo NOT NULL UNIQUE,
  nombre text       NOT NULL
);

CREATE TABLE usuario (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id        bigint   NOT NULL REFERENCES sede(id),   -- sede base
  rol_id         smallint NOT NULL REFERENCES rol(id),
  nombres        text     NOT NULL,
  apellidos      text     NOT NULL,
  username       citext   NOT NULL UNIQUE,   -- único de por vida, aunque quede inactivo
  password_hash  text     NOT NULL,          -- Argon2id
  pin_hash       text,                       -- PIN corto del mozo (opcional)
  telefono       text,
  activo         boolean  NOT NULL DEFAULT true,   -- baja lógica: jamás se borra
  ultimo_acceso  timestamptz,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_usuario_sede_activo ON usuario (sede_id) WHERE activo;

-- Permite que ADMIN y CAJA cambien de sede desde la plataforma sin re-loguearse.
-- MOZO y COCINA no llevan filas aquí: están físicamente en una sola sede.
CREATE TABLE usuario_sede (
  usuario_id bigint NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
  sede_id    bigint NOT NULL REFERENCES sede(id),
  PRIMARY KEY (usuario_id, sede_id)
);

CREATE TABLE sesion (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  bigint      NOT NULL REFERENCES usuario(id),
  token_hash  text        NOT NULL UNIQUE,
  sede_activa bigint      NOT NULL REFERENCES sede(id),  -- sede seleccionada ahora
  expira_en   timestamptz NOT NULL,
  ip          inet,
  user_agent  text,
  revocada_en timestamptz,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_sesion_viva ON sesion (usuario_id) WHERE revocada_en IS NULL;

CREATE TABLE configuracion (
  sede_id bigint REFERENCES sede(id),
  clave   text  NOT NULL,
  valor   jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (sede_id, clave)
);

-- ═══════════════ CATÁLOGO ═══════════════

CREATE TABLE categoria (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre text     NOT NULL,
  slug   text     NOT NULL UNIQUE,
  orden  smallint NOT NULL DEFAULT 0,
  activa boolean  NOT NULL DEFAULT true
);

CREATE TABLE producto (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  categoria_id         bigint          NOT NULL REFERENCES categoria(id),
  nombre               text            NOT NULL,
  slug                 text            NOT NULL UNIQUE,
  descripcion_corta    text,
  descripcion          text,
  imagen_url           text,
  imagen_ancho         int,
  imagen_alto          int,
  precio               numeric(10,2),          -- precio final al público, IGV incluido
  requiere_preparacion boolean         NOT NULL DEFAULT true,
  estacion             estacion_prep   NOT NULL DEFAULT 'PARRILLA',
  estado               estado_producto NOT NULL DEFAULT 'INACTIVO',
  visible_carta        boolean         NOT NULL DEFAULT true,
  afecto_igv           boolean         NOT NULL DEFAULT true,
  es_combo             boolean         NOT NULL DEFAULT false,
  orden                smallint        NOT NULL DEFAULT 0,
  creado_en            timestamptz     NOT NULL DEFAULT now(),
  actualizado_en       timestamptz     NOT NULL DEFAULT now(),

  -- Un producto sin precio no puede venderse. Lo impide el motor, no el formulario.
  CONSTRAINT chk_precio_activo   CHECK (estado <> 'ACTIVO' OR precio IS NOT NULL),
  CONSTRAINT chk_precio_positivo CHECK (precio IS NULL OR precio > 0),
  -- Lo que no se prepara nace en barra
  CONSTRAINT chk_estacion_barra  CHECK (requiere_preparacion OR estacion = 'BARRA')
);
CREATE INDEX idx_producto_carta ON producto (categoria_id, orden)
  WHERE visible_carta AND estado <> 'INACTIVO';

CREATE TABLE producto_precio (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  producto_id   bigint        NOT NULL REFERENCES producto(id),
  precio        numeric(10,2) NOT NULL CHECK (precio > 0),
  vigente_desde timestamptz   NOT NULL DEFAULT now(),
  vigente_hasta timestamptz,
  usuario_id    bigint        REFERENCES usuario(id),
  motivo        text
);
CREATE INDEX idx_precio_vigente ON producto_precio (producto_id) WHERE vigente_hasta IS NULL;

CREATE TABLE producto_componente (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  combo_id      bigint       NOT NULL REFERENCES producto(id) ON DELETE CASCADE,
  componente_id bigint       REFERENCES producto(id),
  descripcion   text         NOT NULL,
  cantidad      numeric(6,2) NOT NULL DEFAULT 1,
  orden         smallint     NOT NULL DEFAULT 0
);

-- ═══════════════ SALÓN ═══════════════
-- La mesa NO guarda su estado. Se deriva en la vista v_mesa.

CREATE TABLE mesa (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id   bigint   NOT NULL REFERENCES sede(id),
  numero    smallint NOT NULL,
  nombre    text,
  capacidad smallint NOT NULL DEFAULT 4,
  zona      text     NOT NULL DEFAULT 'Salón',
  orden     smallint NOT NULL DEFAULT 0,
  activa    boolean  NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now()
);
-- La numeración se repite entre sedes a propósito: cada local numera desde 1.
CREATE UNIQUE INDEX uq_mesa_numero ON mesa (sede_id, numero) WHERE activa;

CREATE TABLE reserva (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id        bigint         NOT NULL REFERENCES sede(id),
  mesa_id        bigint         REFERENCES mesa(id),
  nombre_cliente text           NOT NULL,
  telefono       text,
  personas       smallint       NOT NULL DEFAULT 2,
  para_cuando    timestamptz    NOT NULL,
  tolerancia_min smallint       NOT NULL DEFAULT 30,
  estado         estado_reserva NOT NULL DEFAULT 'VIGENTE',
  creado_por     bigint         NOT NULL REFERENCES usuario(id),
  creado_en      timestamptz    NOT NULL DEFAULT now()
);
CREATE INDEX idx_reserva_vigente ON reserva (sede_id, para_cuando) WHERE estado = 'VIGENTE';

-- ═══════════════ CAJA ═══════════════

CREATE TABLE jornada_caja (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id            bigint        NOT NULL REFERENCES sede(id),
  abierta_por        bigint        NOT NULL REFERENCES usuario(id),
  abierta_en         timestamptz   NOT NULL DEFAULT now(),
  monto_inicial      numeric(10,2) NOT NULL DEFAULT 0,
  cerrada_por        bigint        REFERENCES usuario(id),
  cerrada_en         timestamptz,
  efectivo_declarado numeric(10,2),   -- arqueo ciego: se declara antes de ver el esperado
  efectivo_esperado  numeric(10,2),
  diferencia         numeric(10,2) GENERATED ALWAYS AS
                     (efectivo_declarado - efectivo_esperado) STORED,
  observacion        text
);
CREATE UNIQUE INDEX uq_jornada_abierta ON jornada_caja (sede_id) WHERE cerrada_en IS NULL;

CREATE TABLE movimiento_caja (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  jornada_id bigint        NOT NULL REFERENCES jornada_caja(id),
  tipo       text          NOT NULL CHECK (tipo IN ('INGRESO','EGRESO')),
  concepto   text          NOT NULL,
  monto      numeric(10,2) NOT NULL CHECK (monto > 0),
  usuario_id bigint        NOT NULL REFERENCES usuario(id),
  creado_en  timestamptz   NOT NULL DEFAULT now()
);

-- ═══════════════ OPERACIÓN ═══════════════

CREATE TABLE atencion (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id           bigint          NOT NULL REFERENCES sede(id),
  jornada_id        bigint          NOT NULL REFERENCES jornada_caja(id),
  tipo              tipo_atencion   NOT NULL,
  mesa_id           bigint          REFERENCES mesa(id),
  nombre_referencia text,                      -- "Pedido: José" — para llamarlo
  mozo_id           bigint          REFERENCES usuario(id),
  comensales        smallint,
  estado            estado_atencion NOT NULL DEFAULT 'ABIERTA',
  abierta_en        timestamptz     NOT NULL DEFAULT now(),
  cerrada_en        timestamptz,
  anulada_por       bigint          REFERENCES usuario(id),
  motivo_anulacion  text,

  CONSTRAINT chk_tipo_mesa   CHECK (tipo <> 'MESA'   OR mesa_id IS NOT NULL),
  CONSTRAINT chk_tipo_llevar CHECK (tipo <> 'LLEVAR' OR nombre_referencia IS NOT NULL)
);
-- ★ Garantía dura: una sola cuenta abierta por mesa. Ni doble clic ni carrera la rompen.
CREATE UNIQUE INDEX uq_atencion_mesa_abierta ON atencion (mesa_id)
  WHERE estado IN ('ABIERTA','POR_COBRAR') AND mesa_id IS NOT NULL;
CREATE INDEX idx_atencion_abierta ON atencion (sede_id, abierta_en DESC)
  WHERE estado IN ('ABIERTA','POR_COBRAR');
CREATE INDEX idx_atencion_jornada ON atencion (jornada_id);

CREATE TABLE comanda (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  atencion_id bigint      NOT NULL REFERENCES atencion(id) ON DELETE CASCADE,
  numero      smallint    NOT NULL,     -- 1ª, 2ª, 3ª ronda de esa mesa
  usuario_id  bigint      NOT NULL REFERENCES usuario(id),
  nota        text,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (atencion_id, numero)
);

-- ★ TABLA CENTRAL: aquí vive el estado y el precio congelado.
CREATE TABLE comanda_item (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comanda_id          bigint        NOT NULL REFERENCES comanda(id) ON DELETE CASCADE,
  producto_id         bigint        REFERENCES producto(id),   -- NULL = fuera de carta
  descripcion_libre   text,                                    -- "Rachi con mollejitas"

  nombre_snapshot     text          NOT NULL,   -- nombre al momento de vender
  precio_unitario     numeric(10,2),            -- precio al momento de vender
  precio_definido     boolean       NOT NULL DEFAULT true,
  afecto_igv          boolean       NOT NULL DEFAULT true,

  cantidad            smallint      NOT NULL CHECK (cantidad > 0),
  observacion         text,                                    -- "uno sin mucha sal"
  estacion            estacion_prep NOT NULL,
  estado              estado_item   NOT NULL DEFAULT 'PENDIENTE',

  iniciado_en         timestamptz,
  listo_en            timestamptz,
  entregado_en        timestamptz,
  anulado_en          timestamptz,
  anulado_por         bigint        REFERENCES usuario(id),
  motivo_anulacion    text,
  precio_asignado_por bigint        REFERENCES usuario(id),
  precio_asignado_en  timestamptz,
  creado_en           timestamptz   NOT NULL DEFAULT now(),

  -- O es producto de la carta, o es fuera de carta. Nunca las dos cosas.
  CONSTRAINT chk_origen CHECK (
    (producto_id IS NOT NULL AND descripcion_libre IS NULL) OR
    (producto_id IS NULL     AND descripcion_libre IS NOT NULL)
  ),
  CONSTRAINT chk_precio_def CHECK (NOT precio_definido OR precio_unitario IS NOT NULL),
  -- Anular exige motivo y responsable. Siempre.
  CONSTRAINT chk_anulacion CHECK (
    estado <> 'ANULADO' OR (motivo_anulacion IS NOT NULL AND anulado_por IS NOT NULL)
  )
);

-- ★ Índice parcial: la pantalla de cocina solo consulta lo pendiente.
-- No crece con el historial; en tres años seguirá siendo diminuto.
CREATE INDEX idx_cola_cocina ON comanda_item (estacion, creado_en)
  WHERE estado IN ('PENDIENTE','EN_PREPARACION');
CREATE INDEX idx_sin_precio   ON comanda_item (comanda_id) WHERE NOT precio_definido;
CREATE INDEX idx_item_comanda ON comanda_item (comanda_id);
CREATE INDEX idx_item_producto ON comanda_item (producto_id) WHERE producto_id IS NOT NULL;

CREATE TABLE item_evento (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id         bigint      NOT NULL REFERENCES comanda_item(id) ON DELETE CASCADE,
  estado_anterior estado_item,
  estado_nuevo    estado_item NOT NULL,
  usuario_id      bigint      NOT NULL REFERENCES usuario(id),
  creado_en       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_evento_item ON item_evento (item_id, creado_en);

-- ═══════════════ CLIENTES ═══════════════

CREATE TABLE cliente (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo_documento   tipo_documento NOT NULL DEFAULT 'SIN_DOC',
  numero_documento text,
  nombre           text           NOT NULL,   -- nombre o razón social
  telefono         text,
  email            citext,
  direccion        text,
  activo           boolean        NOT NULL DEFAULT true,
  creado_en        timestamptz    NOT NULL DEFAULT now(),

  CONSTRAINT chk_doc CHECK (
    (tipo_documento =  'SIN_DOC' AND numero_documento IS NULL) OR
    (tipo_documento <> 'SIN_DOC' AND numero_documento IS NOT NULL)
  ),
  CONSTRAINT chk_dni CHECK (tipo_documento <> 'DNI' OR numero_documento ~ '^[0-9]{8}$'),
  CONSTRAINT chk_ruc CHECK (tipo_documento <> 'RUC' OR numero_documento ~ '^(10|15|17|20)[0-9]{9}$')
);
CREATE UNIQUE INDEX uq_cliente_doc ON cliente (tipo_documento, numero_documento)
  WHERE numero_documento IS NOT NULL;

-- ★ Buscador con autocompletado desde 3 caracteres, tolerante a tildes y typos.
CREATE INDEX idx_cliente_nombre_trgm ON cliente USING gin (f_norm(nombre) gin_trgm_ops);
CREATE INDEX idx_cliente_doc_prefijo ON cliente (numero_documento text_pattern_ops);

-- ═══════════════ COMPROBANTES ═══════════════

CREATE TABLE correlativo (
  sede_id       bigint           NOT NULL REFERENCES sede(id),
  tipo          tipo_comprobante NOT NULL,
  serie         text             NOT NULL,
  ultimo_numero int              NOT NULL DEFAULT 0,
  PRIMARY KEY (sede_id, tipo, serie)
);
-- Uso obligatorio: SELECT ... FOR UPDATE dentro de la misma transacción que inserta.

CREATE TABLE comprobante (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id          bigint             NOT NULL REFERENCES sede(id),
  atencion_id      bigint             NOT NULL REFERENCES atencion(id),
  jornada_id       bigint             NOT NULL REFERENCES jornada_caja(id),
  tipo             tipo_comprobante   NOT NULL,
  serie            text               NOT NULL,
  numero           int                NOT NULL,
  cliente_id       bigint             REFERENCES cliente(id),

  -- Copia congelada de los datos del cliente al emitir
  cliente_nombre   text,
  cliente_tipo_doc tipo_documento     NOT NULL DEFAULT 'SIN_DOC',
  cliente_doc      text,

  -- Se calcula y se guarda para reportes, aunque la BOLETA no lo imprima
  base_imponible   numeric(10,2)      NOT NULL,
  igv              numeric(10,2)      NOT NULL,
  descuento        numeric(10,2)      NOT NULL DEFAULT 0,
  propina          numeric(10,2)      NOT NULL DEFAULT 0,   -- no se usa: va directo al mozo
  total            numeric(10,2)      NOT NULL,
  estado           estado_comprobante NOT NULL DEFAULT 'EMITIDO',
  emitido_por      bigint             NOT NULL REFERENCES usuario(id),
  emitido_en       timestamptz        NOT NULL DEFAULT now(),
  anulado_por      bigint             REFERENCES usuario(id),
  motivo_anulacion text,

  -- Reservado para la futura integración con SUNAT. Hoy siempre NULL.
  sunat_estado     text,
  sunat_hash       text,
  sunat_xml_url    text,

  CONSTRAINT chk_ident CHECK (
    (cliente_tipo_doc =  'SIN_DOC' AND cliente_doc IS NULL) OR
    (cliente_tipo_doc <> 'SIN_DOC' AND cliente_doc IS NOT NULL AND cliente_nombre IS NOT NULL)
  ),
  CONSTRAINT chk_factura CHECK (tipo <> 'FACTURA' OR cliente_tipo_doc = 'RUC'),
  CONSTRAINT chk_total   CHECK (total = base_imponible + igv - descuento + propina),
  UNIQUE (sede_id, tipo, serie, numero)
);
CREATE INDEX idx_comp_jornada ON comprobante (jornada_id);
CREATE INDEX idx_comp_fecha   ON comprobante (sede_id, emitido_en DESC);
CREATE INDEX idx_comp_cliente ON comprobante (cliente_id) WHERE cliente_id IS NOT NULL;

CREATE TABLE comprobante_detalle (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comprobante_id  bigint        NOT NULL REFERENCES comprobante(id) ON DELETE CASCADE,
  item_id         bigint        REFERENCES comanda_item(id),
  descripcion     text          NOT NULL,
  cantidad        smallint      NOT NULL,
  precio_unitario numeric(10,2) NOT NULL,
  importe         numeric(10,2) NOT NULL
);

CREATE TABLE metodo_pago (
  id          smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre      text    NOT NULL UNIQUE,
  es_efectivo boolean NOT NULL DEFAULT false,   -- para el arqueo
  activo      boolean NOT NULL DEFAULT true
);

CREATE TABLE pago (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comprobante_id bigint        NOT NULL REFERENCES comprobante(id) ON DELETE CASCADE,
  metodo_id      smallint      NOT NULL REFERENCES metodo_pago(id),
  monto          numeric(10,2) NOT NULL CHECK (monto > 0),
  referencia     text,                          -- código de operación de Yape
  creado_en      timestamptz   NOT NULL DEFAULT now()
);

-- ═══════════════ CONTROL ═══════════════

CREATE TABLE notificacion (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id         bigint      NOT NULL REFERENCES sede(id),
  destino_usuario bigint      REFERENCES usuario(id),
  destino_rol     rol_codigo,
  tipo            text        NOT NULL,   -- ITEM_LISTO, PRECIO_PENDIENTE...
  titulo          text        NOT NULL,
  mensaje         text,
  payload         jsonb       NOT NULL DEFAULT '{}',
  leida_en        timestamptz,
  creado_en       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_destino CHECK (destino_usuario IS NOT NULL OR destino_rol IS NOT NULL)
);
CREATE INDEX idx_notif_pendiente ON notificacion (destino_usuario, creado_en DESC)
  WHERE leida_en IS NULL;

CREATE TABLE auditoria (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id    bigint      REFERENCES usuario(id),
  entidad       text        NOT NULL,
  entidad_id    bigint,
  accion        text        NOT NULL,   -- CREAR, EDITAR, ANULAR, CERRAR_CAJA
  datos_antes   jsonb,
  datos_despues jsonb,
  ip            inet,
  creado_en     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_auditoria ON auditoria (entidad, entidad_id, creado_en DESC);

CREATE TABLE galeria_imagen (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  seccion text     NOT NULL,     -- hero, callao, ambiente
  url     text     NOT NULL,
  alt     text     NOT NULL,
  ancho   int,
  alto    int,
  orden   smallint NOT NULL DEFAULT 0,
  activa  boolean  NOT NULL DEFAULT true
);

-- ═══════════════════════════════════════════════════════════════════
--  Segunda versión · Inventario de insumos (control de cambios CC-006)
--  El servidor crea estas tablas al arrancar (src/db.mjs → initDb).
--  Cada plato descuenta su receta del stock de la sede cuando queda LISTO.
-- ═══════════════════════════════════════════════════════════════════
CREATE TABLE insumo (
  id            bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  nombre        text          NOT NULL UNIQUE,
  unidad        text          NOT NULL,             -- kg · g · L · unid
  stock_minimo  numeric(10,3) NOT NULL DEFAULT 0,
  activo        boolean       NOT NULL DEFAULT true
);

CREATE TABLE stock_insumo (
  insumo_id  bigint        NOT NULL REFERENCES insumo(id) ON DELETE CASCADE,
  sede_id    bigint        NOT NULL REFERENCES sede(id),
  cantidad   numeric(10,3) NOT NULL DEFAULT 0,      -- puede quedar negativo: avisa que falta registrar un ingreso
  PRIMARY KEY (insumo_id, sede_id)
);

CREATE TABLE receta (
  producto_id  bigint        NOT NULL REFERENCES producto(id) ON DELETE CASCADE,
  insumo_id    bigint        NOT NULL REFERENCES insumo(id) ON DELETE CASCADE,
  cantidad     numeric(10,3) NOT NULL CHECK (cantidad > 0),   -- por unidad vendida
  PRIMARY KEY (producto_id, insumo_id)
);

CREATE TABLE movimiento_insumo (
  id                bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  insumo_id         bigint        NOT NULL REFERENCES insumo(id) ON DELETE CASCADE,
  sede_id           bigint        NOT NULL REFERENCES sede(id),
  tipo              text          NOT NULL,          -- ENTRADA · SALIDA · AJUSTE
  cantidad          numeric(10,3) NOT NULL,          -- con signo
  stock_resultante  numeric(10,3),
  detalle           text,
  usuario           text,
  cuando            timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_mov_insumo_cuando ON movimiento_insumo (cuando DESC);
-- comanda_item.insumos_descontados (boolean) evita descontar dos veces el mismo ítem.
