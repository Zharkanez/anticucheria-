import pg from "pg";
import { esProduccion } from "./seguridad.mjs";
import { migrarSeguridad, migrarV4 } from "./migraciones.mjs";
import { sedeSql, usuarioSql, ipSql, nombreActual, contexto, fechaLima } from "./contexto.mjs";
import { listarSedes, olvidarSedes, sedesMemIniciales, codigoPedidoMem } from "./operacion.mjs";
import { generarHistorial, escribirHistorialPg } from "./historial.mjs";

/* Las pruebas automáticas usan los datos fijos de demostración; el resto, el historial generado. */
const conHistorial = () => !process.env.NODE_TEST_CONTEXT && process.env.SEMBRAR_HISTORIAL !== "0";
import { autenticar, neutralizarClavesDemo, necesitaConfiguracion, prepararTokenSetup } from "./cuentas.mjs";

const { Pool } = pg;

// Configurar parser para que los enteros y numéricos de PostgreSQL se conviertan a Number en JS
pg.types.setTypeParser(20, val => (val === null ? null : parseInt(val, 10)));
pg.types.setTypeParser(23, val => (val === null ? null : parseInt(val, 10)));
pg.types.setTypeParser(1700, val => (val === null ? null : parseFloat(val)));

export let pool = null;
export let isPostgres = false;

// Estado en memoria dinámico (fallback si PostgreSQL no está conectado)
export let memState = null;

const HASHES = {
  admin: "$argon2id$v=19$m=19456,t=2,p=1$iUveYfTkPf1RK9DUKGOw3g$pjQTfNMg7BBGBqB2ot7dsMwYt4PufuHHm+7QXL8RnV0",
  mozo1: "$argon2id$v=19$m=19456,t=2,p=1$WmRPz7uM/Wb30CTKvW/eCQ$hH/T4JKZfpyoltuIFahITe4N8RTvEiYBUh+VZ4BL268",
  mozo2: "$argon2id$v=19$m=19456,t=2,p=1$n+ZznxiATc2fc5HByxs7AQ$IfX6urNhi2mJHoozDrNGxI3yclnyI5qpNXdShBlyVEQ",
  cocina1: "$argon2id$v=19$m=19456,t=2,p=1$wuk3IyEapI5cEK4GPR78ig$UPKKmGow9z3o37dLRtc5ZC8CDQess82Z1t0P3kLr9GI",
  mozo3: "$argon2id$v=19$m=19456,t=2,p=1$ktzael+el1cTlfCR4J/WIg$kjDjxLv+dVVkrl1BTU88cTCu1zpTzc9biKYuvLRwoxg",
  cocina2: "$argon2id$v=19$m=19456,t=2,p=1$KILiF3szTc5xyjjjpbRe0g$I9i5uMNcku0YqJYw6X8aIBgQoSK4yWVbmLXNogsaf7o",
  cecis: "$argon2id$v=19$m=19456,t=2,p=1$Ss6Lj/SU8NzHdpcsGEyn/A$vJahE4NexybvbHMrDX2y7iU67SeUv6Z4jSuKWOPNABI",
  caja: "$argon2id$v=19$m=19456,t=2,p=1$Z4mPi7hfSuvWiF3jZT4amg$p3aP298qgYXfMwVtGGdSFkPfkAQsLfV98CFvyaKK3Lo",
  super: "$argon2id$v=19$m=19456,t=2,p=1$7Qv6lYAXV9wOp6JsU+ZKug$KJRkzId9IHWwF+SjNXUDs7ZEVyO+4xYEu7IVKvd3SP0",
  admin2: "$argon2id$v=19$m=19456,t=2,p=1$qWjIAfUQWJLR/2PA3MoX2Q$TTnyrNM77Ibr3rA2TUtVsT2c/FdyUKMIxaXbem+Apiw"
};

/* Usuarios de demostración (clave = usuario). No se crean en producción. */

export const USUARIOS_BASE = [
  { id: 1, user: "admin",  nombre: "Cecilia", rol: "ADMIN",  sede: 1, multi: false, clave: HASHES.admin },
  { id: 2, user: "cecis",  nombre: "Cecilia", rol: "ADMIN",  sede: 1, multi: false, clave: HASHES.cecis },
  { id: 3, user: "mozo1",  nombre: "Carlos",  rol: "MOZO",   sede: 1, multi: false, clave: HASHES.mozo1 },
  { id: 4, user: "mozo2",  nombre: "Ana",     rol: "MOZO",   sede: 1, multi: false, clave: HASHES.mozo2 },
  { id: 5, user: "cocina1",nombre: "Parrilla",rol: "COCINA", sede: 1, multi: false, clave: HASHES.cocina1 },
  { id: 6, user: "caja",   nombre: "Caja",    rol: "ADMIN",  sede: 1, multi: false, clave: HASHES.caja },
  { id: 7, user: "mozo3",  nombre: "Luis",    rol: "MOZO",   sede: 2, multi: false, clave: HASHES.mozo3 },
  { id: 8, user: "cocina2",nombre: "Parrilla",rol: "COCINA", sede: 2, multi: false, clave: HASHES.cocina2 },
  { id: 9, user: "super",  nombre: "José",    rol: "SUPERADMIN", sede: 1, multi: true, clave: HASHES.super },
  { id: 10, user: "admin2", nombre: "Rosa",   rol: "ADMIN",  sede: 2, multi: false, clave: HASHES.admin2 }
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

/* Insumos del almacén (control de cambios CC-006, segunda versión). El stock es por sede. */
export const UNIDADES_INSUMO = ["kg", "g", "L", "unid"];
export const INSUMOS_BASE = [
  { id: 1,  nombre: "Corazón de res",   unidad: "kg",   minimo: 3,   stock: { 1: 12, 2: 8 } },
  { id: 2,  nombre: "Pancita",          unidad: "kg",   minimo: 2,   stock: { 1: 6,  2: 4 } },
  { id: 3,  nombre: "Choncholí",        unidad: "kg",   minimo: 2,   stock: { 1: 5,  2: 3 } },
  { id: 4,  nombre: "Criadilla",        unidad: "kg",   minimo: 1.5, stock: { 1: 4,  2: 3 } },
  { id: 5,  nombre: "Mollejitas",       unidad: "kg",   minimo: 1.5, stock: { 1: 4,  2: 3 } },
  { id: 6,  nombre: "Rachi",            unidad: "kg",   minimo: 2,   stock: { 1: 5,  2: 4 } },
  { id: 7,  nombre: "Pechuga de pollo", unidad: "unid", minimo: 4,   stock: { 1: 10, 2: 8 } },
  { id: 8,  nombre: "Chuleta de cerdo", unidad: "unid", minimo: 4,   stock: { 1: 10, 2: 8 } },
  { id: 9,  nombre: "Hígado de res",    unidad: "kg",   minimo: 1,   stock: { 1: 3,  2: 2 } },
  { id: 10, nombre: "Papa amarilla",    unidad: "kg",   minimo: 5,   stock: { 1: 20, 2: 15 } },
  { id: 11, nombre: "Choclo",           unidad: "unid", minimo: 6,   stock: { 1: 25, 2: 18 } },
  { id: 12, nombre: "Gaseosa personal", unidad: "unid", minimo: 12,  stock: { 1: 48, 2: 36 } },
  { id: 13, nombre: "Cerveza 620 ml",   unidad: "unid", minimo: 12,  stock: { 1: 48, 2: 36 } },
  { id: 14, nombre: "Chicha morada",    unidad: "L",    minimo: 3,   stock: { 1: 10, 2: 8 } }
];
/* Receta de cada plato: [insumo, cantidad por unidad vendida] */
export const RECETAS_BASE = {
  1: [[1, 0.2], [10, 0.15]],  2: [[2, 0.2], [10, 0.15]],  3: [[3, 0.2], [10, 0.15]],
  4: [[4, 0.2], [10, 0.15]],  5: [[5, 0.2], [10, 0.15]],  6: [[6, 0.2], [10, 0.15]],
  7: [[7, 1], [10, 0.15]],    8: [[8, 1], [10, 0.15]],    9: [[9, 0.2], [10, 0.15]],
  10: [[2, 0.08], [3, 0.08], [4, 0.08], [1, 0.1], [10, 0.15]],
  11: [[6, 0.08], [2, 0.08], [3, 0.08], [4, 0.08], [1, 0.1], [10, 0.15]],
  12: [[2, 0.25], [3, 0.25], [4, 0.25], [1, 0.4], [10, 0.6]],
  13: [[2, 0.3], [3, 0.3], [4, 0.3], [1, 0.6], [10, 0.8]],
  14: [[12, 1]], 15: [[14, 1]], 16: [[13, 1]], 17: [[11, 1]], 18: [[10, 0.25]]
};
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const r3 = (n) => Math.round(Number(n) * 1000) / 1000;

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
    usuarios: USUARIOS_BASE.map(u => ({
      id: u.id,
      sede: u.sede,
      rol: u.rol,
      nombre: u.nombre,
      nombres: u.nombre,
      apellidos: "Cecis",
      user: u.user,
      activo: true,
      multi: !!u.multi,
      clave: u.clave
    })),
    sedes: sedesMemIniciales(),
    correlPedido: {},
    atenciones: [],
    comprobantes: [],
    jornada: {
      1: { id: 1, abierta: true, inicial: 200, desde: t - 150 * 60000 },
      2: { id: 2, abierta: true, inicial: 150, desde: t - 150 * 60000 }
    },
    cierres: [],
    insumos: INSUMOS_BASE.map(i => ({ id: i.id, nombre: i.nombre, unidad: i.unidad, minimo: i.minimo, stock: { ...i.stock } })),
    recetas: Object.fromEntries(Object.entries(RECETAS_BASE).map(([pid, ls]) => [pid, ls.map(([insumoId, cantidad]) => ({ insumoId, cantidad }))])),
    movInsumos: [],
    correl: { 1: 147, 2: 62 },
    notificaciones: [],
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

  const seq = { at: seqAt, it: seqIt, cp: seqCp, jor: 3, ins: INSUMOS_BASE.length + 1, mov: 1 };
  if (conHistorial()) historialEnMemoria(state, seq);
  else for (const a of state.atenciones) a.codigo = `${a.sede === 1 ? "SP" : "FE"}-${fechaLima(a.abiertaEn).slice(2).replace(/-/g, "")}-${String(a.id).padStart(4, "0")}`;
  return { state, seq };
}

function personalPorSede(usuarios) {
  const r = {};
  for (const u of usuarios.filter(x => x.activo !== false)) {
    const s = (r[u.sede] = r[u.sede] || { mozos: [], admin: null });
    if (u.rol === "MOZO") s.mozos.push({ id: u.id, nombre: u.nombre || u.nombres });
    if (u.rol === "ADMIN" && !s.admin) s.admin = { id: u.id, nombre: u.nombre || u.nombres };
  }
  return r;
}

/** Reemplaza los pedidos de demostración por semanas de operación con la jornada de hoy en curso. */
function historialEnMemoria(state, seq) {
  const h = generarHistorial({
    sedes: state.sedes, mesas: state.mesas, productos: state.productos, personal: personalPorSede(state.usuarios),
  });
  const minObj = Object.fromEntries(state.productos.map(p => [p.id, p.min || 15]));
  state.atenciones = h.atenciones.map(a => {
    a.id = seq.at++;
    for (const c of a.comandas) for (const i of c.items) {
      i.id = seq.it++;
      i.minObj = i.productoId ? minObj[i.productoId] : 15;
      for (const k of ["iniciadoEn", "listoEn", "entregadoEn", "anuladoEn"]) if (i[k] === undefined) i[k] = null;
    }
    const { mozoNombre, ...resto } = a;
    return resto;
  });
  state.comprobantes = h.comprobantes.map(c => {
    const { atencion, cajero, ...resto } = c;
    return { ...resto, id: seq.cp++, atencionId: atencion.id };
  });
  state.cierres = h.cierres.map((c, i) => ({ id: i + 1, ...c })).reverse();
  seq.jor = h.cierres.length + 10;
  for (const [sede, j] of Object.entries(h.jornadasHoy)) {
    state.jornada[sede] = { id: seq.jor++, abierta: true, inicial: j.inicial, desde: j.desde };
  }
  state.correl = { ...h.correl };
  state.correlFactura = { ...h.correlFactura };
  state.correlPedido = { ...h.correlPedido };
  const aud = [];
  for (const c of h.cierres) {
    aud.push({ sede: c.sede, usuario: c.cerradoPor, accion: "Caja abierta", detalle: `Monto inicial S/ ${c.inicial.toFixed(2)}`, cuando: c.desde });
    aud.push({ sede: c.sede, usuario: c.cerradoPor, accion: "Caja cerrada", detalle: `Contado S/ ${c.contado.toFixed(2)} · esperado S/ ${c.esperado.toFixed(2)} · diferencia S/ ${c.diferencia.toFixed(2)}`, cuando: c.hasta });
  }
  for (const [sede, j] of Object.entries(h.jornadasHoy)) aud.push({ sede: Number(sede), usuario: j.abiertaPor, accion: "Caja abierta", detalle: `Monto inicial S/ ${j.inicial.toFixed(2)}`, cuando: j.desde });
  for (const a of h.atenciones) for (const c of a.comandas) for (const i of c.items) {
    if (i.estado === "ANULADO") aud.push({ sede: a.sede, usuario: a.mozoNombre, accion: "Pedido cancelado", detalle: `${a.codigo} · ${i.cant}× ${i.nombre} · ${i.motivo}`, cuando: i.anuladoEn });
  }
  aud.sort((x, y) => x.cuando - y.cuando);
  state.auditoria = aud.map((a, i) => ({ id: i + 1, categoria: "OPERACION", ...a }));
}

/** En PostgreSQL: solo en una base sin ventas, fuera de producción o con SEMBRAR_HISTORIAL=1. */
async function sembrarHistorialPg(client) {
  if (esProduccion ? process.env.SEMBRAR_HISTORIAL !== "1" : !conHistorial()) return;
  const ventas = await client.query("SELECT (SELECT count(*) FROM comprobante) + (SELECT count(*) FROM atencion WHERE estado = 'CERRADA') AS n");
  if (Number(ventas.rows[0].n) > 0) return;
  const sedes = (await client.query(`SELECT s.id, s.codigo, (SELECT serie FROM correlativo c WHERE c.sede_id = s.id AND c.tipo = 'BOLETA' LIMIT 1) AS serie FROM sede s WHERE s.activa`))
    .rows.map(x => ({ id: Number(x.id), codigo: x.codigo, serie: x.serie || "B001" }));
  const mesas = (await client.query("SELECT id, sede_id AS sede, numero AS num FROM mesa WHERE activa")).rows.map(m => ({ id: Number(m.id), sede: Number(m.sede), num: Number(m.num) }));
  const productos = (await client.query("SELECT id, nombre, precio, estacion AS est FROM producto WHERE estado <> 'INACTIVO' AND precio IS NOT NULL")).rows
    .map(p => ({ id: Number(p.id), nombre: p.nombre, precio: Number(p.precio), est: p.est }));
  const usuarios = (await client.query("SELECT u.id, u.sede_id AS sede, u.nombres AS nombre, u.activo, r.codigo AS rol FROM usuario u JOIN rol r ON r.id = u.rol_id ORDER BY u.id")).rows
    .map(u => ({ id: Number(u.id), sede: Number(u.sede), nombre: u.nombre, activo: u.activo, rol: u.rol }));
  const h = generarHistorial({ sedes, mesas, productos, personal: personalPorSede(usuarios) });
  await client.query("BEGIN");
  try {
    const r = await escribirHistorialPg(client, h);
    await client.query("COMMIT");
    console.log(`✓ [PostgreSQL] Historial cargado: ${r.atenciones} pedidos, ${r.comprobantes} comprobantes, ${r.cierres} cierres de caja.`);
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("No se pudo cargar el historial:", e.message);
  }
}

/** Convierte una fila de auditoria de PostgreSQL al formato que usa la aplicación. */
export function filaAuditoria(a) {
  return { id: Number(a.id), sede: a.sede_id ? Number(a.sede_id) : null, usuario: a.usuario,
    usuarioId: a.usuario_id === null || a.usuario_id === undefined ? null : Number(a.usuario_id),
    accion: a.accion, detalle: a.detalle, categoria: a.categoria || "OPERACION", ip: a.ip || null, cuando: Number(a.cuando) };
}

/** Id de quien cobra: el de la sesión manda sobre lo que diga el cuerpo de la petición. */
function usuarioEmisor(usuarioId) {
  const ctx = contexto();
  const id = ctx.usuarioId ? Number(ctx.usuarioId) : Number(usuarioId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** En modo local, cada evento de auditoría toma la sede y el usuario de la petición en curso. */
function prepararMem() {
  const lista = memState.auditoria;
  const pushOriginal = Array.prototype.push;
  Object.defineProperty(lista, "push", {
    value(...entradas) {
      const ctx = contexto();
      for (const e of entradas) {
        if (e.sede === undefined) e.sede = ctx.sede ? Number(ctx.sede) : null;
        if (e.usuarioId === undefined) e.usuarioId = ctx.usuarioId || null;
        if (e.categoria === undefined) e.categoria = "OPERACION";
        if (e.ip === undefined) e.ip = ctx.ip || null;
        if (ctx.nombre && (e.usuario === "Caja" || e.usuario === "Administrador")) e.usuario = ctx.nombre;
      }
      return pushOriginal.apply(this, entradas);
    },
    writable: true, configurable: true,
  });
}

// Inicialización de la Base de Datos
export async function initDb() {
  const dbUrl = process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING;
  if (!dbUrl && !process.env.PGHOST) {
    if (esProduccion) {
      throw new Error("NODE_ENV=production exige DATABASE_URL. El servidor no arranca sin base de datos.");
    }
    console.log("ℹ [PostgreSQL] No se detectó DATABASE_URL. Iniciando en modo local reactivo.");
    const init = estadoInicialCompleto();
    memState = init.state;
    memState._seq = init.seq;
    prepararMem();
    isPostgres = false;
    await despuesDeArrancar();
    return false;
  }

  try {
    const isCloud = dbUrl && (dbUrl.includes("railway.app") || dbUrl.includes("rlwy.net") || dbUrl.includes("render.com") || dbUrl.includes("neon.tech") || dbUrl.includes("supabase.co") || dbUrl.includes("sslmode=require"));
    // TLS: con DB_SSL_CA se valida el certificado del servidor
    let ssl = false;
    if (process.env.DB_SSL_CA) ssl = { ca: process.env.DB_SSL_CA.replace(/\\n/g, "\n"), rejectUnauthorized: true };
    else if (isCloud) ssl = { rejectUnauthorized: false };
    pool = new Pool({ connectionString: dbUrl, ssl, max: 10, idleTimeoutMillis: 30000, statement_timeout: 15000 });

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

      ALTER TABLE comanda ADD COLUMN IF NOT EXISTS envio_id TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_comanda_envio ON comanda (envio_id) WHERE envio_id IS NOT NULL;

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

      CREATE TABLE IF NOT EXISTS notificacion (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        sede_id BIGINT REFERENCES sede(id),
        tipo TEXT NOT NULL,
        atencion_id BIGINT REFERENCES atencion(id) ON DELETE CASCADE,
        item_ids JSONB NOT NULL DEFAULT '[]',
        detalle TEXT NOT NULL DEFAULT '',
        motivo TEXT,
        solicitado_por TEXT,
        estado TEXT NOT NULL DEFAULT 'PENDIENTE',
        resuelto_por TEXT,
        resuelta_en TIMESTAMPTZ,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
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
        { id: 4, codigo: "COCINA", nombre: "Cocina / Parrillero" },
        { id: 5, codigo: "SUPERADMIN", nombre: "Superadministrador" }
      ]) {
        await client.query("INSERT INTO rol (id, codigo, nombre) VALUES ($1, $2, $3)", [r.id, r.codigo, r.nombre]);
      }
      if (!esProduccion) {
        const ROL = { ADMIN: 1, CAJA: 2, MOZO: 3, COCINA: 4, SUPERADMIN: 5 };
        for (const u of USUARIOS_BASE) {
          await client.query(
            "INSERT INTO usuario (id, sede_id, rol_id, nombres, apellidos, username, password_hash) VALUES ($1, $2, $3, $4, $5, $6, $7)",
            [u.id, u.sede, ROL[u.rol], u.nombre, "Cecis", u.user, u.clave]
          );
        }
      } else {
        console.log("🔐 [PostgreSQL] Producción: no se crean usuarios de demostración.");
      }
      for (const m of generarMesas()) {
        await client.query("INSERT INTO mesa (id, sede_id, numero, capacidad, zona) VALUES ($1, $2, $3, $4, $5)", [m.id, m.sede, m.num, m.cap, m.zona]);
      }
      for (const c of CATS_BASE) {
        await client.query("INSERT INTO categoria (id, nombre, orden) VALUES ($1, $2, $3)", [c.id, c.nombre, c.id]);
      }
      for (const p of PRODUCTOS_BASE) {
        await client.query(
          "INSERT INTO producto (id, categoria_id, nombre, descripcion_corta, precio, estacion, estado, imagen_url) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
          [p.id, p.cat, p.nombre, p.desc, p.precio, p.est, p.estado, p.img || null]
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

    // Bases creadas antes de guardar fotos: completar solo las que están vacías
    // (si alguien ya puso otra foto, se respeta).
    for (const p of PRODUCTOS_BASE) {
      if (!p.img) continue;
      await client.query(
        "UPDATE producto SET imagen_url = $1 WHERE id = $2 AND (imagen_url IS NULL OR imagen_url = '')",
        [p.img, p.id]
      );
    }

    // Las contraseñas solo se siembran cuando la base está vacía (arriba).
    // Nunca se sobrescriben al arrancar: así un cambio hecho desde Admin se respeta.

    // Segunda versión: arqueo ciego de caja (HU-09) e inventario de insumos (CC-006)
    await client.query(`
      ALTER TABLE jornada_caja ADD COLUMN IF NOT EXISTS cerrada_por TEXT;
      ALTER TABLE jornada_caja ADD COLUMN IF NOT EXISTS abierta_por_nombre TEXT;
      ALTER TABLE jornada_caja ADD COLUMN IF NOT EXISTS efectivo_esperado NUMERIC(10,2);
      ALTER TABLE jornada_caja ADD COLUMN IF NOT EXISTS efectivo_contado NUMERIC(10,2);
      ALTER TABLE jornada_caja ADD COLUMN IF NOT EXISTS diferencia NUMERIC(10,2);
      ALTER TABLE jornada_caja ADD COLUMN IF NOT EXISTS observacion TEXT;
      ALTER TABLE jornada_caja ADD COLUMN IF NOT EXISTS resumen JSONB;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_jornada_abierta ON jornada_caja (sede_id) WHERE cerrada_en IS NULL;
      ALTER TABLE comanda_item ADD COLUMN IF NOT EXISTS insumos_descontados BOOLEAN NOT NULL DEFAULT false;
      -- Quién cobró cada comprobante (antes el dato llegaba al servidor y se descartaba)
      ALTER TABLE comprobante ADD COLUMN IF NOT EXISTS emitido_por BIGINT REFERENCES usuario(id);

      CREATE TABLE IF NOT EXISTS insumo (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE,
        unidad TEXT NOT NULL,
        stock_minimo NUMERIC(10,3) NOT NULL DEFAULT 0,
        activo BOOLEAN NOT NULL DEFAULT true
      );
      CREATE TABLE IF NOT EXISTS stock_insumo (
        insumo_id BIGINT NOT NULL REFERENCES insumo(id) ON DELETE CASCADE,
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        cantidad NUMERIC(10,3) NOT NULL DEFAULT 0,
        PRIMARY KEY (insumo_id, sede_id)
      );
      CREATE TABLE IF NOT EXISTS receta (
        producto_id BIGINT NOT NULL REFERENCES producto(id) ON DELETE CASCADE,
        insumo_id BIGINT NOT NULL REFERENCES insumo(id) ON DELETE CASCADE,
        cantidad NUMERIC(10,3) NOT NULL CHECK (cantidad > 0),
        PRIMARY KEY (producto_id, insumo_id)
      );
      CREATE TABLE IF NOT EXISTS movimiento_insumo (
        id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        insumo_id BIGINT NOT NULL REFERENCES insumo(id) ON DELETE CASCADE,
        sede_id BIGINT NOT NULL REFERENCES sede(id),
        tipo TEXT NOT NULL,
        cantidad NUMERIC(10,3) NOT NULL,
        stock_resultante NUMERIC(10,3),
        detalle TEXT,
        usuario TEXT,
        cuando TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS ix_mov_insumo_cuando ON movimiento_insumo (cuando DESC);
    `);
    // Cada sede necesita una jornada para poder cobrar (bases anteriores podían no tenerla)
    await client.query(`
      INSERT INTO jornada_caja (sede_id, monto_inicial)
      SELECT s.id, 0 FROM sede s
      WHERE NOT EXISTS (SELECT 1 FROM jornada_caja j WHERE j.sede_id = s.id)
    `);
    const checkIns = await client.query("SELECT COUNT(*) FROM insumo");
    if (parseInt(checkIns.rows[0].count, 10) === 0) {
      for (const i of INSUMOS_BASE) {
        await client.query("INSERT INTO insumo (id, nombre, unidad, stock_minimo) VALUES ($1, $2, $3, $4)", [i.id, i.nombre, i.unidad, i.minimo]);
        for (const [sedeId, cant] of Object.entries(i.stock)) {
          await client.query("INSERT INTO stock_insumo (insumo_id, sede_id, cantidad) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [i.id, Number(sedeId), cant]);
        }
      }
      for (const [pid, lineas] of Object.entries(RECETAS_BASE)) {
        for (const [insumoId, cantidad] of lineas) {
          await client.query(
            "INSERT INTO receta (producto_id, insumo_id, cantidad) SELECT $1, $2, $3 WHERE EXISTS (SELECT 1 FROM producto WHERE id = $1) ON CONFLICT DO NOTHING",
            [Number(pid), insumoId, cantidad]
          );
        }
      }
      console.log("✓ [PostgreSQL] Insumos y recetas sembrados.");
    }

    await migrarSeguridad(client);
    await migrarV4(client);
    await sembrarHistorialPg(client);

    // Asegurar que exista al menos un evento en la tabla de auditoría
    const checkAud = await client.query("SELECT COUNT(*) FROM auditoria");
    if (parseInt(checkAud.rows[0].count, 10) === 0) {
      await client.query(
        `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, $2, $3, now())`,
        ["Sistema", "Inicio de sistema", "Carga inicial de configuración y carta en PostgreSQL"]
      );
    }

    // Sincronizar secuencias de IDs de todas las tablas para evitar colisiones
    await client.query(`
      DO $$
      DECLARE
        t text;
        seq text;
      BEGIN
        FOR t IN SELECT unnest(ARRAY['sede','rol','usuario','categoria','producto','mesa','atencion','comanda','comanda_item','comprobante','auditoria','notificacion','jornada_caja','insumo','movimiento_insumo','sesion_usuario'])
        LOOP
          seq := pg_get_serial_sequence(t, 'id');
          IF seq IS NOT NULL THEN
            EXECUTE format('SELECT setval(%L, COALESCE((SELECT MAX(id) FROM %I), 1))', seq, t);
          END IF;
        END LOOP;
      END $$;
    `);

    client.release();
    isPostgres = true;
    olvidarSedes();
    await despuesDeArrancar();
    return true;
  } catch (err) {
    console.error("⚠ [PostgreSQL] Error al conectar con la base de datos:", err.message);
    if (esProduccion) throw err;
    console.log("ℹ Activando motor de respaldo en memoria para garantizar disponibilidad continua.");
    const init = estadoInicialCompleto();
    memState = init.state;
    memState._seq = init.seq;
    prepararMem();
    isPostgres = false;
    return false;
  }
}

// Obtener estado completo
// Única regla de tiempo de las mesas: una mesa ocupada SIN pedidos se libera a los 20 minutos.
// (Una mesa con pedidos no se libera sola: se libera al cobrar.)
export const MESA_SIN_PEDIDO_MS = 20 * 60 * 1000; // 20 minutos

/** Último movimiento de una atención: apertura, último pedido o última anulación. */
function ultimaActividadMem(a) {
  let t = a.abiertaEn || 0;
  for (const c of a.comandas || []) {
    t = Math.max(t, c.creadaEn || 0);
    for (const i of c.items || []) t = Math.max(t, i.anuladoEn || 0);
  }
  return t;
}
function tienePedidosVivosMem(a) {
  return (a.comandas || []).some(c => (c.items || []).some(i => i.estado !== "ANULADO"));
}

/**
 * Libera las mesas que se ocuparon (por ejemplo, por error) y no tienen ningún pedido
 * vigente después de 20 minutos: la atención pasa a ANULADA y la mesa queda libre.
 * Los pedidos para llevar no se tocan. Devuelve las atenciones liberadas.
 */
export async function liberarMesasVencidas(ahora = Date.now()) {
  const limite = ahora - MESA_SIN_PEDIDO_MS;
  let liberadas = [];

  if (isPostgres) {
    const res = await pool.query(
      `UPDATE atencion a SET estado = 'ANULADA', cerrada_en = now()
       WHERE a.mesa_id IS NOT NULL
         AND a.estado = 'ABIERTA'
         AND NOT EXISTS (
           SELECT 1 FROM comanda c JOIN comanda_item i ON i.comanda_id = c.id
           WHERE c.atencion_id = a.id AND i.estado <> 'ANULADO')
         AND GREATEST(
           a.abierta_en,
           (SELECT MAX(c.creado_en) FROM comanda c WHERE c.atencion_id = a.id),
           (SELECT MAX(i.anulado_en) FROM comanda c JOIN comanda_item i ON i.comanda_id = c.id WHERE c.atencion_id = a.id)
         ) < to_timestamp($1 / 1000.0)
       RETURNING id, mesa_id, sede_id, codigo`,
      [limite]
    );
    liberadas = res.rows.map(r => ({ id: Number(r.id), mesaId: Number(r.mesa_id), sede: Number(r.sede_id), codigo: r.codigo }));
  } else if (memState) {
    for (const a of memState.atenciones) {
      if (a.mesaId && a.estado === "ABIERTA" && !tienePedidosVivosMem(a) && ultimaActividadMem(a) < limite) {
        a.estado = "ANULADA";
        a.cerradaEn = ahora;
        liberadas.push({ id: a.id, mesaId: a.mesaId, sede: a.sede, codigo: a.codigo });
      }
    }
  }

  for (const l of liberadas) {
    try {
      await registrarAuditoria({
        usuario: "Sistema",
        sede: l.sede,
        accion: "Mesa liberada automáticamente",
        detalle: `Pedido ${l.codigo || "#" + l.id} estuvo 20 minutos sin pedidos`
      });
    } catch (e) { /* la auditoría no debe impedir liberar la mesa */ }
  }
  return liberadas;
}

/* ══════════ CANCELACIÓN DE PEDIDOS Y NOTIFICACIONES A ADMINISTRACIÓN ══════════ */

const LIMITE_NOTIF = 100;

function mapNotif(n) {
  return {
    id: Number(n.id),
    sede: Number(n.sede),
    tipo: n.tipo,
    atencionId: n.atencionId ? Number(n.atencionId) : null,
    itemIds: (n.itemIds || []).map(Number),
    detalle: n.detalle || "",
    motivo: n.motivo || "",
    solicitadoPor: n.solicitadoPor || "",
    estado: n.estado,
    resueltoPor: n.resueltoPor || null,
    creadaEn: Number(n.creadaEn),
    resueltaEn: n.resueltaEn ? Number(n.resueltaEn) : null
  };
}

export async function listarNotificaciones() {
  if (isPostgres) {
    const res = await pool.query(
      `SELECT id, sede_id as sede, tipo, atencion_id as "atencionId", item_ids as "itemIds", detalle, motivo,
              solicitado_por as "solicitadoPor", estado, resuelto_por as "resueltoPor",
              EXTRACT(EPOCH FROM creado_en)*1000 as "creadaEn", EXTRACT(EPOCH FROM resuelta_en)*1000 as "resueltaEn"
       FROM notificacion
       WHERE estado = 'PENDIENTE' OR creado_en > now() - interval '2 days'
       ORDER BY id DESC LIMIT ${LIMITE_NOTIF}`
    );
    return res.rows.map(mapNotif);
  }
  return (memState.notificaciones || []).slice(-LIMITE_NOTIF).reverse().map(mapNotif);
}

/** Datos de los ítems (estado, nombre, atención, sede, destino) para decidir qué hacer con ellos. */
async function datosItems(ids) {
  if (!ids.length) return [];
  if (isPostgres) {
    const res = await pool.query(
      `SELECT i.id, i.estado, i.nombre_snapshot as nombre, i.cantidad as cant, a.id as "atencionId", a.sede_id as sede,
              m.numero as "mesaNum", a.nombre_referencia as "nombreRef"
       FROM comanda_item i JOIN comanda c ON c.id = i.comanda_id JOIN atencion a ON a.id = c.atencion_id
       LEFT JOIN mesa m ON m.id = a.mesa_id
       WHERE i.id = ANY($1::bigint[])`,
      [ids]
    );
    return res.rows.map(r => ({ ...r, id: Number(r.id), atencionId: Number(r.atencionId), sede: Number(r.sede), cant: Number(r.cant) }));
  }
  const out = [];
  for (const a of memState.atenciones) {
    const mesa = a.mesaId ? memState.mesas.find(m => Number(m.id) === Number(a.mesaId)) : null;
    for (const c of a.comandas) for (const i of c.items) {
      if (ids.includes(Number(i.id))) {
        out.push({ id: Number(i.id), estado: i.estado, nombre: i.nombre, cant: i.cant, atencionId: a.id, sede: a.sede,
          mesaNum: mesa ? mesa.num : null, nombreRef: a.nombreRef });
      }
    }
  }
  return out;
}

function destinoTexto(d) {
  if (d.mesaNum) return "Mesa " + String(d.mesaNum).padStart(2, "0");
  return "Llevar · " + (d.nombreRef || "Sin nombre");
}

async function anularItemsDirecto(ids, motivo) {
  if (!ids.length) return;
  if (isPostgres) {
    await pool.query(
      `UPDATE comanda_item SET estado = 'ANULADO', motivo_anulacion = $1, anulado_en = now()
       WHERE id = ANY($2::bigint[]) AND estado NOT IN ('ANULADO', 'ENTREGADO')`,
      [motivo, ids]
    );
  } else {
    for (const a of memState.atenciones) for (const c of a.comandas) for (const i of c.items) {
      if (ids.includes(Number(i.id)) && i.estado !== "ANULADO" && i.estado !== "ENTREGADO") {
        i.estado = "ANULADO"; i.motivo = motivo; i.anuladoEn = Date.now();
      }
    }
  }
}

async function crearNotificacion({ sede, tipo, atencionId, itemIds, detalle, motivo, solicitadoPor, estado }) {
  if (isPostgres) {
    const res = await pool.query(
      `INSERT INTO notificacion (sede_id, tipo, atencion_id, item_ids, detalle, motivo, solicitado_por, estado)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [sede, tipo, atencionId, JSON.stringify(itemIds), detalle, motivo, solicitadoPor, estado]
    );
    return Number(res.rows[0].id);
  }
  if (!memState.notificaciones) memState.notificaciones = [];
  const id = (memState._seq.nt = (memState._seq.nt || 0) + 1);
  memState.notificaciones.push({ id, sede, tipo, atencionId, itemIds, detalle, motivo, solicitadoPor, estado,
    resueltoPor: null, creadaEn: Date.now(), resueltaEn: null });
  return id;
}

/**
 * El mozo cancela un pedido ya tomado (porque no hay, porque el cliente lo cambió, etc.).
 *  - Lo que la cocina aún no empezó (PENDIENTE) se anula al momento y administración recibe un aviso.
 *  - Lo que ya está en preparación o listo queda como SOLICITUD: administración la aprueba o la rechaza.
 * Un administrador que cancela anula todo directamente.
 */
export async function cancelarItems({ ids, motivo, usuario, rol }) {
  const lista = (ids || []).map(Number).filter(Boolean);
  const mot = String(motivo || "").trim() || "Sin motivo";
  const items = (await datosItems(lista)).filter(i => i.estado !== "ANULADO" && i.estado !== "ENTREGADO");
  const directos = rol === "ADMIN" ? items : items.filter(i => i.estado === "PENDIENTE");
  const aSolicitar = items.filter(i => !directos.includes(i));

  await anularItemsDirecto(directos.map(i => i.id), mot);

  // Se agrupa por atención para que administración vea una notificación por mesa
  const grupos = (arr) => {
    const g = new Map();
    for (const i of arr) { if (!g.has(i.atencionId)) g.set(i.atencionId, []); g.get(i.atencionId).push(i); }
    return [...g.values()];
  };
  const texto = (arr) => destinoTexto(arr[0]) + " · " + arr.map(i => `${i.cant}× ${i.nombre}`).join(", ");

  const notifs = [];
  for (const g of grupos(directos)) {
    notifs.push(await crearNotificacion({
      sede: g[0].sede, tipo: "AVISO", atencionId: g[0].atencionId, itemIds: g.map(i => i.id),
      detalle: "Pedido cancelado: " + texto(g), motivo: mot, solicitadoPor: usuario, estado: "PENDIENTE"
    }));
  }
  for (const g of grupos(aSolicitar)) {
    notifs.push(await crearNotificacion({
      sede: g[0].sede, tipo: "CANCELACION", atencionId: g[0].atencionId, itemIds: g.map(i => i.id),
      detalle: "Solicita cancelar (ya en cocina): " + texto(g), motivo: mot, solicitadoPor: usuario, estado: "PENDIENTE"
    }));
  }
  if (directos.length) {
    await registrarAuditoria({ usuario, accion: "Pedido cancelado", detalle: texto(directos) + " · " + mot });
  }
  if (aSolicitar.length) {
    await registrarAuditoria({ usuario, accion: "Cancelación solicitada", detalle: texto(aSolicitar) + " · " + mot });
  }
  return { anulados: directos.map(i => i.id), solicitados: aSolicitar.map(i => i.id), notificaciones: notifs };
}

async function leerNotificacion(id) {
  if (isPostgres) {
    const r = await pool.query(`SELECT id, tipo, estado, item_ids as "itemIds", motivo, detalle FROM notificacion WHERE id = $1`, [id]);
    return r.rows[0] || null;
  }
  return (memState.notificaciones || []).find(n => Number(n.id) === Number(id)) || null;
}

/**
 * Administración responde una notificación.
 * accion: "APROBAR" | "RECHAZAR" (solicitudes de cancelación) o "LEER" (avisos).
 */
export async function resolverNotificacion({ id, accion, usuario }) {
  const n = await leerNotificacion(id);
  if (!n) throw new Error("Notificación no encontrada");
  if (n.estado !== "PENDIENTE") return { ok: true, estado: n.estado };
  let estado;
  if (n.tipo === "CANCELACION") {
    if (accion !== "APROBAR" && accion !== "RECHAZAR") throw new Error("Acción no válida");
    estado = accion === "APROBAR" ? "APROBADA" : "RECHAZADA";
    if (estado === "APROBADA") await anularItemsDirecto((n.itemIds || []).map(Number), n.motivo || "Cancelación aprobada");
  } else {
    estado = "LEIDA";
  }
  if (isPostgres) {
    await pool.query(`UPDATE notificacion SET estado = $1, resuelto_por = $2, resuelta_en = now() WHERE id = $3`, [estado, usuario, id]);
  } else {
    n.estado = estado; n.resueltoPor = usuario; n.resueltaEn = Date.now();
  }
  if (n.tipo === "CANCELACION") {
    await registrarAuditoria({
      usuario,
      accion: estado === "APROBADA" ? "Cancelación aprobada" : "Cancelación rechazada",
      detalle: n.detalle + " · " + (n.motivo || "")
    });
  }
  return { ok: true, estado };
}

/**
 * Unidades vendidas de cada producto, contadas en la base de datos: todo lo pedido y no anulado,
 * incluidas las cuentas ya cobradas (antes solo se contaban las cuentas abiertas y al cobrar
 * el contador volvía a cero). No cuenta las mesas liberadas sin cobrar (atención ANULADA).
 */
export async function vendidosPorProducto() {
  const r = {};
  if (isPostgres) {
    const res = await pool.query(
      `SELECT ci.producto_id AS id, SUM(ci.cantidad)::int AS n
       FROM comanda_item ci
       JOIN comanda c ON c.id = ci.comanda_id
       JOIN atencion a ON a.id = c.atencion_id
       WHERE ci.producto_id IS NOT NULL AND ci.estado <> 'ANULADO' AND a.estado <> 'ANULADA'
       GROUP BY ci.producto_id`
    );
    for (const row of res.rows) r[Number(row.id)] = Number(row.n);
    return r;
  }
  for (const a of memState.atenciones) {
    if (a.estado === "ANULADA") continue;
    for (const c of a.comandas) for (const i of c.items) {
      if (i.productoId && i.estado !== "ANULADO") r[Number(i.productoId)] = (r[Number(i.productoId)] || 0) + Number(i.cant);
    }
  }
  return r;
}

export async function getEstado(sedeFiltro = null) {
  try {
    await liberarMesasVencidas();
  } catch (e) {
    console.error("No se pudieron liberar mesas vencidas:", e.message);
  }
  if (!isPostgres) {
    const atencionesActivas = memState.atenciones.filter(a => a.estado === "ABIERTA" || a.estado === "POR_COBRAR");
    const usuariosList = (memState.usuarios || USUARIOS_BASE).map(u => ({
      id: Number(u.id),
      sede: Number(u.sede),
      rol: u.rol,
      nombre: u.nombre || u.nombres,
      nombres: u.nombres || u.nombre,
      apellidos: u.apellidos || "",
      user: u.user,
      activo: u.activo !== false,
      multi: Boolean(u.multi)
    }));
    const notificaciones = await listarNotificaciones();
    const { _seq, ...publico } = memState;
    const vendidos = await vendidosPorProducto();
    const productos = memState.productos.map(p => ({ ...p, vendidos: vendidos[Number(p.id)] || 0 }));
    return { ...publico, productos, usuarios: usuariosList, atenciones: atencionesActivas, notificaciones, isPostgres: false };
  }

  try {
    const client = await pool.connect();

    const mesasRes = await client.query("SELECT id, sede_id as sede, numero as num, zona, capacidad as cap FROM mesa WHERE activa = true ORDER BY sede_id, numero");
    const porSedeRes = await client.query("SELECT producto_id, sede_id, estado FROM producto_sede");
    const catsRes = await client.query("SELECT id, nombre, orden FROM categoria WHERE activa = true ORDER BY orden");
    const prodsRes = await client.query("SELECT id, categoria_id as cat, nombre, descripcion_corta as desc, precio, estacion as est, estado, imagen_url as img FROM producto ORDER BY id");
    const atencionesRes = await client.query("SELECT id, codigo, sede_id as sede, mesa_id as \"mesaId\", nombre_referencia as \"nombreRef\", mozo_id as \"mozoId\", comensales, estado, EXTRACT(EPOCH FROM abierta_en)*1000 as \"abiertaEn\", EXTRACT(EPOCH FROM cerrada_en)*1000 as \"cerradaEn\" FROM atencion WHERE estado IN ('ABIERTA', 'POR_COBRAR') ORDER BY id");
    const vivas = atencionesRes.rows.map(a => Number(a.id));
    const comandasRes = await client.query("SELECT id, atencion_id as \"atencionId\", numero as n, usuario_id as \"usuarioId\", EXTRACT(EPOCH FROM creado_en)*1000 as \"creadaEn\" FROM comanda WHERE atencion_id = ANY($1::bigint[]) ORDER BY id", [vivas]);
    const idsComanda = comandasRes.rows.map(c => Number(c.id));
    const itemsRes = await client.query("SELECT id, comanda_id as \"comandaId\", producto_id as \"productoId\", descripcion_libre as libre, nombre_snapshot as nombre, precio_unitario as precio, precio_definido as \"precioDef\", cantidad as cant, observacion as obs, estacion as est, estado, EXTRACT(EPOCH FROM creado_en)*1000 as \"creadoEn\", EXTRACT(EPOCH FROM listo_en)*1000 as \"listoEn\", EXTRACT(EPOCH FROM iniciado_en)*1000 as \"iniciadoEn\", EXTRACT(EPOCH FROM entregado_en)*1000 as \"entregadoEn\", EXTRACT(EPOCH FROM anulado_en)*1000 as \"anuladoEn\", motivo_anulacion as motivo FROM comanda_item WHERE comanda_id = ANY($1::bigint[]) ORDER BY id", [idsComanda]);
    const compRes = await client.query("SELECT id, sede_id as sede, atencion_id as \"atencionId\", tipo, serie, numero, cliente_nombre as \"clienteNombre\", cliente_tipo_doc as \"clienteTipo\", cliente_doc as \"clienteNum\", base_imponible as base, igv, total, EXTRACT(EPOCH FROM emitido_en)*1000 as \"emitidoEn\", detalles, pagos, emitido_por as \"emitidoPor\" FROM comprobante ORDER BY id DESC LIMIT 200");
    const corrRes = await client.query("SELECT sede_id, ultimo_numero FROM correlativo WHERE tipo = 'BOLETA'");
    // Los 200 movimientos MÁS RECIENTES (antes se cargaban los 200 más antiguos y lo nuevo no aparecía)
    const audRes = await client.query("SELECT * FROM (SELECT id, sede_id, usuario, usuario_id, accion, detalle, categoria, ip, EXTRACT(EPOCH FROM cuando)*1000 as cuando FROM auditoria WHERE categoria = 'OPERACION' ORDER BY id DESC LIMIT 300) t ORDER BY id ASC");
    const usuariosRes = await client.query(`
      SELECT u.id, u.sede_id as sede, r.codigo as rol, u.nombres, u.apellidos, u.username as user, u.activo,
             (r.codigo = 'SUPERADMIN') as multi,
             EXTRACT(EPOCH FROM u.creado_en)*1000 as "creadoEn"
      FROM usuario u
      JOIN rol r ON r.id = u.rol_id
      ORDER BY u.id ASC
    `);

    client.release();
    const notificaciones = await listarNotificaciones();
    const vendidos = await vendidosPorProducto();
    const porSede = {};
    for (const f of porSedeRes.rows) (porSede[Number(f.producto_id)] = porSede[Number(f.producto_id)] || {})[Number(f.sede_id)] = f.estado;

    // Mapear comandas e items a atenciones
    const itemsPorComanda = {};
    for (const it of itemsRes.rows) {
      const cid = Number(it.comandaId);
      if (!itemsPorComanda[cid]) itemsPorComanda[cid] = [];
      itemsPorComanda[cid].push({
        id: Number(it.id),
        comandaId: cid,
        productoId: it.productoId ? Number(it.productoId) : null,
        libre: it.libre,
        nombre: it.nombre,
        precio: it.precio !== null ? Number(it.precio) : null,
        precioDef: Boolean(it.precioDef),
        cant: Number(it.cant),
        obs: it.obs,
        est: it.est,
        estado: it.estado,
        creadoEn: Number(it.creadoEn),
        listoEn: it.listoEn ? Number(it.listoEn) : null,
        iniciadoEn: it.iniciadoEn ? Number(it.iniciadoEn) : null,
        entregadoEn: it.entregadoEn ? Number(it.entregadoEn) : null,
        anuladoEn: it.anuladoEn ? Number(it.anuladoEn) : null,
        motivo: it.motivo || null,
        minObj: 15
      });
    }

    const comandasPorAtencion = {};
    for (const c of comandasRes.rows) {
      const aid = Number(c.atencionId);
      if (!comandasPorAtencion[aid]) comandasPorAtencion[aid] = [];
      const cid = Number(c.id);
      comandasPorAtencion[aid].push({
        id: cid,
        atencionId: aid,
        n: Number(c.n),
        usuarioId: Number(c.usuarioId),
        creadaEn: Number(c.creadaEn),
        items: itemsPorComanda[cid] || []
      });
    }

    const atenciones = atencionesRes.rows.map(a => {
      const aid = Number(a.id);
      return {
        id: aid,
        codigo: a.codigo,
        sede: Number(a.sede),
        mesaId: a.mesaId ? Number(a.mesaId) : null,
        nombreRef: a.nombreRef,
        mozoId: a.mozoId ? Number(a.mozoId) : null,
        comensales: a.comensales ? Number(a.comensales) : null,
        estado: a.estado,
        abiertaEn: Number(a.abiertaEn),
        cerradaEn: a.cerradaEn ? Number(a.cerradaEn) : null,
        comandas: comandasPorAtencion[aid] || []
      };
    });

    const correl = { 1: 147, 2: 62 };
    for (const row of corrRes.rows) {
      correl[Number(row.sede_id)] = Number(row.ultimo_numero);
    }

    const comprobantes = compRes.rows.map(cp => ({
      id: Number(cp.id),
      sede: Number(cp.sede),
      atencionId: cp.atencionId ? Number(cp.atencionId) : null,
      tipo: cp.tipo,
      serie: cp.serie,
      numero: Number(cp.numero),
      cliente: cp.clienteNombre ? { nombre: cp.clienteNombre, tipo: cp.clienteTipo, num: cp.clienteNum } : null,
      base: parseFloat(cp.base),
      igv: parseFloat(cp.igv),
      total: parseFloat(cp.total),
      emitidoEn: Number(cp.emitidoEn),
      lineas: cp.detalles || [],
      pagos: cp.pagos || [],
      emitidoPor: cp.emitidoPor ? Number(cp.emitidoPor) : null
    }));

    return {
      mesas: mesasRes.rows.map(m => ({
        id: Number(m.id),
        sede: Number(m.sede),
        num: Number(m.num),
        zona: m.zona,
        cap: Number(m.cap)
      })),
      cats: catsRes.rows.map(c => ({
        id: Number(c.id),
        nombre: c.nombre,
        orden: Number(c.orden)
      })),
      productos: prodsRes.rows.map(p => ({
        id: Number(p.id),
        cat: Number(p.cat),
        nombre: p.nombre,
        desc: p.desc,
        precio: p.precio !== null ? Number(p.precio) : null,
        est: p.est,
        estado: p.estado,
        img: p.img,
        min: p.min ? Number(p.min) : 15,
        porSede: porSede[Number(p.id)] || {},
        vendidos: vendidos[Number(p.id)] || 0
      })),
      atenciones,
      comprobantes,
      notificaciones,
      ...(await leerCajaEInsumos()),
      correl,
      auditoria: audRes.rows.map(filaAuditoria),
      usuarios: usuariosRes.rows.map(u => ({
        id: Number(u.id),
        sede: Number(u.sede),
        rol: u.rol,
        nombre: u.nombres + (u.apellidos && u.apellidos !== "Cecis" ? " " + u.apellidos : ""),
        nombres: u.nombres,
        apellidos: u.apellidos || "",
        user: u.user,
        activo: Boolean(u.activo),
        multi: Boolean(u.multi),
        creadoEn: u.creadoEn ? Number(u.creadoEn) : null
      })),
      isPostgres: true
    };
  } catch (err) {
    console.error("Error en getEstado de Postgres:", err.message);
    throw err;
  }
}

// Verificación de credenciales
export async function autenticarUsuario(username, password) {
  const r = await autenticar(username, password);
  return r.ok ? r.usuario : null;
}

/** Tareas de seguridad al arrancar: bloquear claves de demostración y preparar la configuración inicial. */
async function despuesDeArrancar() {
  if (esProduccion) {
    const bloqueadas = await neutralizarClavesDemo();
    if (bloqueadas.length) {
      console.warn(`🔐 Cuentas con clave de demostración bloqueadas: ${bloqueadas.join(", ")}. Restablece su acceso desde el panel.`);
    }
  }
  if (await necesitaConfiguracion()) {
    const { token, desdeEntorno } = prepararTokenSetup();
    console.log("\n  ┌─ CONFIGURACIÓN INICIAL ─────────────────────────────────────────");
    console.log("  │ No hay ningún superadministrador. Abre /sistema.html y créalo.");
    console.log(desdeEntorno
      ? "  │ Código de instalación: el valor de la variable SETUP_TOKEN."
      : `  │ Código de instalación (válido hasta el próximo reinicio): ${token}`);
    console.log("  └─────────────────────────────────────────────────────────────────\n");
  }
}

// Operaciones de negocio
export async function abrirAtencion({ mesaId, mozoId, comensales, nombreRef, sede }) {
  // Si la mesa quedó ocupada sin pedidos más de 20 minutos, se libera antes de abrir una nueva atención
  if (mesaId) {
    try { await liberarMesasVencidas(); } catch (e) { /* continuar */ }
    // Una mesa tiene una sola cuenta abierta: si ya la tiene (otro mozo, doble toque o reloj
    // de la tablet adelantado), se devuelve esa misma en lugar de abrir una segunda.
    if (isPostgres) {
      const ya = await pool.query(
        "SELECT id FROM atencion WHERE mesa_id = $1 AND estado IN ('ABIERTA','POR_COBRAR') ORDER BY id LIMIT 1",
        [mesaId]
      );
      if (ya.rows.length) return Number(ya.rows[0].id);
    } else {
      const ya = memState.atenciones.find(a => Number(a.mesaId) === Number(mesaId) && (a.estado === "ABIERTA" || a.estado === "POR_COBRAR"));
      if (ya) return ya.id;
    }
  }
  if (isPostgres) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `WITH c AS (
           INSERT INTO correlativo_pedido (sede_id, fecha, ultimo)
           VALUES ($1, (now() AT TIME ZONE 'America/Lima')::date, 1)
           ON CONFLICT (sede_id, fecha) DO UPDATE SET ultimo = correlativo_pedido.ultimo + 1
           RETURNING fecha, ultimo
         )
         INSERT INTO atencion (sede_id, mesa_id, nombre_referencia, mozo_id, comensales, estado, abierta_en, codigo)
         SELECT $1, $2, $3, $4, $5, 'ABIERTA', now(),
                (SELECT codigo FROM sede WHERE id = $1) || '-' || to_char(c.fecha, 'YYMMDD') || '-' || lpad(c.ultimo::text, 4, '0')
         FROM c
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
      codigo: codigoPedidoMem(sede || 1),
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

/**
 * envioId: identificador que genera la tablet para cada pedido. Si el mismo pedido llega dos
 * veces (se cortó el Wi-Fi antes de recibir la respuesta y la tablet lo reenvió), la segunda
 * vez se devuelve la comanda ya creada en lugar de duplicarla.
 */
export async function agregarComanda({ atencionId, lineas, usuarioId, envioId }) {
  const llave = envioId ? String(envioId).slice(0, 80) : null;
  if (isPostgres) {
    const client = await pool.connect();
    try {
      if (llave) {
        const ya = await client.query("SELECT id, numero FROM comanda WHERE envio_id = $1", [llave]);
        if (ya.rows.length) return { comandaId: ya.rows[0].id, ronda: ya.rows[0].numero, repetido: true };
      }
      await client.query("BEGIN");
      // Solo se agregan pedidos a una cuenta abierta (no a una ya cobrada o liberada)
      const est = await client.query("SELECT estado FROM atencion WHERE id = $1 FOR UPDATE", [atencionId]);
      if (!est.rows.length || !["ABIERTA", "POR_COBRAR"].includes(est.rows[0].estado)) throw new Error(CUENTA_CERRADA);
      const cRes = await client.query(
        `SELECT COALESCE(MAX(numero), 0) + 1 AS next_num FROM comanda WHERE atencion_id = $1`,
        [atencionId]
      );
      const nextNum = cRes.rows[0].next_num;
      const comRes = await client.query(
        `INSERT INTO comanda (atencion_id, numero, usuario_id, envio_id, creado_en)
         VALUES ($1, $2, $3, $4, now()) RETURNING id`,
        [atencionId, nextNum, usuarioId, llave]
      );
      const comandaId = comRes.rows[0].id;

      for (const l of lineas) {
        let precio = l.pid ? null : (l.precio ?? null);
        let precioDef = !l.pid && precio !== null;
        let nombre = l.nombre || l.libre;
        let est = l.est || "PARRILLA";

        if (l.pid) {
          const pRes = await client.query("SELECT nombre, precio, estacion FROM producto WHERE id = $1", [l.pid]);
          if (pRes.rows.length) {
            const p = pRes.rows[0];
            nombre = p.nombre;
            precio = p.precio;
            precioDef = true;
            est = p.estacion;
          }
        }
        // Las bebidas (BARRA) no pasan por cocina: quedan LISTAS para que el mozo las lleve
        const estadoInicial = est === "BARRA" ? "LISTO" : "PENDIENTE";
        const listoEn = est === "BARRA" ? new Date() : null;
        const entregadoEn = null;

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
      // Dos reenvíos simultáneos del mismo pedido: el segundo choca con la llave única
      if (llave && e.code === "23505") {
        const ya = await pool.query("SELECT id, numero FROM comanda WHERE envio_id = $1", [llave]);
        if (ya.rows.length) return { comandaId: ya.rows[0].id, ronda: ya.rows[0].numero, repetido: true };
      }
      throw e;
    } finally {
      client.release();
    }
  } else {
    const at = memState.atenciones.find(a => a.id === atencionId);
    if (!at) return null;
    if (llave) {
      for (const a of memState.atenciones) {
        const ya = a.comandas.find(c => c.envioId === llave);
        if (ya) return { ...ya, repetido: true };
      }
    }
    if (at.estado !== "ABIERTA" && at.estado !== "POR_COBRAR") throw new Error(CUENTA_CERRADA);
    const c = { n: at.comandas.length + 1, usuarioId, creadaEn: Date.now(), items: [], envioId: llave };
    lineas.forEach(l => {
      const p = l.pid ? memState.productos.find(x => x.id === l.pid) : null;
      const it = {
        id: memState._seq.it++,
        productoId: p ? p.id : null,
        libre: l.libre || null,
        nombre: p ? p.nombre : l.libre,
        precio: p ? p.precio : (l.precio ?? null),
        precioDef: p ? true : (l.precio !== undefined && l.precio !== null),
        cant: l.cant,
        obs: l.obs || null,
        est: p ? p.est : "PARRILLA",
        estado: (p && p.est === "BARRA") ? "LISTO" : "PENDIENTE",
        creadoEn: Date.now(),
        listoEn: (p && p.est === "BARRA") ? Date.now() : null,
        iniciadoEn: null,
        entregadoEn: null,
        minObj: p ? p.min : 15
      };
      c.items.push(it);
    });
    at.comandas.push(c);
    return c;
  }
}

// Cada estado solo se alcanza desde el anterior (igual que TRANSICIONES en public/js/dominio.js).
// Así un producto ya recogido (ENTREGADO) nunca vuelve a "Listo", ni uno anulado revive.
export const ESTADO_PREVIO = {
  EN_PREPARACION: ["PENDIENTE"],
  LISTO: ["EN_PREPARACION"],
  ENTREGADO: ["LISTO"]
};

/** Mueve los ítems al nuevo estado. Los que no están en el estado previo correcto se ignoran.
 *  Devuelve los ids que realmente cambiaron. */
export async function moverItems({ ids, nuevoEstado }) {
  const desde = ESTADO_PREVIO[nuevoEstado];
  const lista = (ids || []).map(Number).filter(Boolean);
  if (!desde || !lista.length) return [];
  if (isPostgres) {
    const client = await pool.connect();
    try {
      let timeField = "";
      if (nuevoEstado === "EN_PREPARACION") timeField = ", iniciado_en = now()";
      else if (nuevoEstado === "LISTO") timeField = ", listo_en = now()";
      else if (nuevoEstado === "ENTREGADO") timeField = ", entregado_en = now()";

      await client.query("BEGIN");
      const res = await client.query(
        `UPDATE comanda_item SET estado = $1 ${timeField}
         WHERE id = ANY($2::bigint[]) AND estado = ANY($3::text[]) RETURNING id`,
        [nuevoEstado, lista, desde]
      );
      const movidos = res.rows.map(r => Number(r.id));
      if (movidos.length && (nuevoEstado === "LISTO" || nuevoEstado === "ENTREGADO")) {
        await descontarInsumosPg(client, movidos);
      }
      await client.query("COMMIT");
      return movidos;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  } else {
    const movidos = [];
    memState.atenciones.forEach(a => {
      a.comandas.forEach(c => {
        c.items.forEach(i => {
          if (lista.includes(Number(i.id)) && desde.includes(i.estado)) {
            i.estado = nuevoEstado;
            if (nuevoEstado === "EN_PREPARACION") i.iniciadoEn = Date.now();
            if (nuevoEstado === "LISTO") i.listoEn = Date.now();
            if (nuevoEstado === "ENTREGADO") i.entregadoEn = Date.now();
            if (nuevoEstado === "LISTO" || nuevoEstado === "ENTREGADO") descontarInsumosMem(i, a.sede);
            movidos.push(Number(i.id));
          }
        });
      });
    });
    return movidos;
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
        `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Ítem anulado', $2)`,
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

export async function registrarAuditoria({ accion, detalle, usuario, sede }) {
  const u = usuario || "Sistema";
  const a = accion || "Acción registrada";
  const d = detalle || "";
  const sedeId = sede !== undefined && sede !== null ? Number(sede) : (contexto().sede ? Number(contexto().sede) : null);

  if (isPostgres) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando)
         VALUES ($4, ${usuarioSql()}, ${ipSql()}, $1, $2, $3, now())
         RETURNING id, EXTRACT(EPOCH FROM cuando)*1000 as cuando`,
        [u, a, d, sedeId]
      );
      const ctx = contexto();
      return {
        id: Number(res.rows[0].id),
        sede: sedeId,
        usuario: u,
        usuarioId: ctx.usuarioId ? Number(ctx.usuarioId) : null,
        accion: a,
        detalle: d,
        categoria: "OPERACION",
        ip: ctx.ip || null,
        cuando: Number(res.rows[0].cuando)
      };
    } finally {
      client.release();
    }
  } else {
    const entrada = {
      id: memState.auditoria.length + 1,
      sede: sedeId,
      usuario: u,
      accion: a,
      detalle: d,
      cuando: Date.now()
    };
    memState.auditoria.push(entrada);
    return entrada;
  }
}

/**
 * Búsqueda en auditoría por rango de fechas (desde/hasta en milisegundos; hasta es exclusivo)
 * y texto opcional en usuario, acción o detalle. Devuelve lo más reciente primero.
 */
export const LIMITE_AUDITORIA = 500;
export async function buscarAuditoria({ desde, hasta, q, sede }) {
  const sedeId = sede ? Number(sede) : null;
  const d = Number(desde), h = Number(hasta);
  if (!Number.isFinite(d) || !Number.isFinite(h) || h <= d) throw new Error("Rango de fechas no válido");
  const texto = String(q || "").trim().toLowerCase();
  let filas;
  if (isPostgres) {
    const params = [d, h];
    let filtro = " AND categoria <> 'PLATAFORMA'";
    if (texto) {
      params.push("%" + texto + "%");
      filtro += ` AND (lower(usuario) LIKE $${params.length} OR lower(accion) LIKE $${params.length} OR lower(detalle) LIKE $${params.length})`;
    }
    if (sedeId) {
      params.push(sedeId);
      filtro += ` AND sede_id = $${params.length}`;
    }
    const res = await pool.query(
      `SELECT id, sede_id, usuario, usuario_id, accion, detalle, categoria, ip, EXTRACT(EPOCH FROM cuando)*1000 as cuando
       FROM auditoria
       WHERE cuando >= to_timestamp($1 / 1000.0) AND cuando < to_timestamp($2 / 1000.0)${filtro}
       ORDER BY cuando DESC, id DESC LIMIT ${LIMITE_AUDITORIA + 1}`,
      params
    );
    filas = res.rows.map(filaAuditoria);
  } else {
    filas = memState.auditoria
      .filter(a => a.cuando >= d && a.cuando < h)
      .filter(a => a.categoria !== "PLATAFORMA" && (!sedeId || Number(a.sede) === sedeId))
      .filter(a => !texto || (a.usuario + " " + a.accion + " " + a.detalle).toLowerCase().includes(texto))
      .sort((x, y) => y.cuando - x.cuando)
      .slice(0, LIMITE_AUDITORIA + 1);
  }
  const hayMas = filas.length > LIMITE_AUDITORIA;
  return { registros: filas.slice(0, LIMITE_AUDITORIA), hayMas };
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

// Métodos de pago aceptados (igual que METODOS en public/js/sistema.js)
export const METODOS_PAGO = ["Efectivo", "Yape", "Plin", "Tarjeta", "Transferencia"];

/**
 * Pago mixto (ej. parte en Efectivo y parte en Yape). Cada pago debe tener un método válido
 * y un monto positivo, y entre todos deben sumar el total de la cuenta (con 5 céntimos de tolerancia).
 * Devuelve los pagos normalizados a 2 decimales.
 */
export function validarPagos(pagos, total) {
  if (!Array.isArray(pagos) || !pagos.length) throw new Error("Pago inválido: indica al menos un método de pago");
  const limpios = pagos.map(p => ({ metodo: String(p && p.metodo || ""), monto: Math.round(Number(p && p.monto) * 100) / 100 }));
  for (const p of limpios) {
    if (!METODOS_PAGO.includes(p.metodo)) throw new Error("Pago inválido: método desconocido " + p.metodo);
    if (!(p.monto > 0)) throw new Error("Pago inválido: cada monto debe ser mayor a cero");
  }
  const suma = limpios.reduce((s, p) => s + p.monto, 0);
  if (Math.abs(suma - Number(total)) > 0.05) {
    throw new Error(`Pago inválido: los pagos suman S/ ${suma.toFixed(2)} y la cuenta es S/ ${Number(total).toFixed(2)}`);
  }
  return limpios;
}

export const CUENTA_CERRADA = "Esta cuenta ya fue cobrada o cerrada";
export const CAJA_CERRADA = "La caja de esta sede está cerrada. Ábrela antes de cobrar.";

export async function emitirComprobante({ atencionId, tipo, cliente, pagos, usuarioId }) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // FOR UPDATE bloquea la cuenta: si dos equipos cobran a la vez, el segundo espera
      // y luego ve que ya está cerrada. Así nunca salen dos boletas para la misma cuenta.
      const atRes = await client.query("SELECT sede_id, estado FROM atencion WHERE id = $1 FOR UPDATE", [atencionId]);
      if (atRes.rows.length === 0) throw new Error("Atención no encontrada");
      if (!["ABIERTA", "POR_COBRAR"].includes(atRes.rows[0].estado)) throw new Error(CUENTA_CERRADA);
      const sede = atRes.rows[0].sede_id;

      // Arqueo ciego (HU-09): con la caja de la sede cerrada no se cobra
      const jorRes = await client.query("SELECT id FROM jornada_caja WHERE sede_id = $1 AND cerrada_en IS NULL LIMIT 1", [sede]);
      if (!jorRes.rows.length) throw new Error(CAJA_CERRADA);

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
      pagos = validarPagos(pagos, total);

      const cpRes = await client.query(
        `INSERT INTO comprobante
         (sede_id, atencion_id, tipo, serie, numero, cliente_nombre, cliente_tipo_doc, cliente_doc, base_imponible, igv, total, detalles, pagos, emitido_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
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
          JSON.stringify(pagos),
          usuarioEmisor(usuarioId)
        ]
      );

      // Cerrar atención
      await client.query(
        "UPDATE atencion SET estado = 'CERRADA', cerrada_en = now() WHERE id = $1",
        [atencionId]
      );

      // Registrar auditoría de emisión
      await client.query(
        `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Comprobante emitido', $2, now())`,
        [nombreActual("Caja"), `${tipo} ${corr.serie}-${String(corr.ultimo_numero).padStart(6, "0")} · S/ ${Number(total).toFixed(2)}`]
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
    if (at.estado !== "ABIERTA" && at.estado !== "POR_COBRAR") throw new Error(CUENTA_CERRADA);
    if (!(memState.jornada[at.sede] && memState.jornada[at.sede].abierta)) throw new Error(CAJA_CERRADA);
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
    pagos = validarPagos(pagos, total);
    const cpId = memState._seq.cp++;
    if (!memState.correlFactura) memState.correlFactura = { 1: 12, 2: 5 };
    memState.correlFactura[at.sede] = memState.correlFactura[at.sede] || 0;
    memState.correl[at.sede] = memState.correl[at.sede] || 0;
    const corrNum = tipo === "FACTURA" ? ++memState.correlFactura[at.sede] : ++memState.correl[at.sede];
    const serieB = ((memState.sedes || []).find(x => x.id === Number(at.sede)) || {}).serie || "B001";

    const cp = {
      id: cpId,
      sede: at.sede,
      atencionId: at.id,
      tipo,
      serie: tipo === "FACTURA" ? "F" + serieB.slice(1) : serieB,
      numero: corrNum,
      cliente,
      base,
      igv,
      total,
      pagos,
      emitidoEn: Date.now(),
      emitidoPor: usuarioEmisor(usuarioId),
      lineas
    };
    memState.comprobantes.push(cp);
    memState.auditoria.push({
      id: memState.auditoria.length + 1,
      usuario: nombreActual("Caja"),
      accion: "Comprobante emitido",
      detalle: `${tipo} ${cp.serie}-${String(corrNum).padStart(6, "0")} · S/ ${Number(total).toFixed(2)}`,
      cuando: Date.now()
    });
    at.estado = "CERRADA";
    at.cerradaEn = Date.now();
    return cp;
  }
}

// Acepta una ruta de assets/ o una foto en data URL (JPEG/PNG/WebP) de hasta ~2 MB.
const MAX_IMG = 2_800_000;
export function normalizarImagen(img) {
  if (img === undefined || img === null || img === "") return null;
  if (typeof img !== "string") throw new Error("Imagen inválida");
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) {
    if (img.length > MAX_IMG) throw new Error("La foto es demasiado grande");
    return img;
  }
  if (/^(assets\/|\/assets\/)[\w\-./]+$/.test(img) && !img.includes("..")) return img;
  throw new Error("Imagen inválida");
}

export async function guardarProducto(p) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      const img = normalizarImagen(p.img);
      if (p.id) {
        const upd = await client.query(
          `UPDATE producto SET nombre = $1, descripcion_corta = $2, categoria_id = $3, precio = $4, estacion = $5, estado = $6, imagen_url = $7
           WHERE id = $8`,
          [p.nombre, p.desc || null, p.cat, p.precio, p.est || "PARRILLA", p.estado || "ACTIVO", img, p.id]
        );
        if (upd.rowCount === 0) {
          // El navegador asigna el id al crear: si aún no existe, se inserta con ese id.
          await client.query(
            `INSERT INTO producto (id, nombre, descripcion_corta, categoria_id, precio, estacion, estado, imagen_url)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [p.id, p.nombre, p.desc || null, p.cat, p.precio, p.est || "PARRILLA", p.estado || "ACTIVO", img]
          );
          await client.query("SELECT setval(pg_get_serial_sequence('producto', 'id'), COALESCE((SELECT MAX(id) FROM producto), 1))");
          await client.query(
            `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Producto creado', $2, now())`,
            [nombreActual("Administrador"), `${p.nombre} · ${p.precio ? 'S/ ' + Number(p.precio).toFixed(2) : 'Sin precio'}`]
          );
          return p.id;
        }
        await client.query(
          `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Producto editado', $2, now())`,
          [nombreActual("Administrador"), `${p.nombre} · ${p.precio ? 'S/ ' + Number(p.precio).toFixed(2) : 'Sin precio'}`]
        );
        return p.id;
      } else {
        const res = await client.query(
          `INSERT INTO producto (nombre, descripcion_corta, categoria_id, precio, estacion, estado, imagen_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [p.nombre, p.desc || null, p.cat, p.precio, p.est || "PARRILLA", p.estado || "ACTIVO", img]
        );
        await client.query(
          `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Producto creado', $2, now())`,
          [nombreActual("Administrador"), `${p.nombre} · ${p.precio ? 'S/ ' + Number(p.precio).toFixed(2) : 'Sin precio'}`]
        );
        return res.rows[0].id;
      }
    } finally {
      client.release();
    }
  } else {
    p = { ...p, img: normalizarImagen(p.img) };
    if (p.id) {
      const idx = memState.productos.findIndex(x => x.id === p.id);
      if (idx >= 0) memState.productos[idx] = { ...memState.productos[idx], ...p };
      else memState.productos.push({ ...p });
      memState.auditoria.push({
        id: memState.auditoria.length + 1,
        usuario: "Administrador",
        accion: "Producto editado",
        detalle: `${p.nombre} · ${p.precio ? 'S/ ' + Number(p.precio).toFixed(2) : 'Sin precio'}`,
        cuando: Date.now()
      });
      return p.id;
    } else {
      const maxId = memState.productos.reduce((m, x) => Math.max(m, x.id), 0);
      const newP = { ...p, id: maxId + 1 };
      memState.productos.push(newP);
      memState.auditoria.push({
        id: memState.auditoria.length + 1,
        usuario: "Administrador",
        accion: "Producto creado",
        detalle: `${p.nombre} · ${p.precio ? 'S/ ' + Number(p.precio).toFixed(2) : 'Sin precio'}`,
        cuando: Date.now()
      });
      return newP.id;
    }
  }
}

/**
 * Botón rápido de "Agotado" (control de cambios CC-001): marca un producto como AGOTADO o lo
 * reactiva. No toca productos archivados (INACTIVO). Devuelve el producto o null si no aplica.
 */
export async function cambiarEstadoProducto({ id, estado, usuario }) {
  if (estado !== "AGOTADO" && estado !== "ACTIVO") throw new Error("Estado no válido");
  let p = null;
  if (isPostgres) {
    const r = await pool.query(
      `UPDATE producto SET estado = $1 WHERE id = $2 AND estado <> 'INACTIVO' RETURNING id, nombre, estado`,
      [estado, id]
    );
    p = r.rows[0] ? { id: Number(r.rows[0].id), nombre: r.rows[0].nombre, estado: r.rows[0].estado } : null;
  } else {
    const x = memState.productos.find(q => Number(q.id) === Number(id));
    if (x && x.estado !== "INACTIVO") { x.estado = estado; p = { id: Number(x.id), nombre: x.nombre, estado }; }
  }
  if (p) {
    await registrarAuditoria({
      usuario,
      accion: estado === "AGOTADO" ? "Producto agotado" : "Producto reactivado",
      detalle: p.nombre
    });
  }
  return p;
}

export async function eliminarProducto(id) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      const vent = await client.query("SELECT COUNT(*) FROM comanda_item WHERE producto_id = $1", [id]);
      if (parseInt(vent.rows[0].count, 10) > 0) {
        await client.query("UPDATE producto SET estado = 'INACTIVO' WHERE id = $1", [id]);
        await client.query(
          `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Producto archivado', $2, now())`,
          [nombreActual("Administrador"), `Producto #${id} archivado`]
        );
        return "ARCHIVADO";
      } else {
        await client.query("DELETE FROM producto WHERE id = $1", [id]);
        await client.query(
          `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Producto eliminado', $2, now())`,
          [nombreActual("Administrador"), `Producto #${id} eliminado`]
        );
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
      memState.auditoria.push({
        id: memState.auditoria.length + 1,
        usuario: "Administrador",
        accion: "Producto archivado",
        detalle: `Producto #${id} (${p.nombre}) archivado`,
        cuando: Date.now()
      });
      return "ARCHIVADO";
    } else {
      memState.productos = memState.productos.filter(x => x.id !== id);
      memState.auditoria.push({
        id: memState.auditoria.length + 1,
        usuario: "Administrador",
        accion: "Producto eliminado",
        detalle: `Producto #${id} (${p.nombre}) eliminado`,
        cuando: Date.now()
      });
      return "ELIMINADO";
    }
  }
}

export async function resetDatabase() {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("TRUNCATE notificacion, comprobante, comanda_item, comanda, atencion CASCADE");
      await client.query("UPDATE correlativo SET ultimo_numero = 147 WHERE sede_id = 1 AND tipo = 'BOLETA'");
      await client.query("UPDATE correlativo SET ultimo_numero = 62 WHERE sede_id = 2 AND tipo = 'BOLETA'");
      // Caja: una jornada abierta por sede, como al instalar
      await client.query("TRUNCATE jornada_caja RESTART IDENTITY CASCADE");
      await client.query("INSERT INTO jornada_caja (sede_id, monto_inicial) VALUES (1, 200), (2, 150)");
      // Inventario: vuelve al stock base y se limpia el historial de movimientos
      await client.query("TRUNCATE movimiento_insumo RESTART IDENTITY");
      for (const i of INSUMOS_BASE) {
        for (const [sedeId, cant] of Object.entries(i.stock)) {
          await client.query("UPDATE stock_insumo SET cantidad = $3 WHERE insumo_id = $1 AND sede_id = $2", [i.id, Number(sedeId), cant]);
        }
      }
      await client.query(
        `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Base de datos reiniciada', $2, now())`,
        ["Administrador", "Reinicio de atenciones, comandas, comprobantes, caja e inventario"]
      );
    } finally {
      client.release();
    }
  }
  const init = estadoInicialCompleto();
  memState = init.state;
  memState._seq = init.seq;
  prepararMem();
  olvidarSedes();
  return true;
}



/* ═══════════════ Segunda versión: arqueo ciego de caja (HU-09) ═══════════════ */

/** Suma lo cobrado por método de pago en una lista de comprobantes. */
export function resumenPagos(comprobantes) {
  const porMetodo = {};
  let ventas = 0;
  for (const cp of comprobantes) {
    ventas += Number(cp.total) || 0;
    for (const p of (cp.pagos || [])) {
      const m = p && p.metodo ? String(p.metodo) : "Efectivo";
      porMetodo[m] = r2((porMetodo[m] || 0) + (Number(p && p.monto) || 0));
    }
  }
  return { porMetodo, ventas: r2(ventas), comprobantes: comprobantes.length };
}

function montoValido(n, campo) {
  const v = Number(n);
  if (n === null || n === undefined || n === "" || !Number.isFinite(v) || v < 0 || v > 1000000) {
    throw new Error(`Dato inválido: ${campo} debe ser un monto mayor o igual a cero`);
  }
  return r2(v);
}
async function sedeValida(sede) {
  const id = Number(sede);
  const s = (await listarSedes()).find(x => x.id === id);
  if (!s) throw new Error("Dato inválido: sede desconocida");
  return s;
}
export const CAJA_YA_CERRADA = "La caja de esta sede ya está cerrada";
export const CAJA_YA_ABIERTA = "La caja de esta sede ya está abierta";

/**
 * Cierre con arqueo ciego: quien cierra declara el efectivo contado SIN ver lo que espera el
 * sistema. Recién después se calcula: esperado = monto inicial + cobros en efectivo de la jornada.
 */
export async function cerrarCaja({ sede, contado, observacion, usuario }) {
  const sedeObj = await sedeValida(sede);
  const sedeId = sedeObj.id;
  const efectivoContado = montoValido(contado, "el efectivo contado");
  const obs = observacion ? String(observacion).slice(0, 300) : null;
  const quien = usuario || "Caja";
  const nombreSede = sedeObj.nombre;

  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const jRes = await client.query(
        `SELECT id, monto_inicial, EXTRACT(EPOCH FROM abierta_en)*1000 AS desde, abierta_en
         FROM jornada_caja WHERE sede_id = $1 AND cerrada_en IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [sedeId]
      );
      if (!jRes.rows.length) throw new Error(CAJA_YA_CERRADA);
      const j = jRes.rows[0];
      const cps = await client.query(
        "SELECT total, pagos FROM comprobante WHERE sede_id = $1 AND emitido_en >= $2",
        [sedeId, j.abierta_en]
      );
      const res = resumenPagos(cps.rows);
      const inicial = r2(j.monto_inicial);
      const esperado = r2(inicial + (res.porMetodo.Efectivo || 0));
      const diferencia = r2(efectivoContado - esperado);
      const fin = await client.query(
        `UPDATE jornada_caja SET cerrada_en = now(), cerrada_por = $2, efectivo_esperado = $3,
           efectivo_contado = $4, diferencia = $5, observacion = $6, resumen = $7
         WHERE id = $1 RETURNING EXTRACT(EPOCH FROM cerrada_en)*1000 AS hasta`,
        [j.id, quien, esperado, efectivoContado, diferencia, obs, JSON.stringify(res)]
      );
      await client.query(
        `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Caja cerrada', $2, now())`,
        [quien, `${nombreSede} · contado S/ ${efectivoContado.toFixed(2)} · esperado S/ ${esperado.toFixed(2)} · diferencia S/ ${diferencia.toFixed(2)}`]
      );
      await client.query("COMMIT");
      return { id: Number(j.id), sede: sedeId, desde: Number(j.desde), hasta: Number(fin.rows[0].hasta), inicial,
        ...res, esperado, contado: efectivoContado, diferencia, observacion: obs, cerradoPor: quien };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  const j = memState.jornada[sedeId];
  if (!j || !j.abierta) throw new Error(CAJA_YA_CERRADA);
  const cps = memState.comprobantes.filter(c => Number(c.sede) === sedeId && Number(c.emitidoEn) >= Number(j.desde));
  const res = resumenPagos(cps);
  const inicial = r2(j.inicial);
  const esperado = r2(inicial + (res.porMetodo.Efectivo || 0));
  const diferencia = r2(efectivoContado - esperado);
  const hasta = Date.now();
  const cierre = { id: j.id, sede: sedeId, desde: j.desde, hasta, inicial, ...res, esperado,
    contado: efectivoContado, diferencia, observacion: obs, cerradoPor: quien };
  memState.cierres = memState.cierres || [];
  memState.cierres.unshift(cierre);
  memState.jornada[sedeId] = { ...j, abierta: false, hasta };
  memState.auditoria.push({ id: memState.auditoria.length + 1, usuario: quien, accion: "Caja cerrada",
    detalle: `${nombreSede} · contado S/ ${efectivoContado.toFixed(2)} · esperado S/ ${esperado.toFixed(2)} · diferencia S/ ${diferencia.toFixed(2)}`,
    cuando: hasta });
  return cierre;
}

/** Abre una nueva jornada de caja con su monto inicial (fondo para dar vuelto). */
export async function abrirCaja({ sede, inicial, usuario }) {
  const sedeObj = await sedeValida(sede);
  const sedeId = sedeObj.id;
  const monto = montoValido(inicial, "el monto inicial");
  const quien = usuario || "Caja";
  const nombreSede = sedeObj.nombre;
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM sede WHERE id = $1 FOR UPDATE", [sedeId]);
      const abierta = await client.query("SELECT id FROM jornada_caja WHERE sede_id = $1 AND cerrada_en IS NULL", [sedeId]);
      if (abierta.rows.length) throw new Error(CAJA_YA_ABIERTA);
      const ins = await client.query(
        `INSERT INTO jornada_caja (sede_id, monto_inicial, abierta_por_nombre) VALUES ($1, $2, $3)
         RETURNING id, EXTRACT(EPOCH FROM abierta_en)*1000 AS desde`,
        [sedeId, monto, quien]
      );
      await client.query(
        `INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Caja abierta', $2, now())`,
        [quien, `${nombreSede} · monto inicial S/ ${monto.toFixed(2)}`]
      );
      await client.query("COMMIT");
      return { id: Number(ins.rows[0].id), sede: sedeId, abierta: true, inicial: monto, desde: Number(ins.rows[0].desde) };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  const j = memState.jornada[sedeId];
  if (j && j.abierta) throw new Error(CAJA_YA_ABIERTA);
  const nueva = { id: memState._seq.jor++, abierta: true, inicial: monto, desde: Date.now() };
  memState.jornada[sedeId] = nueva;
  memState.auditoria.push({ id: memState.auditoria.length + 1, usuario: quien, accion: "Caja abierta",
    detalle: `${nombreSede} · monto inicial S/ ${monto.toFixed(2)}`, cuando: Date.now() });
  return { ...nueva, sede: sedeId };
}

/* ═══════════════ Segunda versión: inventario de insumos (CC-006) ═══════════════ */

function nombreInsumoValido(nombre) {
  const n = String(nombre || "").trim();
  if (n.length < 2 || n.length > 60) throw new Error("Dato inválido: el nombre del insumo debe tener entre 2 y 60 caracteres");
  return n;
}
function cantidadValida(n, campo, { cero = true } = {}) {
  const v = Number(n);
  if (n === null || n === undefined || n === "" || !Number.isFinite(v) || v < 0 || (!cero && v === 0) || v > 100000) {
    throw new Error(`Dato inválido: ${campo} debe ser un número ${cero ? "mayor o igual a" : "mayor que"} cero`);
  }
  return r3(v);
}

/** Descuento en memoria: se hace una sola vez por ítem, cuando el plato queda listo o se entrega. */
function descontarInsumosMem(item, sede) {
  if (item.insumosDescontados || !item.productoId) return;
  item.insumosDescontados = true;
  const lineas = (memState.recetas && memState.recetas[item.productoId]) || [];
  for (const l of lineas) {
    const ins = memState.insumos.find(x => Number(x.id) === Number(l.insumoId));
    if (!ins) continue;
    const gasto = r3(l.cantidad * item.cant);
    ins.stock[sede] = r3((ins.stock[sede] || 0) - gasto);
    registrarMovMem({ insumoId: ins.id, sede, tipo: "SALIDA", cantidad: -gasto, stock: ins.stock[sede],
      detalle: `${item.cant}× ${item.nombre}`, usuario: "Sistema" });
  }
}
function registrarMovMem({ insumoId, sede, tipo, cantidad, stock, detalle, usuario }) {
  memState.movInsumos = memState.movInsumos || [];
  memState.movInsumos.unshift({ id: memState._seq.mov++, insumoId: Number(insumoId), sede: Number(sede), tipo,
    cantidad: r3(cantidad), stock: r3(stock), detalle: detalle || "", usuario: usuario || "Sistema", cuando: Date.now() });
  if (memState.movInsumos.length > 300) memState.movInsumos.length = 300;
}

/** Descuento en PostgreSQL, dentro de la misma transacción que cambia el estado del ítem. */
async function descontarInsumosPg(client, ids) {
  const res = await client.query(
    `WITH it AS (
       UPDATE comanda_item ci SET insumos_descontados = true
       FROM comanda c JOIN atencion a ON a.id = c.atencion_id
       WHERE ci.comanda_id = c.id AND ci.id = ANY($1::bigint[])
         AND ci.insumos_descontados = false AND ci.producto_id IS NOT NULL
       RETURNING ci.id, ci.producto_id, ci.cantidad, ci.nombre_snapshot, a.sede_id
     )
     SELECT it.cantidad AS cant, it.nombre_snapshot AS nombre, it.sede_id, r.insumo_id, r.cantidad AS por_unidad
     FROM it JOIN receta r ON r.producto_id = it.producto_id`,
    [ids]
  );
  for (const row of res.rows) {
    const gasto = r3(Number(row.por_unidad) * Number(row.cant));
    const st = await client.query(
      `INSERT INTO stock_insumo (insumo_id, sede_id, cantidad) VALUES ($1, $2, $3)
       ON CONFLICT (insumo_id, sede_id) DO UPDATE SET cantidad = stock_insumo.cantidad + EXCLUDED.cantidad
       RETURNING cantidad`,
      [row.insumo_id, row.sede_id, -gasto]
    );
    await client.query(
      `INSERT INTO movimiento_insumo (insumo_id, sede_id, tipo, cantidad, stock_resultante, detalle, usuario)
       VALUES ($1, $2, 'SALIDA', $3, $4, $5, 'Sistema')`,
      [row.insumo_id, row.sede_id, -gasto, st.rows[0].cantidad, `${row.cant}× ${row.nombre}`]
    );
  }
}

/** Crea o edita un insumo. Uno nuevo empieza con stock 0 en cada sede. */
export async function guardarInsumo({ id, nombre, unidad, minimo, usuario }) {
  const n = nombreInsumoValido(nombre);
  if (!UNIDADES_INSUMO.includes(unidad)) throw new Error("Dato inválido: unidad no permitida");
  const min = cantidadValida(minimo, "el stock mínimo");
  const quien = usuario || "Administrador";
  if (isPostgres) {
    const client = await pool.connect();
    try {
      let insId = id ? Number(id) : null;
      try {
        if (insId) {
          const up = await client.query("UPDATE insumo SET nombre = $2, unidad = $3, stock_minimo = $4 WHERE id = $1 RETURNING id", [insId, n, unidad, min]);
          if (!up.rows.length) throw new Error("Dato inválido: el insumo no existe");
        } else {
          const ins = await client.query("INSERT INTO insumo (nombre, unidad, stock_minimo) VALUES ($1, $2, $3) RETURNING id", [n, unidad, min]);
          insId = Number(ins.rows[0].id);
          await client.query("INSERT INTO stock_insumo (insumo_id, sede_id, cantidad) SELECT $1, id, 0 FROM sede ON CONFLICT DO NOTHING", [insId]);
        }
      } catch (e) {
        if (e.code === "23505") throw new Error("Dato inválido: ya existe un insumo con ese nombre");
        throw e;
      }
      await client.query(`INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, $2, $3, now())`,
        [quien, id ? "Insumo editado" : "Insumo creado", `${n} · ${unidad} · mínimo ${min}`]);
      return insId;
    } finally {
      client.release();
    }
  }
  const dup = memState.insumos.find(x => x.nombre.toLowerCase() === n.toLowerCase() && Number(x.id) !== Number(id));
  if (dup) throw new Error("Dato inválido: ya existe un insumo con ese nombre");
  let ins;
  if (id) {
    ins = memState.insumos.find(x => Number(x.id) === Number(id));
    if (!ins) throw new Error("Dato inválido: el insumo no existe");
    Object.assign(ins, { nombre: n, unidad, minimo: min });
  } else {
    ins = { id: memState._seq.ins++, nombre: n, unidad, minimo: min, stock: Object.fromEntries((memState.sedes || []).map(s => [s.id, 0])), inactivo: [] };
    memState.insumos.push(ins);
  }
  memState.auditoria.push({ id: memState.auditoria.length + 1, usuario: quien, accion: id ? "Insumo editado" : "Insumo creado",
    detalle: `${n} · ${unidad} · mínimo ${min}`, cuando: Date.now() });
  return ins.id;
}

/**
 * Movimiento manual de almacén en una sede.
 *  ENTRADA: compra o reposición (suma la cantidad).
 *  AJUSTE:  conteo físico (el stock pasa a ser la cantidad contada).
 */
export async function moverInsumo({ insumoId, sede, tipo, cantidad, detalle, usuario }) {
  const sedeObj = await sedeValida(sede);
  const sedeId = sedeObj.id;
  if (!["ENTRADA", "AJUSTE"].includes(tipo)) throw new Error("Dato inválido: tipo de movimiento no permitido");
  const cant = cantidadValida(cantidad, "la cantidad", { cero: tipo === "AJUSTE" });
  const quien = usuario || "Administrador";
  const nota = detalle ? String(detalle).slice(0, 200) : (tipo === "ENTRADA" ? "Ingreso de mercadería" : "Conteo físico");
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const insRes = await client.query("SELECT nombre, unidad FROM insumo WHERE id = $1", [insumoId]);
      if (!insRes.rows.length) throw new Error("Dato inválido: el insumo no existe");
      const actual = await client.query(
        `INSERT INTO stock_insumo (insumo_id, sede_id, cantidad) VALUES ($1, $2, 0)
         ON CONFLICT (insumo_id, sede_id) DO UPDATE SET cantidad = stock_insumo.cantidad
         RETURNING cantidad`, [insumoId, sedeId]);
      const antes = Number(actual.rows[0].cantidad);
      const despues = tipo === "ENTRADA" ? r3(antes + cant) : cant;
      await client.query("UPDATE stock_insumo SET cantidad = $3 WHERE insumo_id = $1 AND sede_id = $2", [insumoId, sedeId, despues]);
      await client.query(
        `INSERT INTO movimiento_insumo (insumo_id, sede_id, tipo, cantidad, stock_resultante, detalle, usuario)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [insumoId, sedeId, tipo, r3(despues - antes), despues, nota, quien]
      );
      const { nombre, unidad } = insRes.rows[0];
      await client.query(`INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, $2, $3, now())`,
        [quien, tipo === "ENTRADA" ? "Ingreso de insumo" : "Ajuste de insumo", `${nombre} · ${antes} → ${despues} ${unidad} · ${nota}`]);
      await client.query("COMMIT");
      return { insumoId: Number(insumoId), sede: sedeId, antes, stock: despues };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  const ins = memState.insumos.find(x => Number(x.id) === Number(insumoId));
  if (!ins) throw new Error("Dato inválido: el insumo no existe");
  const antes = r3(ins.stock[sedeId] || 0);
  const despues = tipo === "ENTRADA" ? r3(antes + cant) : cant;
  ins.stock[sedeId] = despues;
  registrarMovMem({ insumoId: ins.id, sede: sedeId, tipo, cantidad: despues - antes, stock: despues, detalle: nota, usuario: quien });
  memState.auditoria.push({ id: memState.auditoria.length + 1, usuario: quien,
    accion: tipo === "ENTRADA" ? "Ingreso de insumo" : "Ajuste de insumo",
    detalle: `${ins.nombre} · ${antes} → ${despues} ${ins.unidad} · ${nota}`, cuando: Date.now() });
  return { insumoId: ins.id, sede: sedeId, antes, stock: despues };
}

/** Reemplaza la receta de un producto (qué insumos gasta cada unidad vendida). */
export async function guardarReceta({ productoId, lineas, usuario }) {
  const pid = Number(productoId);
  if (!Array.isArray(lineas)) throw new Error("Dato inválido: la receta debe ser una lista");
  const vistas = new Set();
  const limpias = lineas.map(l => {
    const insumoId = Number(l && l.insumoId);
    if (!insumoId || vistas.has(insumoId)) throw new Error("Dato inválido: insumo repetido o vacío en la receta");
    vistas.add(insumoId);
    return { insumoId, cantidad: cantidadValida(l.cantidad, "la cantidad de la receta", { cero: false }) };
  });
  const quien = usuario || "Administrador";
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const pr = await client.query("SELECT nombre FROM producto WHERE id = $1", [pid]);
      if (!pr.rows.length) throw new Error("Dato inválido: el producto no existe");
      if (limpias.length) {
        const ok = await client.query("SELECT COUNT(*) FROM insumo WHERE id = ANY($1::bigint[])", [limpias.map(l => l.insumoId)]);
        if (Number(ok.rows[0].count) !== limpias.length) throw new Error("Dato inválido: la receta usa un insumo que no existe");
      }
      await client.query("DELETE FROM receta WHERE producto_id = $1", [pid]);
      for (const l of limpias) {
        await client.query("INSERT INTO receta (producto_id, insumo_id, cantidad) VALUES ($1, $2, $3)", [pid, l.insumoId, l.cantidad]);
      }
      await client.query(`INSERT INTO auditoria (sede_id, usuario_id, ip, usuario, accion, detalle, cuando) VALUES (${sedeSql()}, ${usuarioSql()}, ${ipSql()}, $1, 'Receta actualizada', $2, now())`,
        [quien, `${pr.rows[0].nombre} · ${limpias.length} insumo(s)`]);
      await client.query("COMMIT");
      return limpias;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  const pr = memState.productos.find(p => Number(p.id) === pid);
  if (!pr) throw new Error("Dato inválido: el producto no existe");
  if (limpias.some(l => !memState.insumos.some(i => Number(i.id) === l.insumoId))) {
    throw new Error("Dato inválido: la receta usa un insumo que no existe");
  }
  memState.recetas[pid] = limpias;
  memState.auditoria.push({ id: memState.auditoria.length + 1, usuario: quien, accion: "Receta actualizada",
    detalle: `${pr.nombre} · ${limpias.length} insumo(s)`, cuando: Date.now() });
  return limpias;
}

/** Lee de PostgreSQL la jornada de cada sede, los últimos cierres y el inventario. */
async function leerCajaEInsumos() {
  const client = await pool.connect();
  try {
    const jRes = await client.query(
      `SELECT DISTINCT ON (sede_id) id, sede_id, monto_inicial, cerrada_en IS NULL AS abierta,
         EXTRACT(EPOCH FROM abierta_en)*1000 AS desde, EXTRACT(EPOCH FROM cerrada_en)*1000 AS hasta
       FROM jornada_caja ORDER BY sede_id, (cerrada_en IS NULL) DESC, COALESCE(cerrada_en, abierta_en) DESC, id DESC`);
    const jornada = {};
    for (const s of await listarSedes()) jornada[s.id] = { id: null, abierta: false, inicial: 0, desde: Date.now() };
    for (const j of jRes.rows) {
      jornada[Number(j.sede_id)] = { id: Number(j.id), abierta: j.abierta, inicial: Number(j.monto_inicial),
        desde: Number(j.desde), hasta: j.hasta ? Number(j.hasta) : null };
    }
    const cRes = await client.query(
      `SELECT id, sede_id, monto_inicial, cerrada_por, efectivo_esperado, efectivo_contado, diferencia, observacion, resumen,
         EXTRACT(EPOCH FROM abierta_en)*1000 AS desde, EXTRACT(EPOCH FROM cerrada_en)*1000 AS hasta
       FROM jornada_caja WHERE cerrada_en IS NOT NULL AND efectivo_contado IS NOT NULL ORDER BY cerrada_en DESC LIMIT 60`);
    const cierres = cRes.rows.map(c => ({
      id: Number(c.id), sede: Number(c.sede_id), desde: Number(c.desde), hasta: Number(c.hasta), inicial: Number(c.monto_inicial),
      porMetodo: (c.resumen && c.resumen.porMetodo) || {}, ventas: c.resumen ? Number(c.resumen.ventas) : 0,
      comprobantes: c.resumen ? Number(c.resumen.comprobantes) : 0,
      esperado: Number(c.efectivo_esperado), contado: Number(c.efectivo_contado), diferencia: Number(c.diferencia),
      observacion: c.observacion, cerradoPor: c.cerrada_por
    }));
    const iRes = await client.query("SELECT id, nombre, unidad, stock_minimo FROM insumo WHERE activo = true ORDER BY nombre");
    const sRes = await client.query("SELECT insumo_id, sede_id, cantidad, activo FROM stock_insumo");
    const stock = {}, inactivo = {};
    for (const r of sRes.rows) {
      (stock[Number(r.insumo_id)] = stock[Number(r.insumo_id)] || {})[Number(r.sede_id)] = Number(r.cantidad);
      if (!r.activo) (inactivo[Number(r.insumo_id)] = inactivo[Number(r.insumo_id)] || []).push(Number(r.sede_id));
    }
    const insumos = iRes.rows.map(i => ({ id: Number(i.id), nombre: i.nombre, unidad: i.unidad, minimo: Number(i.stock_minimo),
      stock: stock[Number(i.id)] || {}, inactivo: inactivo[Number(i.id)] || [] }));
    const rRes = await client.query("SELECT producto_id, insumo_id, cantidad FROM receta ORDER BY producto_id, insumo_id");
    const recetas = {};
    for (const r of rRes.rows) (recetas[Number(r.producto_id)] = recetas[Number(r.producto_id)] || []).push({ insumoId: Number(r.insumo_id), cantidad: Number(r.cantidad) });
    const mRes = await client.query(
      `SELECT id, insumo_id, sede_id, tipo, cantidad, stock_resultante, detalle, usuario, EXTRACT(EPOCH FROM cuando)*1000 AS cuando
       FROM movimiento_insumo ORDER BY id DESC LIMIT 150`);
    const movInsumos = mRes.rows.map(m => ({ id: Number(m.id), insumoId: Number(m.insumo_id), sede: Number(m.sede_id), tipo: m.tipo,
      cantidad: Number(m.cantidad), stock: m.stock_resultante === null ? null : Number(m.stock_resultante), detalle: m.detalle,
      usuario: m.usuario, cuando: Number(m.cuando) }));
    return { jornada, cierres, insumos, recetas, movInsumos };
  } finally {
    client.release();
  }
}
