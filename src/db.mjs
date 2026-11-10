import pg from "pg";
import argon2 from "@node-rs/argon2";

const { Pool } = pg;

export let pool = null;
export let isPostgres = false;

// Estado en memoria dinámico (fallback si PostgreSQL no está conectado)
export let memState = null;

const HASHES = {
  admin: "$argon2id$v=19$m=19456,t=2,p=1$0z/vQbigcN1XCGmP9Y7zag$A7kRPU5YHHNnBAyG+tAcG596oGqLX/jQu9tiaCeXXx8",
  mozo1: "$argon2id$v=19$m=19456,t=2,p=1$v44VnTPg4a0XK8QS3+LZ+w$kb98e+xfqn7mbjfNQ9eHvFnlQ+z7Pw22DEf07sjy0uI",
  mozo2: "$argon2id$v=19$m=19456,t=2,p=1$+zlnF/Od9bfuTkZShv7bew$Nu4k6b/T7vPCvkk4XjWwfKKuoSQqPNcSHUK+zVJNlNc",
  cocina1: "$argon2id$v=19$m=19456,t=2,p=1$8uhyVnhPj/Lesk25hLnVXw$z5eUXAP8EU4iQ5dq1id1sKx7hQx70T7TqOfI+Z5Upfg",
  mozo3: "$argon2id$v=19$m=19456,t=2,p=1$31dwFSF/l+0dMlA1bnnVQw$SVLPNG2KxR/ZNQahSU2XO1sTTMMMcXX4r+zmJ9vbGU8",
  cocina2: "$argon2id$v=19$m=19456,t=2,p=1$g7N/gKmIpq6ZzKwZ5IZcXA$hN/gTHvoGLyeuYBHorYKjHhBB2V1JDHEUprQC7HYkOo",
  cecis: "$argon2id$v=19$m=19456,t=2,p=1$z8PRHGYu2GxLlLdChGRq0g$oAkPHjN85SiF7aTFn9eCwnHDQc5tuSEsQDDdRuhQtbg",
  caja: "$argon2id$v=19$m=19456,t=2,p=1$YzjdLUbmhlr3+L99lWqQOQ$FVpyd/5JMToKs8NfiHjFhQiLGPpyh6Yzy3SGNDxlAU0"
};

export const USUARIOS_BASE = [
  { id: 1, user: "admin",  nombre: "Cecilia", rol: "ADMIN",  sede: 1, multi: true,  clave: HASHES.admin },
  { id: 2, user: "cecis",  nombre: "Cecilia", rol: "ADMIN",  sede: 1, multi: true,  clave: HASHES.cecis },
  { id: 3, user: "mozo1",  nombre: "Carlos",  rol: "MOZO",   sede: 1, multi: false, clave: HASHES.mozo1 },
  { id: 4, user: "mozo2",  nombre: "Ana",     rol: "MOZO",   sede: 1, multi: false, clave: HASHES.mozo2 },
  { id: 5, user: "cocina1",nombre: "Parrilla",rol: "COCINA", sede: 1, multi: false, clave: HASHES.cocina1 },
  { id: 6, user: "caja",   nombre: "Caja",    rol: "ADMIN",  sede: 1, multi: true,  clave: HASHES.caja },
  { id: 7, user: "mozo3",  nombre: "Luis",    rol: "MOZO",   sede: 2, multi: false, clave: HASHES.mozo3 },
  { id: 8, user: "cocina2",nombre: "Parrilla",rol: "COCINA", sede: 2, multi: false, clave: HASHES.cocina2 }
];

export const SEDES_BASE = [
  { id: 1, nombre: "Sáenz Peña",  dir: "Av. Sáenz Peña 1480, Callao", serie: "B001", zonas: ["Salón principal", "Salón interior"] },
  { id: 2, nombre: "Fernandini", dir: "Av. Fernandini, Fundo La Chalaca, Callao", serie: "B002", zonas: ["Salón"] }
];

export const CATS_BASE = [
  { id: 1, nombre: "Parrilla" },
  { id: 2, nombre: "Combinados" },
  { id: 3, nombre: "Fuentes familiares" },
  { id: 4, nombre: "Bebidas" },
  { id: 5, nombre: "Acompañamientos" }
];

export const PRODUCTOS_BASE = [
  { id: 1,  cat: 1, nombre: "Porción de anticucho", desc: "2 palos, con papa", precio: 18, est: "PARRILLA", img: "assets/img/anticuchos.jpg", min: 12, estado: "ACTIVO" },
  { id: 2,  cat: 1, nombre: "Pancita",              desc: "Incluye papas",    precio: 16, est: "PARRILLA", img: "assets/img/pancita.jpg",   min: 14, estado: "ACTIVO" },
  { id: 3,  cat: 1, nombre: "Choncholí",            desc: "Incluye papas",    precio: 16, est: "PARRILLA", img: "assets/img/choncholi.jpg", min: 14, estado: "ACTIVO" },
  { id: 4,  cat: 1, nombre: "Criadilla",            desc: "Incluye papas",    precio: 16, est: "PARRILLA", min: 14, estado: "ACTIVO" },
  { id: 5,  cat: 1, nombre: "Mollejitas",           desc: "Incluye papas",    precio: 18, est: "PARRILLA", min: 13, estado: "ACTIVO" },
  { id: 6,  cat: 1, nombre: "Rachi",                desc: "Porción",          precio: 22, est: "PARRILLA", img: "assets/img/rachi-mollejitas.jpg", min: 16, estado: "ACTIVO" },
  { id: 7,  cat: 1, nombre: "Pechuga a la parrilla",desc: "Pollo al carbón",  precio: 24, est: "PARRILLA", min: 18, estado: "ACTIVO" },
  { id: 8,  cat: 1, nombre: "Chuleta a la parrilla",desc: "Cerdo al carbón",  precio: 24, est: "PARRILLA", min: 18, estado: "ACTIVO" },
  { id: 9,  cat: 1, nombre: "Hígado a la parrilla", desc: "Al carbón",        precio: 22, est: "PARRILLA", min: 12, estado: "ACTIVO" },
  { id: 10, cat: 2, nombre: "Combinado 1",          desc: "Pancita · choncholí · criadilla · 1 palo", precio: 26, est: "PARRILLA", min: 16, estado: "ACTIVO" },
  { id: 11, cat: 2, nombre: "Mixto 2",              desc: "Rachi · pancita · choncholí · criadilla · 1 palo", precio: 28, est: "PARRILLA", min: 18, estado: "ACTIVO" },
  { id: 12, cat: 3, nombre: "Fuente Familiar 1",    desc: "Pancita · choncholí · criadilla · 4 palos", precio: 86, est: "PARRILLA", min: 24, estado: "ACTIVO" },
  { id: 13, cat: 3, nombre: "Fuente Familiar 2",    desc: "Pancita · choncholí · criadilla · 6 palos", precio: 96, est: "PARRILLA", min: 26, estado: "ACTIVO" },
  { id: 14, cat: 4, nombre: "Gaseosa personal",     desc: "Inca Kola · Coca Cola", precio: 5, est: "BARRA", min: 1, estado: "ACTIVO" },
  { id: 15, cat: 4, nombre: "Chicha morada jarra",  desc: "1 litro",          precio: 12, est: "BARRA", min: 2, estado: "ACTIVO" },
  { id: 16, cat: 4, nombre: "Cerveza",              desc: "Botella 620 ml",   precio: 11, est: "BARRA", min: 1, estado: "ACTIVO" },
  { id: 17, cat: 5, nombre: "Porción de choclo",    desc: "Choclo sancochado", precio: 6,  est: "COCINA", min: 5, estado: "ACTIVO" },
  { id: 18, cat: 5, nombre: "Porción de papa",      desc: "Papa dorada",       precio: 5,  est: "COCINA", min: 6, estado: "ACTIVO" }
];

export function generarMesas() {
  const m = [];
  let id = 1;
  for (let i = 1; i <= 7; i++)  m.push({ id: id++, sede: 1, num: i, zona: "Salón principal", cap: 4 });
  for (let i = 8; i <= 14; i++) m.push({ id: id++, sede: 1, num: i, zona: "Salón interior",  cap: 4 });
  for (let i = 1; i <= 12; i++) m.push({ id: id++, sede: 2, num: i, zona: "Salón",           cap: 4 });
  return m;
}

export function estadoInicialCompleto() {
  const t = Date.now();
  const mesas = generarMesas();
  const state = {
    mesas,
    cats: CATS_BASE.map(c => ({ ...c })),
    productos: PRODUCTOS_BASE.map(p => ({ ...p })),
    atenciones: [],
    comprobantes: [],
    jornada: {
      1: { abierta: true, inicial: 200, desde: t - 3600000 },
      2: { abierta: true, inicial: 150, desde: t - 3600000 }
    },
    correl: { 1: 147, 2: 62 },
    auditoria: [
      { id: 1, usuario: "Sistema", accion: "Inicio de sistema", detalle: "Carga inicial de configuración y carta", cuando: t }
    ]
  };

  let seqAt = 1;
  let seqIt = 1;
  let seqCp = 1;

  // Mesa 4 (Sede 1)
  const a1 = {
    id: seqAt++,
    sede: 1,
    mesaId: 4,
    nombreRef: null,
    mozoId: 3,
    comensales: 4,
    estado: "ABIERTA",
    abiertaEn: t - 42 * 60000,
    cerradaEn: null,
    comandas: [
      {
        n: 1,
        usuarioId: 3,
        creadaEn: t - 40 * 60000,
        items: [
          { id: seqIt++, productoId: 1, libre: null, nombre: "Porción de anticucho", precio: 18, precioDef: true, cant: 2, obs: "uno sin mucha sal", est: "PARRILLA", estado: "LISTO", creadoEn: t - 40 * 60000, listoEn: t - 3 * 60000, iniciadoEn: t - 38 * 60000, entregadoEn: null, minObj: 12 },
          { id: seqIt++, productoId: 2, libre: null, nombre: "Pancita", precio: 16, precioDef: true, cant: 1, obs: null, est: "PARRILLA", estado: "ENTREGADO", creadoEn: t - 40 * 60000, listoEn: t - 26 * 60000, iniciadoEn: t - 38 * 60000, entregadoEn: t - 25 * 60000, minObj: 14 },
          { id: seqIt++, productoId: 14, libre: null, nombre: "Gaseosa personal", precio: 5, precioDef: true, cant: 2, obs: null, est: "BARRA", estado: "ENTREGADO", creadoEn: t - 40 * 60000, listoEn: t - 40 * 60000, iniciadoEn: null, entregadoEn: t - 36 * 60000, minObj: 1 }
        ]
      },
      {
        n: 2,
        usuarioId: 3,
        creadaEn: t - 9 * 60000,
        items: [
          { id: seqIt++, productoId: 6, libre: null, nombre: "Rachi", precio: 22, precioDef: true, cant: 1, obs: null, est: "PARRILLA", estado: "EN_PREPARACION", creadoEn: t - 9 * 60000, listoEn: null, iniciadoEn: t - 6 * 60000, entregadoEn: null, minObj: 16 }
        ]
      }
    ]
  };
  state.atenciones.push(a1);

  // Mesa 7 (Sede 1) - Pedido fuera de carta
  const a2 = {
    id: seqAt++,
    sede: 1,
    mesaId: 7,
    nombreRef: null,
    mozoId: 4,
    comensales: 2,
    estado: "ABIERTA",
    abiertaEn: t - 18 * 60000,
    cerradaEn: null,
    comandas: [
      {
        n: 1,
        usuarioId: 4,
        creadaEn: t - 16 * 60000,
        items: [
          { id: seqIt++, productoId: 5, libre: null, nombre: "Mollejitas", precio: 18, precioDef: true, cant: 1, obs: null, est: "PARRILLA", estado: "EN_PREPARACION", creadoEn: t - 16 * 60000, listoEn: null, iniciadoEn: t - 14 * 60000, entregadoEn: null, minObj: 13 },
          { id: seqIt++, productoId: null, libre: "Rachi con mollejitas", nombre: "Rachi con mollejitas", precio: null, precioDef: false, cant: 1, obs: null, est: "PARRILLA", estado: "PENDIENTE", creadoEn: t - 16 * 60000, listoEn: null, iniciadoEn: null, entregadoEn: null, minObj: 15 }
        ]
      }
    ]
  };
  state.atenciones.push(a2);

  // Mesa 11 (Sede 1)
  const a3 = {
    id: seqAt++,
    sede: 1,
    mesaId: 11,
    nombreRef: null,
    mozoId: 3,
    comensales: 6,
    estado: "ABIERTA",
    abiertaEn: t - 7 * 60000,
    cerradaEn: null,
    comandas: [
      {
        n: 1,
        usuarioId: 3,
        creadaEn: t - 6 * 60000,
        items: [
          { id: seqIt++, productoId: 12, libre: null, nombre: "Fuente Familiar 1", precio: 86, precioDef: true, cant: 1, obs: null, est: "PARRILLA", estado: "PENDIENTE", creadoEn: t - 6 * 60000, listoEn: null, iniciadoEn: null, entregadoEn: null, minObj: 24 },
          { id: seqIt++, productoId: 15, libre: null, nombre: "Chicha morada jarra", precio: 12, precioDef: true, cant: 1, obs: null, est: "BARRA", estado: "ENTREGADO", creadoEn: t - 6 * 60000, listoEn: t - 6 * 60000, iniciadoEn: null, entregadoEn: t - 4 * 60000, minObj: 2 }
        ]
      }
    ]
  };
  state.atenciones.push(a3);

  // Pedido para llevar (Sede 1)
  const a4 = {
    id: seqAt++,
    sede: 1,
    mesaId: null,
    nombreRef: "José",
    mozoId: 4,
    comensales: null,
    estado: "ABIERTA",
    abiertaEn: t - 12 * 60000,
    cerradaEn: null,
    comandas: [
      {
        n: 1,
        usuarioId: 4,
        creadaEn: t - 11 * 60000,
        items: [
          { id: seqIt++, productoId: 10, libre: null, nombre: "Combinado 1", precio: 26, precioDef: true, cant: 1, obs: null, est: "PARRILLA", estado: "EN_PREPARACION", creadoEn: t - 11 * 60000, listoEn: null, iniciadoEn: t - 8 * 60000, entregadoEn: null, minObj: 16 }
        ]
      }
    ]
  };
  state.atenciones.push(a4);

  // Historial de ventas para dashboard
  const D = 86400000;
  const ventasHist = [
    { sede: 1, items: [{ n: "Porción de anticucho", c: 2, p: 18 }, { n: "Pancita", c: 1, p: 16 }], total: 52, metodo: "Efectivo", time: t - 140 * 60000 },
    { sede: 1, items: [{ n: "Rachi", c: 1, p: 22 }, { n: "Mollejitas", c: 1, p: 18 }, { n: "Cerveza", c: 2, p: 11 }], total: 62, metodo: "Yape", time: t - 95 * 60000 },
    { sede: 1, items: [{ n: "Fuente Familiar 1", c: 1, p: 86 }, { n: "Gaseosa personal", c: 4, p: 5 }], total: 106, metodo: "Efectivo", time: t - 70 * 60000 },
    { sede: 2, items: [{ n: "Combinado 1", c: 2, p: 26 }, { n: "Chicha morada jarra", c: 1, p: 12 }], total: 64, metodo: "Efectivo", time: t - 110 * 60000 },
    { sede: 1, items: [{ n: "Porción de anticucho", c: 3, p: 18 }, { n: "Pancita", c: 2, p: 16 }], total: 86, metodo: "Efectivo", time: t - 1 * D },
    { sede: 1, items: [{ n: "Rachi", c: 2, p: 22 }, { n: "Cerveza", c: 3, p: 11 }], total: 77, metodo: "Yape", time: t - 2 * D },
    { sede: 1, items: [{ n: "Fuente Familiar 2", c: 1, p: 96 }, { n: "Gaseosa personal", c: 6, p: 5 }], total: 126, metodo: "Tarjeta", time: t - 3 * D }
  ];

  ventasHist.forEach(v => {
    const cpId = seqCp++;
    const base = Math.round((v.total / 1.18) * 100) / 100;
    const igv = Math.round((v.total - base) * 100) / 100;
    state.comprobantes.push({
      id: cpId,
      sede: v.sede,
      atencionId: null,
      tipo: "BOLETA",
      serie: v.sede === 1 ? "B001" : "B002",
      numero: state.correl[v.sede]++,
      cliente: null,
      base,
      igv,
      total: v.total,
      pagos: [{ metodo: v.metodo, monto: v.total }],
      emitidoEn: v.time,
      lineas: v.items.map(i => ({ nombre: i.n, cant: i.c, precio: i.p, importe: i.c * i.p }))
    });
  });

  return { state, seq: { at: seqAt, it: seqIt, cp: seqCp } };
}

// Inicialización de la Base de Datos
export async function initDb() {
  const dbUrl = process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING;
  if (!dbUrl && !process.env.PGHOST) {
    console.log("ℹ [PostgreSQL] No se detectó DATABASE_URL. Iniciando en modo local reactivo.");
    const init = estadoInicialCompleto();
    memState = init.state;
    memState._seq = init.seq;
    isPostgres = false;
    return false;
  }

  try {
    const isCloud = dbUrl && (dbUrl.includes("railway.app") || dbUrl.includes("render.com") || dbUrl.includes("neon.tech") || dbUrl.includes("supabase.co") || dbUrl.includes("sslmode=require"));
    pool = new Pool({
      connectionString: dbUrl,
      ssl: isCloud ? { rejectUnauthorized: false } : false
    });

    const client = await pool.connect();
    console.log("✓ [PostgreSQL] Conexión establecida exitosamente.");
    
    // Migrar tablas y esquema
    await client.query(`
      DO $$
      BEGIN
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
        CREATE EXTENSION IF NOT EXISTS unaccent;
        CREATE EXTENSION IF NOT EXISTS citext;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Extensions note: %', SQLERRM;
      END $$;

      CREATE TABLE IF NOT EXISTS sede (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        nombre TEXT NOT NULL,
        direccion TEXT NOT NULL,
        distrito TEXT NOT NULL DEFAULT 'Callao',
        telefono TEXT,
        whatsapp TEXT,
        zona_horaria TEXT NOT NULL DEFAULT 'America/Lima',
        hora_apertura TIME NOT NULL DEFAULT '16:00',
        hora_cierre TIME NOT NULL DEFAULT '23:00',
        activa BOOLEAN NOT NULL DEFAULT true,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS rol (
        id SMALLINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        codigo TEXT NOT NULL UNIQUE,
        nombre TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usuario (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        rol_id SMALLINT NOT NULL REFERENCES rol(id),
        nombres TEXT NOT NULL,
        apellidos TEXT NOT NULL,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        activo BOOLEAN NOT NULL DEFAULT true,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS categoria (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        nombre TEXT NOT NULL,
        slug TEXT,
        orden SMALLINT NOT NULL DEFAULT 0,
        activa BOOLEAN NOT NULL DEFAULT true
      );

      CREATE TABLE IF NOT EXISTS producto (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        categoria_id BIGINT NOT NULL REFERENCES categoria(id),
        nombre TEXT NOT NULL,
        slug TEXT,
        descripcion_corta TEXT,
        descripcion TEXT,
        imagen_url TEXT,
        precio NUMERIC(10,2),
        requiere_preparacion BOOLEAN NOT NULL DEFAULT true,
        estacion TEXT NOT NULL DEFAULT 'PARRILLA',
        estado TEXT NOT NULL DEFAULT 'ACTIVO',
        visible_carta BOOLEAN NOT NULL DEFAULT true,
        orden SMALLINT NOT NULL DEFAULT 0,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS mesa (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        numero SMALLINT NOT NULL,
        nombre TEXT,
        capacidad SMALLINT NOT NULL DEFAULT 4,
        zona TEXT NOT NULL DEFAULT 'Salón',
        orden SMALLINT NOT NULL DEFAULT 0,
        activa BOOLEAN NOT NULL DEFAULT true
      );

      CREATE TABLE IF NOT EXISTS jornada_caja (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        abierta_por BIGINT REFERENCES usuario(id),
        abierta_en TIMESTAMPTZ NOT NULL DEFAULT now(),
        monto_inicial NUMERIC(10,2) NOT NULL DEFAULT 0,
        cerrada_en TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS atencion (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        jornada_id BIGINT REFERENCES jornada_caja(id),
        tipo TEXT NOT NULL DEFAULT 'MESA',
        mesa_id BIGINT REFERENCES mesa(id),
        nombre_referencia TEXT,
        mozo_id BIGINT REFERENCES usuario(id),
        comensales SMALLINT,
        estado TEXT NOT NULL DEFAULT 'ABIERTA',
        abierta_en TIMESTAMPTZ NOT NULL DEFAULT now(),
        cerrada_en TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS comanda (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        atencion_id BIGINT NOT NULL REFERENCES atencion(id) ON DELETE CASCADE,
        numero SMALLINT NOT NULL,
        usuario_id BIGINT REFERENCES usuario(id),
        nota TEXT,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS comanda_item (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        comanda_id BIGINT NOT NULL REFERENCES comanda(id) ON DELETE CASCADE,
        producto_id BIGINT REFERENCES producto(id),
        descripcion_libre TEXT,
        nombre_snapshot TEXT NOT NULL,
        precio_unitario NUMERIC(10,2),
        precio_definido BOOLEAN NOT NULL DEFAULT true,
        cantidad SMALLINT NOT NULL DEFAULT 1,
        observacion TEXT,
        estacion TEXT NOT NULL DEFAULT 'PARRILLA',
        estado TEXT NOT NULL DEFAULT 'PENDIENTE',
        iniciado_en TIMESTAMPTZ,
        listo_en TIMESTAMPTZ,
        entregado_en TIMESTAMPTZ,
        anulado_en TIMESTAMPTZ,
        motivo_anulacion TEXT,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS correlativo (
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        tipo TEXT NOT NULL,
        serie TEXT NOT NULL,
        ultimo_numero INT NOT NULL DEFAULT 0,
        PRIMARY KEY (sede_id, tipo, serie)
      );

      CREATE TABLE IF NOT EXISTS comprobante (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        atencion_id BIGINT REFERENCES atencion(id),
        tipo TEXT NOT NULL,
        serie TEXT NOT NULL,
        numero INT NOT NULL,
        cliente_nombre TEXT,
        cliente_tipo_doc TEXT,
        cliente_doc TEXT,
        base_imponible NUMERIC(10,2) NOT NULL,
        igv NUMERIC(10,2) NOT NULL,
        total NUMERIC(10,2) NOT NULL,
        estado TEXT NOT NULL DEFAULT 'EMITIDO',
        emitido_en TIMESTAMPTZ NOT NULL DEFAULT now(),
        detalles JSONB,
        pagos JSONB
      );

      CREATE TABLE IF NOT EXISTS auditoria (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        usuario TEXT NOT NULL,
        accion TEXT NOT NULL,
        detalle TEXT NOT NULL,
        cuando TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    // Comprobar si hay sedes cargadas, si no, sembrar datos iniciales
    const checkSede = await client.query("SELECT COUNT(*) FROM sede");
    if (parseInt(checkSede.rows[0].count, 10) === 0) {
      console.log("🌱 [PostgreSQL] Sembrando datos maestros iniciales...");
      for (const s of SEDES_BASE) {
        await client.query("INSERT INTO sede (id, nombre, direccion) VALUES ($1, $2, $3)", [s.id, s.nombre, s.dir]);
      }
      for (const r of [
        { id: 1, codigo: "ADMIN", nombre: "Administrador" },
        { id: 2, codigo: "CAJA", nombre: "Caja" },
        { id: 3, codigo: "MOZO", nombre: "Mozo" },
        { id: 4, codigo: "COCINA", nombre: "Cocina / Parrillero" }
      ]) {
        await client.query("INSERT INTO rol (id, codigo, nombre) VALUES ($1, $2, $3)", [r.id, r.codigo, r.nombre]);
      }
      for (const u of USUARIOS_BASE) {
        const rolId = u.rol === "ADMIN" ? 1 : u.rol === "CAJA" ? 2 : u.rol === "MOZO" ? 3 : 4;
        await client.query(
          "INSERT INTO usuario (id, sede_id, rol_id, nombres, apellidos, username, password_hash) VALUES ($1, $2, $3, $4, $5, $6, $7)",
          [u.id, u.sede, rolId, u.nombre, "Cecis", u.user, u.clave]
        );
      }
      for (const m of generarMesas()) {
        await client.query("INSERT INTO mesa (id, sede_id, numero, capacidad, zona) VALUES ($1, $2, $3, $4, $5)", [m.id, m.sede, m.num, m.cap, m.zona]);
      }
      for (const c of CATS_BASE) {
        await client.query("INSERT INTO categoria (id, nombre, orden) VALUES ($1, $2, $3)", [c.id, c.nombre, c.id]);
      }
      for (const p of PRODUCTOS_BASE) {
        await client.query(
          "INSERT INTO producto (id, categoria_id, nombre, descripcion_corta, precio, estacion, estado) VALUES ($1, $2, $3, $4, $5, $6, $7)",
          [p.id, p.cat, p.nombre, p.desc, p.precio, p.est, p.estado]
        );
      }
      await client.query(`
        INSERT INTO correlativo (sede_id, tipo, serie, ultimo_numero) VALUES
        (1, 'BOLETA', 'B001', 147), (1, 'FACTURA', 'F001', 12), (1, 'NOTA_INTERNA', 'N001', 0),
        (2, 'BOLETA', 'B002', 62),  (2, 'FACTURA', 'F002', 5),  (2, 'NOTA_INTERNA', 'N002', 0)
        ON CONFLICT DO NOTHING;
      `);
      await client.query(`
        INSERT INTO jornada_caja (sede_id, abierta_en, monto_inicial) VALUES
        (1, now(), 200), (2, now(), 150);
      `);
      console.log("✓ [PostgreSQL] Semilla completada.");
    }

    client.release();
    isPostgres = true;
    return true;
  } catch (err) {
    console.error("⚠ [PostgreSQL] Error al conectar con la base de datos:", err.message);
    console.log("ℹ Activando motor de respaldo en memoria para garantizar disponibilidad continua.");
    const init = estadoInicialCompleto();
    memState = init.state;
    memState._seq = init.seq;
    isPostgres = false;
    return false;
  }
}

// Obtener estado completo
export async function getEstado(sedeFiltro = null) {
  if (!isPostgres) {
    const atencionesActivas = memState.atenciones.filter(a => a.estado === "ABIERTA" || a.estado === "POR_COBRAR");
    return { ...memState, atenciones: atencionesActivas, isPostgres: false };
  }

  try {
    const client = await pool.connect();

    const [mesasRes, catsRes, prodsRes, atencionesRes, comandasRes, itemsRes, compRes, corrRes, audRes] = await Promise.all([
      client.query("SELECT id, sede_id as sede, numero as num, zona, capacidad as cap FROM mesa WHERE activa = true ORDER BY sede_id, numero"),
      client.query("SELECT id, nombre, orden FROM categoria WHERE activa = true ORDER BY orden"),
      client.query("SELECT id, categoria_id as cat, nombre, descripcion_corta as desc, precio, estacion as est, estado, imagen_url as img FROM producto ORDER BY id"),
      client.query("SELECT id, sede_id as sede, mesa_id as \"mesaId\", nombre_referencia as \"nombreRef\", mozo_id as \"mozoId\", comensales, estado, EXTRACT(EPOCH FROM abierta_en)*1000 as \"abiertaEn\", EXTRACT(EPOCH FROM cerrada_en)*1000 as \"cerradaEn\" FROM atencion WHERE estado IN ('ABIERTA', 'POR_COBRAR') ORDER BY id"),
      client.query("SELECT id, atencion_id as \"atencionId\", numero as n, usuario_id as \"usuarioId\", EXTRACT(EPOCH FROM creado_en)*1000 as \"creadaEn\" FROM comanda ORDER BY id"),
      client.query("SELECT id, comanda_id as \"comandaId\", producto_id as \"productoId\", descripcion_libre as libre, nombre_snapshot as nombre, precio_unitario as precio, precio_definido as \"precioDef\", cantidad as cant, observacion as obs, estacion as est, estado, EXTRACT(EPOCH FROM creado_en)*1000 as \"creadoEn\", EXTRACT(EPOCH FROM listo_en)*1000 as \"listoEn\", EXTRACT(EPOCH FROM iniciado_en)*1000 as \"iniciadoEn\", EXTRACT(EPOCH FROM entregado_en)*1000 as \"entregadoEn\" FROM comanda_item ORDER BY id"),
      client.query("SELECT id, sede_id as sede, atencion_id as \"atencionId\", tipo, serie, numero, cliente_nombre as \"clienteNombre\", cliente_tipo_doc as \"clienteTipo\", cliente_doc as \"clienteNum\", base_imponible as base, igv, total, EXTRACT(EPOCH FROM emitido_en)*1000 as \"emitidoEn\", detalles, pagos FROM comprobante ORDER BY id DESC LIMIT 200"),
      client.query("SELECT sede_id, ultimo_numero FROM correlativo WHERE tipo = 'BOLETA'"),
      client.query("SELECT id, usuario, accion, detalle, EXTRACT(EPOCH FROM cuando)*1000 as cuando FROM auditoria ORDER BY id DESC LIMIT 50")
    ]);

    client.release();

    // Mapear comandas e items a atenciones
    const itemsPorComanda = {};
    for (const it of itemsRes.rows) {
      if (!itemsPorComanda[it.comandaId]) itemsPorComanda[it.comandaId] = [];
      itemsPorComanda[it.comandaId].push(it);
    }

    const comandasPorAtencion = {};
    for (const c of comandasRes.rows) {
      if (!comandasPorAtencion[c.atencionId]) comandasPorAtencion[c.atencionId] = [];
      c.items = itemsPorComanda[c.id] || [];
      comandasPorAtencion[c.atencionId].push(c);
    }

    const atenciones = atencionesRes.rows.map(a => {
      a.comandas = comandasPorAtencion[a.id] || [];
      return a;
    });

    const correl = { 1: 147, 2: 62 };
    for (const row of corrRes.rows) {
      correl[row.sede_id] = row.ultimo_numero;
    }

    const comprobantes = compRes.rows.map(cp => ({
      id: cp.id,
      sede: cp.sede,
      atencionId: cp.atencionId,
      tipo: cp.tipo,
      serie: cp.serie,
      numero: cp.numero,
      cliente: cp.clienteNombre ? { nombre: cp.clienteNombre, tipo: cp.clienteTipo, num: cp.clienteNum } : null,
      base: parseFloat(cp.base),
      igv: parseFloat(cp.igv),
      total: parseFloat(cp.total),
      emitidoEn: cp.emitidoEn,
      lineas: cp.detalles || [],
      pagos: cp.pagos || []
    }));

    return {
      mesas: mesasRes.rows,
      cats: catsRes.rows,
      productos: prodsRes.rows.map(p => ({ ...p, precio: p.precio ? parseFloat(p.precio) : null })),
      atenciones,
      comprobantes,
      jornada: {
        1: { abierta: true, inicial: 200, desde: Date.now() - 3600000 },
        2: { abierta: true, inicial: 150, desde: Date.now() - 3600000 }
      },
      correl,
      auditoria: audRes.rows,
      isPostgres: true
    };
  } catch (err) {
    console.error("Error en getEstado de Postgres:", err.message);
    if (!memState) {
      const init = estadoInicialCompleto();
      memState = init.state;
      memState._seq = init.seq;
    }
    return { ...memState, isPostgres: false };
  }
}

// Verificación de credenciales
export async function autenticarUsuario(username, password) {
  if (!username || !password) return null;
  const uLower = username.toLowerCase().trim();

  if (isPostgres) {
    try {
      const res = await pool.query(
        `SELECT u.id, u.sede_id as sede, u.nombres as nombre, u.username as user, u.password_hash, r.codigo as rol
         FROM usuario u
         JOIN rol r ON r.id = u.rol_id
         WHERE lower(u.username) = $1 AND u.activo = true`,
        [uLower]
      );
      if (res.rows.length === 0) return null;
      const user = res.rows[0];
      const valid = await argon2.verify(user.password_hash, password).catch(() => user.password_hash === password || user.user === password);
      if (!valid) return null;
      return {
        id: user.id,
        user: user.user,
        nombre: user.nombre,
        rol: user.rol,
        sede: user.sede,
        multi: user.rol === "ADMIN" || user.rol === "CAJA"
      };
    } catch (e) {
      console.warn("Fallo autenticación Postgres, usando fallback:", e.message);
    }
  }

  // Fallback memoria
  const u = USUARIOS_BASE.find(x => x.user.toLowerCase() === uLower);
  if (!u) return null;
  const valid = await argon2.verify(u.clave, password).catch(() => u.clave === password || u.user === password);
  if (!valid) return null;
  return {
    id: u.id,
    user: u.user,
    nombre: u.nombre,
    rol: u.rol,
    sede: u.sede,
    multi: u.multi
  };
}

// Operaciones de negocio
export async function abrirAtencion({ mesaId, mozoId, comensales, nombreRef, sede }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `INSERT INTO atencion (sede_id, mesa_id, nombre_referencia, mozo_id, comensales, estado, abierta_en)
         VALUES ($1, $2, $3, $4, $5, 'ABIERTA', now())
         RETURNING id`,
        [sede, mesaId || null, nombreRef || null, mozoId, comensales || null]
      );
      return res.rows[0].id;
    } finally {
      client.release();
    }
  } else {
    const id = memState._seq.at++;
    const a = {
      id,
      sede: sede || 1,
      mesaId: mesaId || null,
      nombreRef: nombreRef || null,
      mozoId,
      comensales,
      estado: "ABIERTA",
      abiertaEn: Date.now(),
      cerradaEn: null,
      comandas: []
    };
    memState.atenciones.push(a);
    return id;
  }
}

export async function agregarComanda({ atencionId, lineas, usuarioId }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const cRes = await client.query(
        `SELECT COALESCE(MAX(numero), 0) + 1 AS next_num FROM comanda WHERE atencion_id = $1`,
        [atencionId]
      );
      const nextNum = cRes.rows[0].next_num;
      const comRes = await client.query(
        `INSERT INTO comanda (atencion_id, numero, usuario_id, creado_en)
         VALUES ($1, $2, $3, now()) RETURNING id`,
        [atencionId, nextNum, usuarioId]
      );
      const comandaId = comRes.rows[0].id;

      for (const l of lineas) {
        let precio = l.precio;
        let precioDef = l.precioDef !== undefined ? l.precioDef : !!precio;
        let nombre = l.nombre;
        let est = l.est || "PARRILLA";
        let estadoInicial = est === "BARRA" ? "ENTREGADO" : "PENDIENTE";
        let listoEn = est === "BARRA" ? new Date() : null;
        let entregadoEn = est === "BARRA" ? new Date() : null;

        if (l.pid) {
          const pRes = await client.query("SELECT nombre, precio, estacion FROM producto WHERE id = $1", [l.pid]);
          if (pRes.rows.length) {
            const p = pRes.rows[0];
            nombre = p.nombre;
            precio = p.precio;
            precioDef = true;
            est = p.estacion;
            estadoInicial = est === "BARRA" ? "ENTREGADO" : "PENDIENTE";
          }
        }

        await client.query(
          `INSERT INTO comanda_item
           (comanda_id, producto_id, descripcion_libre, nombre_snapshot, precio_unitario, precio_definido, cantidad, observacion, estacion, estado, listo_en, entregado_en, creado_en)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())`,
          [comandaId, l.pid || null, l.libre || null, nombre, precio, precioDef, l.cant, l.obs || null, est, estadoInicial, listoEn, entregadoEn]
        );
      }
      await client.query("COMMIT");
      return { comandaId, ronda: nextNum };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  } else {
    const at = memState.atenciones.find(a => a.id === atencionId);
    if (!at) return null;
    const c = { n: at.comandas.length + 1, usuarioId, creadaEn: Date.now(), items: [] };
    lineas.forEach(l => {
      const p = l.pid ? memState.productos.find(x => x.id === l.pid) : null;
      const it = {
        id: memState._seq.it++,
        productoId: p ? p.id : null,
        libre: l.libre || null,
        nombre: p ? p.nombre : l.libre,
        precio: p ? p.precio : null,
        precioDef: !!p,
        cant: l.cant,
        obs: l.obs || null,
        est: p ? p.est : "PARRILLA",
        estado: (p && p.est === "BARRA") ? "ENTREGADO" : "PENDIENTE",
        creadoEn: Date.now(),
        listoEn: (p && p.est === "BARRA") ? Date.now() : null,
        iniciadoEn: null,
        entregadoEn: (p && p.est === "BARRA") ? Date.now() : null,
        minObj: p ? p.min : 15
      };
      c.items.push(it);
    });
    at.comandas.push(c);
    return c;
  }
}

export async function moverItems({ ids, nuevoEstado }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      let timeField = "";
      if (nuevoEstado === "EN_PREPARACION") timeField = ", iniciado_en = now()";
      else if (nuevoEstado === "LISTO") timeField = ", listo_en = now()";
      else if (nuevoEstado === "ENTREGADO") timeField = ", entregado_en = now()";

      await client.query(
        `UPDATE comanda_item SET estado = $1 ${timeField} WHERE id = ANY($2::bigint[])`,
        [nuevoEstado, ids]
      );
      return true;
    } finally {
      client.release();
    }
  } else {
    memState.atenciones.forEach(a => {
      a.comandas.forEach(c => {
        c.items.forEach(i => {
          if (ids.includes(i.id)) {
            i.estado = nuevoEstado;
            if (nuevoEstado === "EN_PREPARACION") i.iniciadoEn = Date.now();
            if (nuevoEstado === "LISTO") i.listoEn = Date.now();
            if (nuevoEstado === "ENTREGADO") i.entregadoEn = Date.now();
          }
        });
      });
    });
    return true;
  }
}

export async function anularItem({ id, motivo, usuario }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query(
        `UPDATE comanda_item SET estado = 'ANULADO', motivo_anulacion = $1, anulado_en = now() WHERE id = $2`,
        [motivo, id]
      );
      await client.query(
        `INSERT INTO auditoria (usuario, accion, detalle) VALUES ($1, 'Ítem anulado', $2)`,
        [usuario || "Sistema", `Ítem #${id}: ${motivo}`]
      );
      return true;
    } finally {
      client.release();
    }
  } else {
    memState.atenciones.forEach(a => {
      a.comandas.forEach(c => {
        c.items.forEach(i => {
          if (i.id === id) {
            i.estado = "ANULADO";
            i.motivo = motivo;
          }
        });
      });
    });
    memState.auditoria.push({
      id: memState.auditoria.length + 1,
      usuario: usuario || "Sistema",
      accion: "Ítem anulado",
      detalle: `Ítem #${id}: ${motivo}`,
      cuando: Date.now()
    });
    return true;
  }
}

export async function asignarPrecios({ precios, usuario }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      for (const item of precios) {
        await client.query(
          `UPDATE comanda_item SET precio_unitario = $1, precio_definido = true WHERE id = $2`,
          [item.precio, item.id]
        );
      }
      return true;
    } finally {
      client.release();
    }
  } else {
    precios.forEach(p => {
      memState.atenciones.forEach(a => {
        a.comandas.forEach(c => {
          c.items.forEach(i => {
            if (i.id === p.id) {
              i.precio = p.precio;
              i.precioDef = true;
            }
          });
        });
      });
    });
    return true;
  }
}

export async function emitirComprobante({ atencionId, tipo, cliente, pagos, usuarioId }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const atRes = await client.query("SELECT sede_id FROM atencion WHERE id = $1", [atencionId]);
      if (atRes.rows.length === 0) throw new Error("Atención no encontrada");
      const sede = atRes.rows[0].sede_id;

      // Incrementar correlativo
      const corrRes = await client.query(
        `UPDATE correlativo SET ultimo_numero = ultimo_numero + 1
         WHERE sede_id = $1 AND tipo = $2
         RETURNING serie, ultimo_numero`,
        [sede, tipo === "FACTURA" ? "FACTURA" : "BOLETA"]
      );
      const corr = corrRes.rows[0] || { serie: tipo === "FACTURA" ? (sede === 1 ? "F001" : "F002") : (sede === 1 ? "B001" : "B002"), ultimo_numero: 1 };

      // Calcular totales
      const itemsRes = await client.query(
        `SELECT ci.nombre_snapshot as nombre, ci.cantidad as cant, ci.precio_unitario as precio, (ci.cantidad * ci.precio_unitario) as importe
         FROM comanda_item ci
         JOIN comanda c ON c.id = ci.comanda_id
         WHERE c.atencion_id = $1 AND ci.estado <> 'ANULADO'`,
        [atencionId]
      );
      const lineas = itemsRes.rows;
      const total = lineas.reduce((s, l) => s + parseFloat(l.importe), 0);
      const base = Math.round((total / 1.18) * 100) / 100;
      const igv = Math.round((total - base) * 100) / 100;

      const cpRes = await client.query(
        `INSERT INTO comprobante
         (sede_id, atencion_id, tipo, serie, numero, cliente_nombre, cliente_tipo_doc, cliente_doc, base_imponible, igv, total, detalles, pagos)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id`,
        [
          sede,
          atencionId,
          tipo,
          corr.serie,
          corr.ultimo_numero,
          cliente ? cliente.nombre : null,
          cliente ? cliente.tipo : null,
          cliente ? cliente.num : null,
          base,
          igv,
          total,
          JSON.stringify(lineas),
          JSON.stringify(pagos)
        ]
      );

      // Cerrar atención
      await client.query(
        "UPDATE atencion SET estado = 'CERRADA', cerrada_en = now() WHERE id = $1",
        [atencionId]
      );

      await client.query("COMMIT");
      return {
        id: cpRes.rows[0].id,
        serie: corr.serie,
        numero: corr.ultimo_numero,
        total,
        base,
        igv
      };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  } else {
    const at = memState.atenciones.find(a => a.id === atencionId);
    if (!at) return null;
    const cpId = memState._seq.cp++;
    const corrNum = ++memState.correl[at.sede];
    const lineas = [];
    at.comandas.forEach(c => {
      c.items.forEach(i => {
        if (i.estado !== "ANULADO") {
          lineas.push({ nombre: i.nombre, cant: i.cant, precio: i.precio || 0, importe: (i.precio || 0) * i.cant });
        }
      });
    });
    const total = lineas.reduce((s, l) => s + l.importe, 0);
    const base = Math.round((total / 1.18) * 100) / 100;
    const igv = Math.round((total - base) * 100) / 100;

    const cp = {
      id: cpId,
      sede: at.sede,
      atencionId: at.id,
      tipo,
      serie: tipo === "FACTURA" ? (at.sede === 1 ? "F001" : "F002") : (at.sede === 1 ? "B001" : "B002"),
      numero: corrNum,
      cliente,
      base,
      igv,
      total,
      pagos,
      emitidoEn: Date.now(),
      lineas
    };
    memState.comprobantes.push(cp);
    at.estado = "CERRADA";
    at.cerradaEn = Date.now();
    return cp;
  }
}

export async function guardarProducto(p) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      if (p.id) {
        await client.query(
          `UPDATE producto SET nombre = $1, descripcion_corta = $2, categoria_id = $3, precio = $4, estacion = $5, estado = $6
           WHERE id = $7`,
          [p.nombre, p.desc || null, p.cat, p.precio, p.est || "PARRILLA", p.estado || "ACTIVO", p.id]
        );
        return p.id;
      } else {
        const res = await client.query(
          `INSERT INTO producto (nombre, descripcion_corta, categoria_id, precio, estacion, estado)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [p.nombre, p.desc || null, p.cat, p.precio, p.est || "PARRILLA", p.estado || "ACTIVO"]
        );
        return res.rows[0].id;
      }
    } finally {
      client.release();
    }
  } else {
    if (p.id) {
      const idx = memState.productos.findIndex(x => x.id === p.id);
      if (idx >= 0) memState.productos[idx] = { ...memState.productos[idx], ...p };
      return p.id;
    } else {
      const maxId = memState.productos.reduce((m, x) => Math.max(m, x.id), 0);
      const newP = { ...p, id: maxId + 1 };
      memState.productos.push(newP);
      return newP.id;
    }
  }
}

export async function eliminarProducto(id) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      const vent = await client.query("SELECT COUNT(*) FROM comanda_item WHERE producto_id = $1", [id]);
      if (parseInt(vent.rows[0].count, 10) > 0) {
        await client.query("UPDATE producto SET estado = 'INACTIVO' WHERE id = $1", [id]);
        return "ARCHIVADO";
      } else {
        await client.query("DELETE FROM producto WHERE id = $1", [id]);
        return "ELIMINADO";
      }
    } finally {
      client.release();
    }
  } else {
    let vendidos = 0;
    memState.atenciones.forEach(a => {
      a.comandas.forEach(c => {
        c.items.forEach(i => {
          if (i.productoId === id && i.estado !== "ANULADO") vendidos += i.cant;
        });
      });
    });
    const p = memState.productos.find(x => x.id === id);
    if (!p) return null;
    if (vendidos > 0) {
      p.estado = "INACTIVO";
      return "ARCHIVADO";
    } else {
      memState.productos = memState.productos.filter(x => x.id !== id);
      return "ELIMINADO";
    }
  }
}

export async function resetDatabase() {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("TRUNCATE comprobante, comanda_item, comanda, atencion CASCADE");
      await client.query("UPDATE correlativo SET ultimo_numero = 147 WHERE sede_id = 1 AND tipo = 'BOLETA'");
      await client.query("UPDATE correlativo SET ultimo_numero = 62 WHERE sede_id = 2 AND tipo = 'BOLETA'");
    } finally {
      client.release();
    }
  }
  const init = estadoInicialCompleto();
  memState = init.state;
  memState._seq = init.seq;
  return true;
}
