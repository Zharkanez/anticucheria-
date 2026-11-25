(function(){
"use strict";
var LOGO = "assets/img/logo-disco.jpg";
var IMG = { anticucho:"assets/img/anticuchos.jpg", pancita:"assets/img/pancita.jpg", rachi:"assets/img/rachi-mollejitas.jpg", choncholi:"assets/img/choncholi.jpg" };

/* ══════════════════ DATOS ══════════════════ */
var SEDES = [
  {id:1, nombre:"Sáenz Peña",  dir:"Av. Sáenz Peña 1480, Callao", serie:"B001", zonas:["Salón principal","Salón interior"]},
  {id:2, nombre:"Fernandini", dir:"Av. Fernandini, Fundo La Chalaca, Callao", serie:"B002", zonas:["Salón"]}
];
var CATS = [
  {id:1, nombre:"Parrilla"}, {id:2, nombre:"Combinados"},
  {id:3, nombre:"Fuentes familiares"}, {id:4, nombre:"Bebidas"},
  {id:5, nombre:"Acompañamientos"}
];
var PRODUCTOS = [
  {id:1,  cat:1, nombre:"Porción de anticucho", desc:"2 palos, con papa", precio:18, est:"PARRILLA", img:IMG.anticucho, min:12},
  {id:2,  cat:1, nombre:"Pancita",              desc:"Incluye papas",    precio:16, est:"PARRILLA", img:IMG.pancita,   min:14},
  {id:3,  cat:1, nombre:"Choncholí",            desc:"Incluye papas",    precio:16, est:"PARRILLA", img:IMG.choncholi, min:14},
  {id:4,  cat:1, nombre:"Criadilla",            desc:"Incluye papas",    precio:16, est:"PARRILLA", min:14},
  {id:5,  cat:1, nombre:"Mollejitas",           desc:"Incluye papas",    precio:18, est:"PARRILLA", min:13},
  {id:6,  cat:1, nombre:"Rachi",                desc:"Porción",          precio:22, est:"PARRILLA", img:IMG.rachi,     min:16},
  {id:7,  cat:1, nombre:"Pechuga a la parrilla",desc:"Pollo al carbón",  precio:24, est:"PARRILLA", min:18},
  {id:8,  cat:1, nombre:"Chuleta a la parrilla",desc:"Cerdo al carbón",  precio:24, est:"PARRILLA", min:18},
  {id:9,  cat:1, nombre:"Hígado a la parrilla", desc:"Al carbón",        precio:22, est:"PARRILLA", min:12},
  {id:10, cat:2, nombre:"Combinado 1",          desc:"Pancita · choncholí · criadilla · 1 palo", precio:26, est:"PARRILLA", min:16},
  {id:11, cat:2, nombre:"Mixto 2",              desc:"Rachi · pancita · choncholí · criadilla · 1 palo", precio:28, est:"PARRILLA", min:18},
  {id:12, cat:3, nombre:"Fuente Familiar 1",    desc:"Pancita · choncholí · criadilla · 4 palos", precio:86, est:"PARRILLA", min:24},
  {id:13, cat:3, nombre:"Fuente Familiar 2",    desc:"Pancita · choncholí · criadilla · 6 palos", precio:96, est:"PARRILLA", min:26},
  {id:14, cat:4, nombre:"Gaseosa personal",     desc:"Inca Kola · Coca Cola", precio:5, est:"BARRA", min:1},
  {id:15, cat:4, nombre:"Chicha morada jarra",  desc:"1 litro",          precio:12, est:"BARRA", min:2},
  {id:16, cat:4, nombre:"Cerveza",              desc:"Botella 620 ml",   precio:11, est:"BARRA", min:1},
  {id:17, cat:5, nombre:"Porción de choclo",    desc:"Choclo sancochado", precio:6,  est:"COCINA", min:5},
  {id:18, cat:5, nombre:"Porción de papa",      desc:"Papa dorada",       precio:5,  est:"COCINA", min:6}
];
var USUARIOS = [
  {id:1, user:"admin",  nombre:"Cecilia", rol:"ADMIN",  sede:1, multi:true},
  {id:3, user:"mozo1",  nombre:"Carlos",  rol:"MOZO",   sede:1},
  {id:4, user:"mozo2",  nombre:"Ana",     rol:"MOZO",   sede:1},
  {id:5, user:"cocina1",nombre:"Parrilla",rol:"COCINA", sede:1},
  {id:7, user:"mozo3",  nombre:"Luis",    rol:"MOZO",   sede:2},
  {id:8, user:"cocina2",nombre:"Parrilla",rol:"COCINA", sede:2}
];
var METODOS = ["Efectivo","Yape","Plin","Tarjeta","Transferencia"];

function mesasIniciales(){
  var m=[], id=1;
  for(var i=1;i<=7;i++)  m.push({id:id++, sede:1, num:i, zona:"Salón principal", cap:4});
  for(var i=8;i<=14;i++) m.push({id:id++, sede:1, num:i, zona:"Salón interior",  cap:4});
  for(var i=1;i<=12;i++) m.push({id:id++, sede:2, num:i, zona:"Salón",           cap:4});
  return m;
}

/* ══════════════════ ESTADO ══════════════════ */
var S = null, seq = {at:1, it:1, cp:1};
var LS = "cecis_sistema_v2";

/* ══════════════════ CAPA DE API Y BASE DE DATOS DINÁMICA ══════════════════ */
var SES_KEY = "cecis_sesion";
var TEMA_KEY = "cecis_tema";
var PUBLICO = { configurar:false, minLongitud:10 };   // lo que se sabe antes de iniciar sesión
var SP = null;                                        // estado del panel del superadministrador
/* Cola de envíos: si el Wi-Fi se corta al enviar una comanda, se guarda en la tablet
   (localStorage) y se reenvía sola cuando vuelve la señal. Así no se pierde ningún pedido. */
var COLA_KEY = "cecis_cola_envios";
function leerCola(){ try{ return JSON.parse(localStorage.getItem(COLA_KEY) || "[]"); }catch(e){ return []; } }
function guardarCola(c){ try{ localStorage.setItem(COLA_KEY, JSON.stringify(c)); }catch(e){} }
var API = {
  token: null,
  red: false,       // true si la última petición falló por falta de conexión
  offline: false,
  _es: null,
  activo: false,
  isPostgres: false,
  _bloqueadoHasta: 0,
  _ultimoHash: "",
  bloquearSync(ms) {
    this._bloqueadoHasta = Date.now() + (ms || 700);
  },
  estaBloqueado() {
    return Date.now() < this._bloqueadoHasta;
  },
  async req(url, metodo, body) {
    try {
      var opt = { method: metodo || "GET", headers: { "X-Requested-With": "cecis" }, credentials: "same-origin" };
      if (body) {
        opt.headers["Content-Type"] = "application/json";
        opt.body = JSON.stringify(body);
      }
      var res = await fetch(url, opt);
      this.red = false;
      this.ultimoStatus = res.status;
      this.ultimoError = null;
      if (res.status === 401 && this.token && url.indexOf("/api/auth/") !== 0) {
        cerrarSesion("Tu sesión expiró. Vuelve a iniciar sesión.");
        return null;
      }
      if (!res.ok) {
        try { this.ultimoError = (await res.json()).error || null; } catch (e2) {}
        return null;
      }
      return await res.json();
    } catch (e) {
      this.red = true;
      this.ultimoStatus = 0;
      this.ultimoError = null;
      return null;
    }
  },
  /* ¿Vale la pena reintentar? Sí si no hubo red, si la sesión venció (se reintenta al volver a
     entrar) o si el servidor falló momentáneamente (por ejemplo, mientras Railway redespliega). */
  reintentable() {
    var st = this.ultimoStatus;
    return this.red || st === 401 || st === 408 || st === 429 || st >= 500;
  },
  marcarOffline(v) {
    if (this.offline === v) return;
    this.offline = v;
    if (V.user) render();
  },
  encolar(op) {
    var c = leerCola();
    op.cuando = Date.now();
    c.push(op);
    guardarCola(c);
    this.marcarOffline(true);
    if (V.user) render();
  },
  /* Ejecuta un envío pendiente: "ok" (llegó), "reintentar" (sin red o servidor caído:
     queda guardado) o "fallido" (el servidor lo rechazó: se avisa, no se borra en silencio). */
  async ejecutar(op) {
    op.intentos = (op.intentos || 0) + 1;
    if (op.tipo === "pedidoMesa") {
      // abrir la mesa devuelve la cuenta que ya tenga abierta, así que repetirlo no duplica nada
      var a = await this.req("/api/atenciones", "POST", { mesaId: op.mesaId, mozoId: op.mozoId, comensales: op.comensales, sede: op.sede });
      if (!a || !a.id) return this.resultadoFallo();
      op.tipo = "comanda"; op.atencionId = Number(a.id);
    }
    if (op.tipo === "comanda") {
      var r = await this.req("/api/atenciones/" + op.atencionId + "/comandas", "POST", { lineas: op.lineas, envioId: op.envioId });
      if (r) return "ok";
      if (this.ultimoStatus === 409 && op.mesaId && !op.reabierta) {
        // La cuenta se cerró mientras el pedido esperaba (p. ej. la mesa se liberó): se reabre la mesa
        op.tipo = "pedidoMesa"; op.reabierta = true; delete op.atencionId;
        return await this.ejecutar(op);
      }
      return this.resultadoFallo();
    }
    if (op.tipo === "mover") {
      var m = await this.req("/api/items/estado", "POST", { ids: op.ids, nuevoEstado: op.nuevo });
      if (m) return "ok";
      return this.reintentable() ? "reintentar" : "ok";   // si ya cambió de estado, no hay nada que reenviar
    }
    return "ok";
  },
  resultadoFallo() {
    if (this.reintentable()) return "reintentar";
    return "fallido";
  },
  async vaciarCola() {
    if (this._vaciando) return false;
    this._vaciando = true;
    try {
      var c = leerCola(), enviados = 0;
      while (c.length) {
        var res = await this.ejecutar(c[0]);
        if (res === "reintentar") {
          // Un servidor que falla una y otra vez (no la red) se da por perdido tras ~5 minutos
          if (!this.red && this.ultimoStatus >= 500 && c[0].intentos >= 30) res = "fallido";
          else { guardarCola(c); this.marcarOffline(this.red); if (V.user) render(); return false; }
        }
        var op = c.shift(); guardarCola(c);
        if (res === "fallido") {
          toast("⚠ Pedido NO enviado", (op.desc || "Un pedido") + " · " + (this.ultimoError || "el servidor lo rechazó") + ". Avísale a cocina o vuelve a tomarlo.", true);
        } else enviados++;
      }
      this.marcarOffline(false);
      if (enviados) toast("Conexión recuperada", enviados + " envío(s) guardados en la tablet ya llegaron al sistema");
      return true;
    } finally {
      this._vaciando = false;
    }
  },
  /* La sesión vive en una cookie HttpOnly; this.token solo indica que hay sesión. */
  async login(user, password) {
    var r = await this.req("/api/auth/login", "POST", { user: user, password: password });
    if (r && r.ok && r.user) this.token = "cookie";
    return r;
  },
  async canjear(user, codigo, password) {
    var r = await this.req("/api/auth/canjear", "POST", { user: user, codigo: codigo, password: password });
    if (r && r.ok && r.user) this.token = "cookie";
    return r;
  },
  async configurar(datos) {
    var r = await this.req("/api/setup", "POST", datos);
    if (r && r.ok && r.user) this.token = "cookie";
    return r;
  },
  async sesionActual() {
    var r = await this.req("/api/auth/sesion");
    if (r && r.ok && r.user) this.token = "cookie";
    return r;
  },
  olvidarSesion(avisarServidor) {
    if (avisarServidor !== false) this.req("/api/auth/salir", "POST");   // revoca la sesión en el servidor
    this.token = null;
    this._ultimoHash = "";
    if (this._es) { try { this._es.close(); } catch(e) {} this._es = null; }
  },
  async sincronizar(forzar) {
    if (!this.token) return;
    if (!forzar && this.estaBloqueado()) return;
    // Primero se envía lo que quedó guardado sin conexión; si no, el servidor lo pisaría
    // (si el servidor responde pero un envío sigue fallando, la pantalla igual se actualiza)
    if (esSuper()) return this.sincronizarSuper();
    if (leerCola().length && !(await this.vaciarCola()) && this.red) return;
    var data = await this.req("/api/estado");
    if (!data && this.red) { this.marcarOffline(true); return; }
    if (!forzar && this.estaBloqueado()) return;
    if (data && data.ok && data.s) {
      this.activo = true;
      this.marcarOffline(false);
      this.isPostgres = !!data.isPostgres;
      var hash = this.calcularHash(data.s);
      if (!forzar && hash === this._ultimoHash) {
        return; // Nada ha cambiado: evitar repintados y parpadeos
      }
      this._ultimoHash = hash;
      var antes = pendientesIds();
      S = data.s;
      if (V.tab === "comp" || V.tab === "rep") V.cpsClave = "";
      if (S.tema) aplicarTema(S.tema);
      if (S.sedes) actualizarSedes(S.sedes);
      avisarNotificacionesNuevas(antes);
      actualizarBadgeBd();
      render();
    }
  },
  async sincronizarSuper() {
    var data = await this.req("/api/super/estado");
    if (!data && this.red) { this.marcarOffline(true); return; }
    if (data && data.ok && data.s) {
      this.marcarOffline(false);
      this.isPostgres = !!data.s.sistema.postgres;
      var hash = JSON.stringify([data.s.cuentas, data.s.sesiones.length, data.s.auditoria.length && data.s.auditoria[0].id, data.s.tema, data.s.seguridad, data.s.sedes, data.s.operacion]);
      if (hash === this._ultimoHash) return;
      this._ultimoHash = hash;
      SP = data.s;
      aplicarTema(SP.tema);
      actualizarSedes(SP.sedes);
      if (!el("modal").innerHTML) render();
    }
  },
  calcularHash(s) {
    if (!s) return "";
    var atStr = (s.atenciones || []).map(function(a){
      var its = [];
      (a.comandas || []).forEach(function(c){
        (c.items || []).forEach(function(i){
          its.push(i.id + ":" + i.estado + ":" + (i.precioDef ? i.precio : "x"));
        });
      });
      return a.id + ":" + a.estado + ":" + a.mesaId + "[" + its.join(",") + "]";
    }).join("|");
    var prodStr = (s.productos || []).map(function(p){
      return p.id + ":" + p.precio + ":" + p.estado + ":" + (p.vendidos || 0) + ":" + (p.img ? p.img.length + p.img.slice(-12) : "");
    }).join("|");
    var userStr = (s.usuarios || []).map(function(u){
      return u.id + ":" + u.user + ":" + u.rol + ":" + u.sede + ":" + u.activo;
    }).join("|");
    var cpCount = (s.comprobantes || []).length;
    var audLen = (s.auditoria || []).length;
    var audLast = audLen ? (s.auditoria[audLen - 1].id + ":" + s.auditoria[audLen - 1].cuando) : "0";
    var notStr = (s.notificaciones || []).map(function(n){ return n.id + ":" + n.estado; }).join(",");
    var cajaStr = Object.keys(s.jornada || {}).map(function(k){ var j = s.jornada[k]; return k + ":" + j.id + ":" + j.abierta; }).join(",") +
      "#" + (s.cierres || []).length;
    var insStr = (s.insumos || []).map(function(i){ return i.id + ":" + i.minimo + ":" + JSON.stringify(i.stock); }).join("|") +
      "#" + JSON.stringify(s.recetas || {}).length + "#" + ((s.movInsumos || [])[0] || {}).id;
    userStr += "#" + (s.usuarios || []).map(function(u){ return (u.estadoCuenta||"") + (u.codigoExpira||""); }).join(",") +
      "#" + JSON.stringify(s.tema || {}) + JSON.stringify(s.sedes || []);
    return atStr + "||" + prodStr + "||" + userStr + "||" + cpCount + "||" + audLen + ":" + audLast + "||" + notStr + "||" + cajaStr + "||" + insStr;
  },
  async abrirAtencion(mesaId, mozoId, comensales, nombreRef, sede) {
    this.bloquearSync(900);
    this._ultimoHash = this.calcularHash(S);
    return await this.req("/api/atenciones", "POST", {
      mesaId: mesaId, mozoId: mozoId, comensales: comensales, nombreRef: nombreRef, sede: sede
    });
  },
  async agregarComanda(atencionId, lineas, usuarioId, extra) {
    extra = extra || {};
    this.bloquearSync(900);
    this._ultimoHash = this.calcularHash(S);
    var r = await this.req("/api/atenciones/" + atencionId + "/comandas", "POST", {
      lineas: lineas, usuarioId: usuarioId, envioId: extra.envioId
    });
    if (r) return r;
    var reabrir = this.ultimoStatus === 409 && extra.mesaId;
    if (this.reintentable() || reabrir) {
      this.encolar(reabrir
        ? { tipo: "pedidoMesa", mesaId: extra.mesaId, mozoId: usuarioId, comensales: extra.comensales, sede: extra.sede, lineas: lineas, envioId: extra.envioId, desc: extra.desc, reabierta: true }
        : { tipo: "comanda", atencionId: atencionId, lineas: lineas, envioId: extra.envioId, mesaId: extra.mesaId, comensales: extra.comensales, sede: extra.sede, desc: extra.desc });
      if (reabrir) this.vaciarCola();
      return { ok: true, enCola: !reabrir || this.red };
    }
    return null;
  },
  async moverItems(ids, nuevoEstado) {
    this.bloquearSync(900);
    this._ultimoHash = this.calcularHash(S);
    var r = await this.req("/api/items/estado", "POST", { ids: ids, nuevoEstado: nuevoEstado });
    if (!r && this.reintentable()) { this.encolar({ tipo: "mover", ids: ids, nuevo: nuevoEstado }); return { ok: true, enCola: true }; }
    return r;
  },
  async estadoProducto(id, estado) {
    this.bloquearSync(600);
    return await this.req("/api/productos/" + id + "/estado", "POST", { estado: estado });
  },
  async anularItem(id, motivo, usuario) {
    this.bloquearSync(900);
    this._ultimoHash = this.calcularHash(S);
    return await this.req("/api/items/anular", "POST", { id: id, motivo: motivo, usuario: usuario });
  },
  async cancelarItems(ids, motivo) {
    this.bloquearSync(900);
    return await this.req("/api/items/cancelar", "POST", { ids: ids, motivo: motivo });
  },
  async resolverNotificacion(id, accion) {
    this.bloquearSync(600);
    return await this.req("/api/notificaciones/" + id + "/resolver", "POST", { accion: accion });
  },
  async asignarPrecios(precios, usuario) {
    this.bloquearSync(900);
    this._ultimoHash = this.calcularHash(S);
    return await this.req("/api/items/precios", "POST", { precios: precios, usuario: usuario });
  },
  async emitirComprobante(atencionId, tipo, cliente, pagos, usuarioId) {
    this.bloquearSync(900);
    this._ultimoHash = this.calcularHash(S);
    return await this.req("/api/comprobantes", "POST", {
      atencionId: atencionId, tipo: tipo, cliente: cliente, pagos: pagos, usuarioId: usuarioId
    });
  },
  async cerrarCaja(sede, contado, observacion) {
    this.bloquearSync(900);
    return await this.req("/api/caja/cerrar", "POST", { sede: sede, contado: contado, observacion: observacion });
  },
  async abrirCaja(sede, inicial) {
    this.bloquearSync(900);
    return await this.req("/api/caja/abrir", "POST", { sede: sede, inicial: inicial });
  },
  async guardarInsumo(data) {
    this.bloquearSync(800);
    return await this.req("/api/insumos", "POST", data);
  },
  async moverInsumo(id, sede, tipo, cantidad, detalle) {
    this.bloquearSync(800);
    return await this.req("/api/insumos/" + id + "/movimiento", "POST", { sede: sede, tipo: tipo, cantidad: cantidad, detalle: detalle });
  },
  async guardarReceta(productoId, lineas) {
    this.bloquearSync(800);
    return await this.req("/api/recetas/" + productoId, "POST", { lineas: lineas });
  },
  async buscarAuditoria(desde, hasta, q) {
    return await this.req("/api/auditoria?desde=" + desde + "&hasta=" + hasta + (q ? "&q=" + encodeURIComponent(q) : ""));
  },
  async auditar(accion, detalle, usuario) {
    this.bloquearSync(600);
    return await this.req("/api/auditoria", "POST", { accion: accion, detalle: detalle, usuario: usuario });
  },
  async guardarProducto(p) {
    this.bloquearSync(800);
    return await this.req("/api/productos", "POST", p);
  },
  async eliminarProducto(id) {
    this.bloquearSync(800);
    return await this.req("/api/productos/" + id, "DELETE");
  },
  async guardarUsuario(data) {
    this.bloquearSync(800);
    return await this.req("/api/usuarios", "POST", data);
  },
  async restablecerAcceso(id) {
    this.bloquearSync(800);
    return await this.req("/api/usuarios/" + id + "/restablecer", "POST", {});
  },
  async cambiarMiPassword(actual, nueva) {
    return await this.req("/api/auth/cambiar", "POST", { actual: actual, nueva: nueva });
  },
  async super(ruta, body) {
    this.bloquearSync(600);
    return await this.req("/api/super/" + ruta, "POST", body || {});
  },
  async reset() {
    this.bloquearSync(800);
    return await this.req("/api/reset", "POST");
  },
  iniciarSSE() {
    if (typeof EventSource === "undefined" || !this.token || this._es) return;
    try {
      var self = this;
      var es = new EventSource("/api/events");   // la cookie de sesión viaja sola (mismo origen)
      this._es = es;
      es.onerror = function() {
        // Si el navegador cerró el canal (corte de red o reinicio del servidor), se reabre solo
        if (es.readyState === 2) {
          self._es = null;
          setTimeout(function(){ self.iniciarSSE(); }, 5000);
        }
      };
      es.onmessage = function() {
        if (!self.estaBloqueado()) self.sincronizar(false);
      };
      var evts = ["comanda_agregada", "items_actualizados", "atencion_abierta", "comprobante_emitido", "producto_actualizado", "producto_eliminado", "usuario_actualizado", "usuario_eliminado", "base_reiniciada", "precios_asignados", "auditoria_registrada", "notificacion", "item_anulado", "caja_actualizada", "insumos_actualizados", "tema_actualizado", "sede_actualizada"];
      evts.forEach(function(ev) {
        es.addEventListener(ev, function() {
          if (!self.estaBloqueado()) {
            setTimeout(function(){ self.sincronizar(false); }, 250);
          }
        });
      });
    } catch(e) {}
  }
};

function actualizarBadgeBd(){
  var d = el("demo");
  if(!d) return;
  var b = el("dbBadge");
  if(!b){
    b = document.createElement("span");
    b.id = "dbBadge";
    d.insertBefore(b, d.firstChild);
  }
  b.className = "badge " + (API.isPostgres ? "b-listo" : "b-prep");
  b.textContent = API.isPostgres ? "Conectado" : "Motor Dinámico";
  b.style.marginRight = "8px";
  b.title = API.isPostgres ? "Conectado a la base de datos (PostgreSQL)" : "Modo local reactivo";
}

function nuevoEstado(){
  seq = {at:1, it:1, cp:1};
  return {
    mesas: mesasIniciales(),
    cats: CATS.map(function(c){ return Object.assign({}, c); }),
    productos: PRODUCTOS.map(function(p){ return Object.assign({}, p, {estado:"ACTIVO"}); }),
    atenciones: [],
    comprobantes: [],
    jornada: {1:{abierta:true, inicial:200, desde:Date.now()}, 2:{abierta:true, inicial:150, desde:Date.now()}},
    correl: {1:147, 2:62},
    notificaciones: [],
    auditoria: []
  };
}

function guardar(){
  try{ localStorage.setItem(LS, JSON.stringify({s:S, seq:seq})); }catch(e){}
}
function cargar(){
  try{
    var raw = localStorage.getItem(LS);
    if(raw){ var o=JSON.parse(raw); if(o && o.s && o.s.mesas){ S=o.s; seq=o.seq||seq; return true; } }
  }catch(e){}
  return false;
}

/* datos de prueba: tres mesas con historia, para que se vea vivo */
function sembrar(){
  S = nuevoEstado();
  var t = Date.now();
  // Mesa 4 — dos rondas, un ítem listo esperando al mozo
  var a1 = abrirAtencion(mesaPorNum(1,4).id, 3, 4, t-42*60000);
  agregarComanda(a1, [
    {pid:1, cant:2, obs:"uno sin mucha sal"},
    {pid:2, cant:1},
    {pid:14, cant:2}
  ], 3, t-40*60000);
  a1.comandas[0].items.forEach(function(it){
    if(it.est==="BARRA"){ it.estado="ENTREGADO"; it.entregadoEn=t-36*60000; }
    else if(it.productoId===2){ it.estado="ENTREGADO"; it.entregadoEn=t-25*60000; }
    else { it.estado="LISTO"; it.listoEn=t-3*60000; }
  });
  agregarComanda(a1, [{pid:6, cant:1}], 3, t-9*60000);
  a1.comandas[1].items[0].estado="EN_PREPARACION"; a1.comandas[1].items[0].iniciadoEn=t-6*60000;

  // Mesa 7 — pedido fuera de carta esperando precio
  var a2 = abrirAtencion(mesaPorNum(1,7).id, 4, 2, t-18*60000);
  agregarComanda(a2, [{pid:5, cant:1}, {libre:"Rachi con mollejitas", cant:1}], 4, t-16*60000);

  // Mesa 11 — recién abierta, todo pendiente
  var a3 = abrirAtencion(mesaPorNum(1,11).id, 3, 6, t-7*60000);
  agregarComanda(a3, [{pid:12, cant:1}, {pid:15, cant:1}], 3, t-6*60000);

  // Para llevar
  var a4 = abrirAtencion(null, 4, null, t-12*60000, "José");
  agregarComanda(a4, [{pid:10, cant:1}], 4, t-11*60000);
  a4.comandas[0].items[0].estado="EN_PREPARACION"; a4.comandas[0].items[0].iniciadoEn=t-8*60000;

  // Sede 2 — una mesa abierta
  var a5 = abrirAtencion(mesaPorNum(2,3).id, 7, 3, t-22*60000);
  agregarComanda(a5, [{pid:11, cant:2}, {pid:16, cant:3}], 7, t-20*60000);
  a5.comandas[0].items.forEach(function(it){ if(it.est==="BARRA"){ it.estado="ENTREGADO"; } });

  // Dos ventas ya cobradas hoy, para que el dashboard tenga números
  ventaHistorica(1, [[1,2],[2,1],[14,2]], t-140*60000, "Efectivo");
  ventaHistorica(1, [[6,1],[5,1],[16,2]], t-95*60000, "Yape");
  ventaHistorica(1, [[12,1],[14,4]], t-70*60000, "Efectivo");
  ventaHistorica(2, [[10,2],[15,1]], t-110*60000, "Efectivo");

  // historial de días anteriores, para poder probar el filtro por fechas
  var D = 86400000;
  var pasadas = [
    [1, 1, [[1,3],[2,2],[14,4]], "Efectivo"], [1, 1, [[6,2],[16,3]], "Yape"],
    [1, 2, [[12,1],[1,2],[15,1]], "Efectivo"], [1, 2, [[11,1],[5,1]], "Tarjeta"],
    [1, 3, [[13,1],[14,6]], "Efectivo"], [1, 4, [[10,2],[16,4]], "Plin"],
    [1, 5, [[1,4],[3,2],[15,2]], "Efectivo"], [1, 6, [[7,2],[8,1],[14,3]], "Yape"],
    [1, 9, [[12,1],[6,1]], "Efectivo"], [1, 12, [[1,2],[9,1],[16,2]], "Transferencia"],
    [1, 16, [[11,2],[14,2]], "Efectivo"], [1, 21, [[13,1],[5,2]], "Yape"],
    [2, 1, [[10,1],[14,2]], "Efectivo"], [2, 3, [[1,2],[15,1]], "Yape"],
    [2, 7, [[11,1],[16,2]], "Efectivo"], [2, 14, [[12,1],[2,1]], "Tarjeta"]
  ];
  pasadas.forEach(function(p){
    var cuando = t - p[1]*D - Math.floor(Math.random()*4)*3600000;
    ventaHistorica(p[0], p[2], cuando, p[3]);
  });
  guardar();
}

function ventaHistorica(sede, lineas, cuando, metodo){
  var deSede = S.mesas.filter(function(m){return m.sede===sede;});
  var mesa = deSede[Math.floor(Math.random()*deSede.length)];
  var a = abrirAtencion(mesa.id, sede===1?3:7, 2, cuando);
  a.sede = sede;
  var items = lineas.map(function(l){ return {pid:l[0], cant:l[1]}; });
  agregarComanda(a, items, sede===1?3:7, cuando);
  a.comandas[0].items.forEach(function(it){ it.estado="ENTREGADO"; it.entregadoEn=cuando+900000; });
  emitirComprobante(a, "BOLETA", null, [{metodo:metodo, monto:totalAtencion(a)}], cuando+1200000);
}

/* ══════════════════ LÓGICA ══════════════════ */
function mesaPorNum(sede,num){ return S.mesas.filter(function(m){return Number(m.sede)===Number(sede) && Number(m.num)===Number(num);})[0]; }
function prod(id){ return S.productos.filter(function(p){return Number(p.id)===Number(id);})[0]; }
function usuario(id){
  var lista = (S && S.usuarios && S.usuarios.length) ? S.usuarios : USUARIOS;
  return lista.filter(function(u){return Number(u.id)===Number(id);})[0] || {id:Number(id), nombre:"—", rol:"MOZO", sede:1};
}
function sedeDe(id){
  return SEDES.filter(function(s){return Number(s.id)===Number(id);})[0] || SEDES[0];
}

function abrirAtencion(mesaId, mozoId, comensales, cuando, nombreRef){
  var mesa = mesaId ? S.mesas.filter(function(m){return Number(m.id)===Number(mesaId);})[0] : null;
  var a = {
    // id temporal negativo: nunca choca con los ids reales del servidor (se reemplaza al confirmar)
    id: -(seq.at++), sede: mesa ? Number(mesa.sede) : (usuario(mozoId).sede || 1),
    mesaId: mesaId ? Number(mesaId) : null, nombreRef: nombreRef||null, mozoId: mozoId ? Number(mozoId) : null,
    comensales: comensales ? Number(comensales) : 2, estado:"ABIERTA", abiertaEn: cuando||Date.now(),
    cerradaEn:null, comandas: []
  };
  S.atenciones.push(a);
  return a;
}
function atencionDeMesa(mesaId){
  return S.atenciones.filter(function(a){
    return Number(a.mesaId)===Number(mesaId) && (a.estado==="ABIERTA"||a.estado==="POR_COBRAR") && !vencidaSinPedido(a);
  })[0];
}
/* La atención que el mozo tiene en pantalla. V.mesaId es SIEMPRE el id de la atención y
   V.mesaRef el id de la mesa (null en pedidos para llevar). Ver una mesa no la ocupa. */
function atencionActual(){
  if(V.mesaId){
    var a = S.atenciones.filter(function(x){ return Number(x.id)===Number(V.mesaId) && (x.estado==="ABIERTA"||x.estado==="POR_COBRAR") && !vencidaSinPedido(x); })[0];
    if(a && (!V.mesaRef || Number(a.mesaId)===Number(V.mesaRef))) return a;
  }
  if(V.mesaRef) return atencionDeMesa(V.mesaRef) || null;
  return null;
}
/* Abre la atención de una mesa (al enviar el primer pedido o al ocuparla a mano). */
function crearAtencionMesa(mid){
  var m = S.mesas.filter(function(x){return Number(x.id)===Number(mid);})[0];
  var cap = m ? m.cap : 4;
  var at = abrirAtencion(mid, V.user.id, cap);
  var local = at.id;
  V.mesaId = at.id;
  at._listo = API.abrirAtencion(mid, V.user.id, cap, null, V.sede).then(function(res){
    if(res && res.id){
      at.id = Number(res.id);
      if(Number(V.mesaId)===Number(local)) V.mesaId = at.id;
    } else {
      at._guardable = API.reintentable();   // sin red o servidor caído: el pedido se guarda en la tablet
    }
    return res;
  });
  return at;
}
function agregarComanda(at, lineas, usuarioId, cuando){
  var c = {n: at.comandas.length+1, usuarioId: Number(usuarioId), creadaEn: cuando||Date.now(), items:[]};
  lineas.forEach(function(l){
    var p = l.pid ? prod(l.pid) : null;
    var it = {
      id: seq.it++, productoId: p?Number(p.id):null, libre: l.libre||null,
      nombre: p?p.nombre:l.libre, precio: p?Number(p.precio):(l.precio||null), precioDef: !!p || !!l.precio,
      cant: Number(l.cant)||1, obs: l.obs||null, est: p?p.est:"PARRILLA",
      estado: D.estadoInicialItem(p ? p.est : "PARRILLA"),
      creadoEn: cuando||Date.now(), listoEn:(p&&p.est==="BARRA")?(cuando||Date.now()):null,
      iniciadoEn:null, entregadoEn:null, minObj: p?Number(p.min):15
    };
    c.items.push(it);
  });
  at.comandas.push(c);
  return c;
}
function itemsDe(at){
  var r=[]; at.comandas.forEach(function(c){ c.items.forEach(function(i){ r.push(i); }); }); return r;
}
function totalAtencion(at){ return D.totalLineas(itemsDe(at)); }
function sinPrecio(at){ return itemsDe(at).filter(function(i){return !i.precioDef && i.estado!=="ANULADO";}); }
function sinEntregar(at){
  return itemsDe(at).filter(function(i){ return i.estado!=="ENTREGADO" && i.estado!=="ANULADO"; });
}
function abiertasDe(sede){
  return S.atenciones.filter(function(a){ return Number(a.sede)===Number(sede) && (a.estado==="ABIERTA"||a.estado==="POR_COBRAR"); });
}
function colaCocina(sede){
  var r=[];
  abiertasDe(sede).forEach(function(a){
    a.comandas.forEach(function(c){
      var its = c.items.filter(function(i){ return (i.estado==="PENDIENTE"||i.estado==="EN_PREPARACION") && i.est!=="BARRA"; });
      if(its.length) r.push({at:a, com:c, items:its});
    });
  });
  r.sort(function(x,y){ return x.com.creadaEn - y.com.creadaEn; });
  return r;
}
/* Lo que ve la pantalla de cocina: lo pendiente, lo que está en preparación y lo LISTO
   (hasta que cocina lo cierra con "Listo y cerrar" porque ya fue recogido). Las bebidas no van a cocina. */
function colaKds(sede){
  var r=[];
  abiertasDe(sede).forEach(function(a){
    a.comandas.forEach(function(c){
      var its = c.items.filter(function(i){
        return (i.estado==="PENDIENTE"||i.estado==="EN_PREPARACION"||i.estado==="LISTO") && i.est!=="BARRA";
      });
      if(its.length) r.push({at:a, com:c, items:its});
    });
  });
  r.sort(function(x,y){ return x.com.creadaEn - y.com.creadaEn; });
  return r;
}
function listosDe(sede){
  var r=[];
  abiertasDe(sede).forEach(function(a){
    a.comandas.forEach(function(c){
      c.items.forEach(function(i){ if(i.estado==="LISTO") r.push({at:a, com:c, it:i}); });
    });
  });
  return r;
}
/* ── Colores por mozo: cada mozo tiene su color; para el propio mozo, lo suyo es verde ── */
var COLORES_MOZO = ["#2C5C8A","#7B3FA0","#C2571A","#0E7C86","#A0306B","#5B6B1E","#8A5A2C"];
function mozoDe(at, com){ return (com && com.usuarioId) ? Number(com.usuarioId) : Number(at.mozoId); }
function esMio(idMozo){ return !!V.user && Number(idMozo)===Number(V.user.id); }
function colorMozo(id){
  if(V.user && V.user.rol==="MOZO" && esMio(id)) return "var(--verde)";
  var lista = ((S && S.usuarios && S.usuarios.length) ? S.usuarios : USUARIOS)
    .map(function(u){ return Number(u.id); }).sort(function(x,y){ return x-y; });
  var k = lista.indexOf(Number(id));
  if(k<0) k = Math.abs(Number(id)||0);
  return COLORES_MOZO[k % COLORES_MOZO.length];
}
function chipMozo(id){
  var tu = V.user && V.user.rol==="MOZO" && esMio(id);
  return '<span class="chip-mozo" style="--c:'+colorMozo(id)+'">'+(tu ? "Tú" : esc(usuario(id).nombre))+'</span>';
}
function destino(at){
  if(!at) return "—";
  if(at.mesaId){
    var m=S.mesas.filter(function(x){return Number(x.id)===Number(at.mesaId);})[0];
    return m ? "Mesa "+pad(m.num) : "Mesa "+at.mesaId;
  }
  return "Llevar · "+(at.nombreRef || "Sin nombre");
}
function emitirComprobante(at, tipo, cliente, pagos, cuando){
  var sede = sedeDe(at.sede);
  var sedeNum = Number(at.sede);
  S.correl[sedeNum] = D.siguienteCorrelativo(S.correl[sedeNum]||0);
  var total = totalAtencion(at);
  var des = D.desglosarIGV(total);
  var base = des.base;
  var cp = {
    id: seq.cp++, sede: sedeNum, atencionId: at.id, tipo: tipo,
    serie: tipo==="FACTURA" ? sede.serie.replace("B","F") : sede.serie,
    numero: S.correl[sedeNum], cliente: cliente||null,
    base: des.base, igv: des.igv, total: des.total,
    pagos: pagos, emitidoEn: cuando||Date.now(),
    lineas: itemsDe(at).filter(function(i){return i.estado!=="ANULADO";}).map(function(i){
      return {nombre:i.nombre, cant:i.cant, precio:i.precio||0, importe:(i.precio||0)*i.cant};
    })
  };
  S.comprobantes.push(cp);
  at.estado = "CERRADA"; at.cerradaEn = cp.emitidoEn;
  return cp;
}
function auditar(accion, detalle){
  var u = V.user ? (V.user.nombre || V.user.user) : "Sistema";
  var entrada = {
    id: Date.now(),
    usuario: u,
    accion: accion,
    detalle: detalle,
    cuando: Date.now()
  };
  S.auditoria.push(entrada);
  API.auditar(accion, detalle, u).then(function(res){
    if (res && res.auditoria && res.auditoria.id) {
      entrada.id = Number(res.auditoria.id);
      entrada.cuando = Number(res.auditoria.cuando);
    }
  }).catch(function(e){
    console.warn("Fallo guardando auditoria en servidor:", e);
  });
}

/* ══════════════════ UTILIDADES ══════════════════ */
function pad(n){ return (n<10?"0":"")+n; }
var D = (typeof Dominio !== "undefined") ? Dominio : null;
function sol(n){ return D ? D.sol(n) : "S/ " + (Math.round(n*100)/100).toFixed(2); }
var FMT_LIMA = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Lima", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
function partesLima(ts){ var o={}; FMT_LIMA.formatToParts(new Date(ts)).forEach(function(x){ o[x.type]=x.value; }); if(o.hour==="24") o.hour="00"; return o; }
function hora(ts){ var x=partesLima(ts); return x.hour+":"+x.minute; }
function mins(ts){ return Math.max(0, Math.round((Date.now()-ts)/60000)); }
/* Única regla de tiempo: una mesa ocupada SIN pedidos se libera sola a los 20 minutos
   (lo aplica el servidor). Una mesa con pedidos solo se libera al cobrar. */
var MESA_SIN_PEDIDO_MIN = 20;
function tienePedidos(at){ return itemsDe(at).some(function(i){ return i.estado!=="ANULADO"; }); }
function ultimaActividad(at){
  var t = at.abiertaEn || 0;
  (at.comandas||[]).forEach(function(c){
    t = Math.max(t, c.creadaEn || 0);
    (c.items||[]).forEach(function(i){ t = Math.max(t, i.anuladoEn || 0); });
  });
  return t;
}
function restanteSinPedido(at){
  // Minutos que faltan, redondeados hacia arriba: nunca muestra "0 min" mientras siga ocupada
  return Math.max(0, Math.ceil((MESA_SIN_PEDIDO_MIN*60000 - (Date.now() - ultimaActividad(at))) / 60000));
}
/* Misma regla que el servidor: una mesa sin pedidos se libera a los 20 minutos. El mozo la ve
   libre en ese mismo momento, sin esperar a la siguiente sincronización. */
function vencidaSinPedido(at){
  return !!at && !!at.mesaId && at.estado==="ABIERTA" && !tienePedidos(at) &&
    (Date.now() - ultimaActividad(at)) >= MESA_SIN_PEDIDO_MIN*60000;
}

/* Notificaciones para administración */
function notifsDe(sede){ return (S.notificaciones||[]).filter(function(n){ return Number(n.sede)===Number(sede); }); }
function notifPendientes(sede){ return notifsDe(sede).filter(function(n){ return n.estado==="PENDIENTE"; }); }
function cancelacionPendiente(itemId){
  return (S.notificaciones||[]).some(function(n){
    return n.tipo==="CANCELACION" && n.estado==="PENDIENTE" && (n.itemIds||[]).indexOf(Number(itemId))>=0;
  });
}
function esAdministracion(){ return V.user && (V.user.rol==="ADMIN" || V.user.rol==="CAJA"); }
function pendientesIds(){
  if(!S || !V.user) return null;
  return notifPendientes(V.sede).map(function(n){ return n.id; });
}
function avisarNotificacionesNuevas(antes){
  if(!antes || !esAdministracion()) return;
  notifPendientes(V.sede).forEach(function(n){
    if(antes.indexOf(n.id)<0){
      toast(n.tipo==="CANCELACION" ? "🔔 Solicitud de cancelación" : "🔔 Pedido cancelado", n.detalle, n.tipo==="CANCELACION");
    }
  });
}
function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
function el(id){ return document.getElementById(id); }
function fechaISO(ts){ var x=partesLima(ts); return x.year+"-"+x.month+"-"+x.day; }
function fechaDia(ts){ var x=partesLima(ts); return x.day+"/"+x.month+"/"+x.year; }
function hoyISO(){ return fechaISO(Date.now()); }
function menosDias(n){ return fechaISO(Date.now()-n*86400000); }
function leerFiltros(){
  var g=function(id){ var e=el(id); return e?e.value:""; };
  V.filtros = {desde:g("fDesde"), hasta:g("fHasta"), q:g("fQ"), metodo:g("fMetodo")};
}
function rangoRapido(id){
  if(id==="rHoy") V.filtros.desde = V.filtros.hasta = hoyISO();
  if(id==="r7"){ V.filtros.desde = menosDias(6); V.filtros.hasta = hoyISO(); }
  if(id==="r30"){ V.filtros.desde = menosDias(29); V.filtros.hasta = hoyISO(); }
  V.filtros.q=""; V.filtros.metodo="";
}
function filtrar(cps){
  var f = V.filtros, q = (f.q||"").trim().toLowerCase();
  return cps.filter(function(c){
    var d = fechaISO(c.emitidoEn);
    if(f.desde && d < f.desde) return false;
    if(f.hasta && d > f.hasta) return false;
    if(f.metodo && !c.pagos.some(function(p){return p.metodo===f.metodo;})) return false;
    if(q){
      var texto = [c.serie+"-"+String(c.numero).padStart(6,"0"), c.tipo, c.pedido||"", c.mozo||"",
        c.cliente? c.cliente.nombre : "", c.cliente? c.cliente.num : "",
        c.destino||"", c.total.toFixed(2),
        c.lineas.map(function(l){return l.nombre;}).join(" ")].join(" ").toLowerCase();
      if(texto.indexOf(q) < 0) return false;
    }
    return true;
  });
}
function barraFiltros(){
  var f = V.filtros;
  return '<div class="card" style="margin-bottom:16px"><div class="lbl">Buscar una venta</div>'+
    '<div class="filtros">'+
    '<div><label>Desde</label><input type="date" id="fDesde" value="'+esc(rangoFiltros().desde)+'" max="'+hoyISO()+'"></div>'+
    '<div><label>Hasta</label><input type="date" id="fHasta" value="'+esc(rangoFiltros().hasta)+'" max="'+hoyISO()+'"></div>'+
    '<div style="flex:1.6; min-width:190px"><label>Número, cliente, mesa o producto</label>'+
      '<input type="search" id="fQ" value="'+esc(f.q)+'" placeholder="Ej. B001-000148, SP-261124-0007, Mesa 04, rachi"></div>'+
    '<div><label>Método de pago</label><select id="fMetodo"><option value="">Todos</option>'+
      METODOS.map(function(m){return '<option'+(f.metodo===m?" selected":"")+'>'+m+'</option>';}).join("")+
    '</select></div>'+
    '</div><div class="split" style="margin-top:10px">'+
    '<button class="btn o sm" type="button" id="rHoy">Hoy</button>'+
    '<button class="btn o sm" type="button" id="r7">Últimos 7 días</button>'+
    '<button class="btn o sm" type="button" id="r30">Últimos 30 días</button>'+
    '<button class="btn o sm" type="button" id="fLimpiar">Limpiar</button></div></div>';
}
function toast(titulo, msg, rojo){
  var d=document.createElement("div");
  d.className="toast"+(rojo?" rojo":"");
  d.innerHTML="<b>"+esc(titulo)+"</b>"+esc(msg);
  el("toasts").appendChild(d);
  setTimeout(function(){ d.style.transition="opacity .4s"; d.style.opacity="0";
    setTimeout(function(){ d.remove(); },400); }, 4200);
}
var ESTADOS = {PENDIENTE:["b-pend","Pendiente"], EN_PREPARACION:["b-prep","En preparación"],
  LISTO:["b-listo","Listo"], ENTREGADO:["b-entr","Entregado"], ANULADO:["b-anul","Anulado"]};
function badge(e){ var x=ESTADOS[e]; return '<span class="badge '+x[0]+'">'+x[1]+'</span>'; }

/* ══════════════════ VISTA ══════════════════ */
var V = {user:null, acceso:"login", sede:1, vista:"salon", aud:{desde:"", hasta:"", q:"", clave:"", res:null, cargando:false, error:false}, kdsAgot:false, kdsIns:false, tab:"dash", mesaId:null, mesaRef:null, colaFiltro:"todos", cat:0, borrador:[], kdsModo:"pedido",
  tkAbierto:false, filtros:{desde:"", hasta:"", q:"", metodo:""}, qProd:"", verArchivados:false,
  cps:null, cpsClave:"", cpsCargando:false,
  ped:{desde:"", hasta:"", q:"", estado:"", mozo:"", sede:1, clave:"", res:null, cargando:false, error:""}};

function barraPrueba(){
  var d = el("demo"); if(d) d.classList.toggle("sin-sesion", !V.user);
}
function login(user){
  V.user = user;
  V.sede = Number(user.sede) || 1;
  V.vista = user.rol==="SUPERADMIN" ? "super" : user.rol==="COCINA" ? "cocina" : (user.rol==="MOZO" ? "salon" : "admin");
  V.tab = user.rol==="SUPERADMIN" ? "inicio" : "dash";
  var dw = el("demoWho"); if(dw) dw.textContent = user.nombre+" · "+user.rol+" · "+sedeDe(V.sede).nombre;
  render();
}
function salir(avisarServidor){
  API.olvidarSesion(avisarServidor);
  V.user=null; SP=null; V.acceso="login";
  var dw = el("demoWho"); if(dw) dw.textContent="sin sesión";
  render();
}

/* La animación de entrada de las tarjetas solo se ve al cambiar de pantalla. Cuando solo se
   actualizan los datos (otro mozo, cocina, la cuenta regresiva...) se redibuja sin animar;
   antes cada actualización la repetía y la pantalla parpadeaba. */
var ultimaPantalla = "";
function render(){
  var app = el("app");
  var pantalla = V.user ? [V.user.id, V.vista, V.tab, V.sede, V.vista==="mesa" ? (V.mesaRef||V.mesaId) : "", V.kdsModo].join("|") : "login";
  app.classList.toggle("sin-anim", pantalla === ultimaPantalla);
  ultimaPantalla = pantalla;
  barraPrueba();
  if(!V.user){ app.innerHTML = vAcceso(); enlazarAcceso(); return; }
  if(V.vista==="super"){ app.innerHTML = vSuper(); enlazar(); enlazarSuper(); return; }
  if(V.vista==="cocina"){ app.innerHTML = vCocina(); }
  else if(V.vista==="salon"){ app.innerHTML = vSalon(); }
  else if(V.vista==="mesa"){ app.innerHTML = vMesa(); }
  else { app.innerHTML = vAdmin(); }
  enlazar();
  guardar();
}

function cerrarSesion(motivo){
  if(!V.user) { API.olvidarSesion(false); return; }
  salir(false);
  if(motivo) toast("Sesión cerrada", motivo, true);
}

/* ── acceso: iniciar sesión, canjear código, olvido, configuración inicial ── */
function vAcceso(){
  if(PUBLICO.configurar) return vSetup();
  if(V.acceso==="codigo") return vCanje();
  if(V.acceso==="olvido") return vOlvido();
  return vLogin();
}
function enlazarAcceso(){
  if(PUBLICO.configurar) return enlazarSetup();
  var irA = function(v){ return function(e){ e.preventDefault(); V.acceso = v; render(); }; };
  document.querySelectorAll("[data-acceso]").forEach(function(a){ a.addEventListener("click", irA(a.dataset.acceso)); });
  if(V.acceso==="codigo") return enlazarCanje();
  if(V.acceso==="olvido") return;
  enlazarLogin();
}
function tarjetaAcceso(titulo, sub, cuerpo){
  return '<div class="login"><form class="login-card" id="fAcceso" autocomplete="on" novalidate>'+
    '<div class="login-logo"><img src="'+LOGO+'" alt="Cecis"></div>'+
    '<h1>'+esc(titulo)+'</h1>'+(sub.length > 40 ? '<p class="desc">'+sub+'</p>' : '<div class="sub">'+sub+'</div>')+cuerpo+'</form></div>';
}
function vLogin(){
  return tarjetaAcceso("Cecis", "Sistema de Punto de Venta",
    '<div class="fld"><label for="iUser">Usuario</label><input id="iUser" name="username" placeholder="Ingresa tu usuario" autocomplete="username" autocapitalize="off" spellcheck="false" required></div>'+
    '<div class="fld"><label for="iPass">Contraseña</label><input id="iPass" name="password" type="password" placeholder="Ingresa tu contraseña" autocomplete="current-password" required></div>'+
    '<button class="btn" type="submit" style="width:100%; margin-top:20px">Iniciar sesión</button>'+
    '<div class="err" id="errL" role="alert"></div>'+
    '<div class="acceso-links"><a href="#" data-acceso="codigo">Tengo un código de activación</a><a href="#" data-acceso="olvido">¿Olvidaste tu contraseña?</a></div>');
}
function enlazarLogin(){
  el("fAcceso").addEventListener("submit", async function(e){
    e.preventDefault();
    var us = el("iUser").value.trim().toLowerCase(), cl = el("iPass").value;
    if(!us || !cl){ el("errL").textContent = "Escribe tu usuario y tu contraseña."; return; }
    var btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    var apiRes = await API.login(us, cl);
    btn.disabled = false;
    if(apiRes && apiRes.ok && apiRes.user){
      return entrar(apiRes.user);
    }
    el("errL").textContent = API.ultimoStatus === 429 ? API.ultimoError :
      API.red ? "No hay conexión con el servidor." :
      "Usuario o contraseña incorrectos. Si fallaste varias veces, la cuenta se bloquea unos minutos.";
    el("iPass").value = ""; el("iPass").focus();
  });
}
async function entrar(user){
  login(user);
  await API.sincronizar(true);
  API.iniciarSSE();
}
function reglasClave(){
  return '<ul class="reglas" id="reglas">'+
    '<li data-r="len">Al menos '+PUBLICO.minLongitud+' caracteres</li>'+
    '<li data-r="mix">Letras y números</li>'+
    '<li data-r="usr">Que no contenga tu usuario</li>'+
    '<li data-r="igual">Las dos coinciden</li></ul>';
}
function revisarReglas(user, p1, p2){
  var ok = {
    len: p1.length >= PUBLICO.minLongitud,
    mix: /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(p1) && /[0-9]/.test(p1),
    usr: !user || user.length < 3 || p1.toLowerCase().indexOf(user.toLowerCase()) < 0,
    igual: p1.length > 0 && p1 === p2
  };
  document.querySelectorAll("#reglas li").forEach(function(li){ li.classList.toggle("ok", !!ok[li.dataset.r]); });
  return ok.len && ok.mix && ok.usr && ok.igual;
}
function formatearCodigo(input){
  input.addEventListener("input", function(){
    var v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    input.value = v.replace(/(.{4})(?=.)/g, "$1-");
  });
}
function vCanje(){
  return tarjetaAcceso("Activa tu cuenta", "Escribe el código que te dio tu administrador y elige tu contraseña. Solo tú la sabrás.",
    '<div class="fld"><label for="cUser">Usuario</label><input id="cUser" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required></div>'+
    '<div class="fld"><label for="cCod">Código de un solo uso</label><input id="cCod" class="codigo-in" placeholder="XXXX-XXXX-XXXX" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" inputmode="text" required></div>'+
    '<div class="fld"><label for="cP1">Contraseña nueva</label><input id="cP1" type="password" autocomplete="new-password" required></div>'+
    '<div class="fld"><label for="cP2">Repite la contraseña</label><input id="cP2" type="password" autocomplete="new-password" required></div>'+
    reglasClave()+
    '<button class="btn" type="submit" style="width:100%; margin-top:14px">Guardar y entrar</button>'+
    '<div class="err" id="errC" role="alert"></div>'+
    '<div class="acceso-links"><a href="#" data-acceso="login">← Volver a iniciar sesión</a></div>');
}
function enlazarCanje(){
  formatearCodigo(el("cCod"));
  var rev = function(){ revisarReglas(el("cUser").value.trim(), el("cP1").value, el("cP2").value); };
  ["cUser","cP1","cP2"].forEach(function(id){ el(id).addEventListener("input", rev); });
  el("fAcceso").addEventListener("submit", async function(e){
    e.preventDefault();
    var us = el("cUser").value.trim().toLowerCase(), cod = el("cCod").value, p1 = el("cP1").value, p2 = el("cP2").value;
    if(!us || cod.replace(/[^A-Z0-9]/gi,"").length !== 12){ el("errC").textContent = "Escribe tu usuario y los 12 caracteres del código."; return; }
    if(!revisarReglas(us, p1, p2)){ el("errC").textContent = "La contraseña aún no cumple todas las reglas."; return; }
    var btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    var r = await API.canjear(us, cod, p1);
    btn.disabled = false;
    if(r && r.ok && r.user){
      toast("Contraseña guardada", "Bienvenido, "+r.user.nombre+". Desde ahora entras con tu usuario y tu contraseña.");
      V.acceso = "login";
      return entrar(r.user);
    }
    el("errC").textContent = API.ultimoError || (API.red ? "No hay conexión con el servidor." : "No se pudo activar la cuenta.");
  });
}
function vOlvido(){
  return tarjetaAcceso("¿Olvidaste tu contraseña?", "Por seguridad nadie puede verla ni enviártela, ni siquiera el administrador.",
    '<ol class="pasos-olvido">'+
      '<li>Pide a tu administrador que pulse <b>«Restablecer acceso»</b> en tu cuenta.</li>'+
      '<li>Te dará un <b>código de un solo uso</b> (12 letras y números). Vence en unas horas.</li>'+
      '<li>Escríbelo aquí con tu usuario y elige una contraseña nueva.</li>'+
    '</ol>'+
    '<p class="desc" style="margin-top:6px">Si eres administrador, el código te lo da el superadministrador.</p>'+
    '<button class="btn" type="button" data-acceso="codigo" style="width:100%; margin-top:16px">Ya tengo mi código</button>'+
    '<div class="acceso-links"><a href="#" data-acceso="login">← Volver a iniciar sesión</a></div>');
}
function vSetup(){
  return tarjetaAcceso("Configuración inicial", "Crea la cuenta del superadministrador. Solo se hace una vez.",
    '<div class="fld"><label for="sTok">Código de instalación</label><input id="sTok" autocomplete="off" spellcheck="false" placeholder="Aparece en el registro (log) del servidor" required></div>'+
    '<div class="fld"><label for="sUser">Usuario</label><input id="sUser" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="Ej. jose.apestegui" required></div>'+
    '<div class="fld"><label for="sNom">Nombres</label><input id="sNom" autocomplete="given-name" required></div>'+
    '<div class="fld"><label for="sApe">Apellidos</label><input id="sApe" autocomplete="family-name"></div>'+
    '<div class="fld"><label for="cP1">Contraseña</label><input id="cP1" type="password" autocomplete="new-password" required></div>'+
    '<div class="fld"><label for="cP2">Repite la contraseña</label><input id="cP2" type="password" autocomplete="new-password" required></div>'+
    reglasClave()+
    '<button class="btn" type="submit" style="width:100%; margin-top:14px">Crear superadministrador</button>'+
    '<div class="err" id="errS" role="alert"></div>');
}
function enlazarSetup(){
  var min = Math.max(PUBLICO.minLongitud, 12);
  var li = document.querySelector('#reglas li[data-r="len"]'); if(li) li.textContent = "Al menos "+min+" caracteres";
  var minAnterior = PUBLICO.minLongitud;
  var rev = function(){ PUBLICO.minLongitud = min; var r = revisarReglas(el("sUser").value.trim(), el("cP1").value, el("cP2").value); PUBLICO.minLongitud = minAnterior; return r; };
  ["sUser","cP1","cP2"].forEach(function(id){ el(id).addEventListener("input", rev); });
  el("fAcceso").addEventListener("submit", async function(e){
    e.preventDefault();
    if(!rev()){ el("errS").textContent = "La contraseña aún no cumple todas las reglas."; return; }
    var btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    var r = await API.configurar({ token: el("sTok").value.trim(), user: el("sUser").value.trim().toLowerCase(),
      nombres: el("sNom").value.trim(), apellidos: el("sApe").value.trim(), password: el("cP1").value });
    btn.disabled = false;
    if(r && r.ok && r.user){
      PUBLICO.configurar = false;
      toast("Plataforma lista", "Ahora crea las cuentas de los administradores.");
      return entrar(r.user);
    }
    el("errS").textContent = API.ultimoError || "No se pudo completar la configuración.";
  });
}

/* ── cabecera ── */
function cabecera(extra){
  var u=V.user, multi = u.multi;
  var dbBadge = API.isPostgres ? '<span class="chip" style="border-color:var(--verde);color:var(--verde)" title="Conectado a la base de datos (PostgreSQL)"><i></i>Conectado</span>' : '';
  return '<div class="top">'+
    '<div class="marca"><img src="'+LOGO+'" alt=""><div><b>Cecis</b><span>'+esc(u.nombre)+' · '+u.rol+'</span></div></div>'+
    (multi ? '<div class="sede-sw" id="sedeSw">'+SEDES.map(function(s){
        return '<button type="button" data-sede="'+s.id+'" aria-pressed="'+(Number(V.sede)===Number(s.id))+'">'+esc(s.nombre)+'</button>';
      }).join("")+'</div>'
      : '<span class="chip"><i></i>'+esc(sedeDe(V.sede).nombre)+'</span>')+
    '<span class="sp"></span>'+ avisoConexion() + (extra||'') + ' ' + campana() + dbBadge +
    (u.rol==="ADMIN" ? '<button class="btn o sm" id="btnMiClave" type="button" title="Cambiar mi contraseña">Mi contraseña</button>' : '')+
    '<button class="btn o sm" id="btnSalir" type="button">Salir</button>'+
  '</div>';
}

function avisoConexion(){
  var n = leerCola().length;
  if(!API.offline && !n) return '';
  return '<span class="chip" style="border-color:var(--rojo); color:var(--rojo)" title="Los pedidos se guardan en la tablet y se envían solos al volver la señal">'+
    (API.offline ? '⚠ Sin conexión' : '⏳ Enviando')+(n ? ' · '+n+' guardado(s) en la tablet' : '')+'</span> ';
}
function campana(){
  if(!esAdministracion()) return '';
  var n = notifPendientes(V.sede).length;
  return '<button class="btn '+(n?'':'o ')+'sm" type="button" data-tab="notif" data-ir-admin="1" title="Notificaciones">🔔 '+n+'</button> ';
}

/* Cola de cocina en orden de llegada, para que el mozo vea en qué puesto va su pedido */
function vColaCocina(){
  // Mismos colores que los botones de cocina: rojo en espera → amarillo en preparación → verde listo
  var ESTADO_COLA = {
    ESPERA: {titulo:"En espera",      borde:"var(--ladrillo)", fondo:"#FBEDE8", texto:"var(--ladrillo)", vacio:"No hay pedidos esperando."},
    PREP:   {titulo:"En preparación", borde:"#E9B44C",          fondo:"#FDF5E1", texto:"#9A6410",         vacio:"Nada en la parrilla ahora."},
    LISTO:  {titulo:"Listo · recoger", borde:"var(--verde)",    fondo:"var(--verde-2)", texto:"var(--verde)", vacio:"Nada listo por recoger."}
  };
  function estadoDe(g){
    if(g.items.every(function(i){ return i.estado==="LISTO"; })) return "LISTO";
    if(g.items.some(function(i){ return i.estado==="EN_PREPARACION"; })) return "PREP";
    return g.items.some(function(i){ return i.estado==="PENDIENTE"; }) ? "ESPERA" : "LISTO";
  }
  var puesto = 0;
  var cola = colaKds(V.sede).map(function(g){
    var e = estadoDe(g);
    return {g:g, est:e, pos: e==="LISTO" ? null : ++puesto};   // el puesto cuenta solo lo que falta preparar
  });
  var enCola = cola.filter(function(x){ return x.est!=="LISTO"; }).length;
  var mios = cola.filter(function(x){ return esMio(mozoDe(x.g.at, x.g.com)); });
  var ver = V.colaFiltro==="mios" ? mios : cola;
  var h = '<div class="card sec"><div class="sec-h">'+
    '<span class="lbl">Cola de cocina</span>'+
    '<span class="cnt">'+enCola+' en cola</span>'+
    (mios.length ? '<span class="cnt" style="background:var(--verde-2); color:var(--verde)">'+mios.length+' tuyo(s)</span>' : '')+
    '<span class="sp"></span>'+
    '<div class="seg"><button type="button" data-cola="todos" aria-pressed="'+(V.colaFiltro!=="mios")+'">Todos</button>'+
    '<button type="button" data-cola="mios" aria-pressed="'+(V.colaFiltro==="mios")+'">Solo míos</button></div></div>';
  if(!cola.length){
    return h + '<div class="vacio-sec">Cocina al día: no hay pedidos en espera.</div></div>';
  }
  function columna(clave){
    var e = ESTADO_COLA[clave];
    var lista = ver.filter(function(x){ return x.est===clave; });
    var c = '<div class="cola-col"><h4 style="--c:'+e.borde+'; color:'+e.texto+'"><i></i>'+e.titulo+' · '+lista.length+'</h4><div class="cola-lista">';
    if(!lista.length) c += '<div class="vacio-sec">'+e.vacio+'</div>';
    lista.forEach(function(x){
      var mid = mozoDe(x.g.at, x.g.com), mio = esMio(mid);
      c += '<div class="ccard '+(mio?'mio':'otro')+'" style="--c:'+e.borde+'; --bg:'+e.fondo+'; --tx:'+e.texto+'">'+
        '<div class="pos">'+(x.pos ? x.pos+'<small>puesto</small>' : '✓<small>listo</small>')+'</div>'+
        '<div class="dst">'+esc(destino(x.g.at))+' <span class="muted" style="font-weight:400; font-size:12.5px">Ronda '+x.g.com.n+'</span> '+chipMozo(mid)+'</div>'+
        '<div class="tm">'+mins(x.g.com.creadaEn)+' min</div>'+
        '<div class="its">'+x.g.items.map(function(i){ return '<b>'+i.cant+'×</b> '+esc(i.nombre)+(i.obs?' <span class="muted">« '+esc(i.obs)+' »</span>':''); }).join(' · ')+'</div>'+
        '</div>';
    });
    return c + '</div></div>';
  }
  h += '<div class="cola-cols">'+columna("ESPERA")+columna("PREP")+columna("LISTO")+'</div>';
  return h + '</div>';
}

/* Lo que el mozo tiene que llevar: bebidas (no pasan por cocina) y platos listos en cocina */
function vPorRecoger(){
  var listos = listosDe(V.sede).sort(function(x,y){
    var mx = esMio(mozoDe(x.at,x.com)) ? 0 : 1, my = esMio(mozoDe(y.at,y.com)) ? 0 : 1;
    return mx-my || (x.it.listoEn||0)-(y.it.listoEn||0);
  });
  var bebidas = listos.filter(function(x){ return x.it.est==="BARRA"; });
  var comida = listos.filter(function(x){ return x.it.est!=="BARRA"; });
  function seccion(titulo, lista, accion, color){
    var mios = lista.filter(function(x){ return esMio(mozoDe(x.at,x.com)); }).length;
    var h = '<div class="card sec" style="border-left:4px solid '+color+'"><div class="sec-h">'+
      '<span class="lbl" style="color:'+color+'">'+titulo+'</span>'+
      '<span class="cnt">'+lista.length+'</span>'+
      (mios ? '<span class="cnt" style="background:var(--verde-2); color:var(--verde)">'+mios+' tuyo(s)</span>' : '')+
      '</div><div class="rec-grid">';
    lista.forEach(function(x){
      var mid = mozoDe(x.at, x.com), mio = esMio(mid);
      h += '<button type="button" class="rcard'+(mio?' mio':'')+'" style="--c:'+colorMozo(mid)+'" data-entregar="'+x.it.id+'"'+
        (mio ? '' : ' data-ajeno="'+esc(usuario(mid).nombre)+'"')+'>'+
        '<div class="rt"><b>'+esc(destino(x.at))+'</b><span>'+x.it.cant+'× '+esc(x.it.nombre)+
        (x.it.obs?' « '+esc(x.it.obs)+' »':'')+'</span><span style="margin-top:4px">'+chipMozo(mid)+'</span></div>'+
        '<span class="ac">'+accion+'</span></button>';
    });
    return h + '</div></div>';
  }
  var h = '';
  if(bebidas.length) h += seccion("🥤 Llevar bebidas", bebidas, "Llevada", "var(--azul)");
  if(comida.length) h += seccion("🍢 Listos en cocina · recoger", comida, "Entregar", "var(--verde)");
  return h;
}

/* ══════════════════ MOZO · SALÓN ══════════════════ */
function vSalon(){
  var sede = sedeDe(V.sede);
  var caja = cajaAbierta(V.sede);
  var h = cabecera(caja ? '<span class="chip"><i></i>Caja abierta</span>' : '<span class="chip" style="border-color:var(--rojo);color:var(--rojo)">Caja cerrada</span>');
  h += '<div class="pg">';
  h += '<h2 class="tit">Salón · '+esc(sede.nombre)+'</h2>';
  h += caja ? '<p class="sub">Toca una mesa para abrirla o seguir atendiéndola.</p>'
            : '<div class="aviso rojo"><b>La caja está cerrada.</b> No se pueden tomar pedidos hasta que el administrador la abra.</div>';

  h += vPorRecoger();
  h += vColaCocina();

  if(caja) h += '<div class="split mt" style="justify-content:flex-end">'+
       '<button class="btn d" id="btnLlevar" type="button">+ Pedido para llevar</button></div>';

  sede.zonas.forEach(function(z){
    var ms = S.mesas.filter(function(m){ return Number(m.sede)===Number(V.sede) && m.zona===z; });
    h += '<div class="zona-t">'+esc(z)+'</div><div class="g g-mesas">';
    ms.forEach(function(m){
      var at = atencionDeMesa(m.id);
      var cls="libre", est="Libre", meta="Toca para abrir";
      if(at){
        var sp = sinPrecio(at).length, lis = itemsDe(at).filter(function(i){return i.estado==="LISTO";}).length;
        cls = sp ? "alerta" : "ocupada";
        est = sp ? "⚠ Sin precio" : "Ocupada";
        meta = mins(at.abiertaEn)+" min · "+sol(totalAtencion(at));
        if(!tienePedidos(at)){
          est = "Sin pedido";
          meta = "⏱ Se libera en "+restanteSinPedido(at)+" min si no piden";
        }
        if(lis) meta += "<br>🔔 "+lis+" listo(s)";
        var mz = usuario(at.mozoId); if(mz) meta += "<br>"+esc(mz.nombre);
      }
      h += '<button class="mesa '+cls+'" data-mesa="'+m.id+'" type="button">'+
           '<div class="num">'+pad(m.num)+'</div><div class="est">'+est+'</div>'+
           '<div class="meta">'+meta+'</div></button>';
    });
    h += '</div>';
  });

  var llevar = abiertasDe(V.sede).filter(function(a){ return !a.mesaId; });
  if(llevar.length){
    h += '<div class="zona-t">Para llevar</div><div class="g g-mesas">';
    llevar.forEach(function(a){
      h += '<button class="mesa ocupada" data-at="'+a.id+'" type="button">'+
        '<div class="num" style="font-size:19px">'+esc(a.nombreRef)+'</div>'+
        '<div class="est">Para llevar</div><div class="meta">'+mins(a.abiertaEn)+' min · '+sol(totalAtencion(a))+'</div></button>';
    });
    h += '</div>';
  }
  return h + '</div>';
}

/* ══════════════════ MOZO · TOMAR PEDIDO ══════════════════ */
function vMesa(){
  var at = atencionActual(), mesaLibre = false;
  if(!at && V.mesaRef){
    // Solo se está mirando una mesa libre: NO se ocupa hasta enviar el primer pedido
    var m = S.mesas.filter(function(x){ return Number(x.id) === Number(V.mesaRef); })[0];
    if(m){ at = { id: null, mesaId: m.id, sede: m.sede, abiertaEn: null, comandas: [] }; mesaLibre = true; }
  }
  if(!at) { V.vista="salon"; return vSalon(); }
  V.mesaId = at.id;
  var cola = colaCocina(at.sede || V.sede);
  var yaServido = itemsDe(at);
  var h = cabecera();
  h += '<div class="pg">';
  h += '<div class="split" style="justify-content:space-between; align-items:flex-start">';
  if(mesaLibre){
    h += '<div><h2 class="tit">'+esc(destino(at))+'</h2>'+
         '<p class="sub">Mesa libre · se ocupará cuando envíes el primer pedido.</p></div>';
  } else {
    h += '<div><h2 class="tit">'+esc(destino(at))+(at.codigo?' <span class="cod-ped">'+esc(at.codigo)+'</span>':'')+'</h2>'+
         '<p class="sub">Abierta '+hora(at.abiertaEn)+' · '+mins(at.abiertaEn)+' min · ronda '+((at.comandas ? at.comandas.length : 0)+1)+
         (at.mesaId && !tienePedidos(at) ? ' · <b style="color:var(--ambar)">sin pedidos: se libera en '+restanteSinPedido(at)+' min</b>' : '')+'</p></div>';
  }
  h += '<div class="split">'+
       (mesaLibre && cajaAbierta(V.sede) ? '<button class="btn o sm" id="btnOcupar" type="button" title="Para clientes que se sientan y aún no piden">Ocupar mesa sin pedido</button>' : '')+
       (!mesaLibre && at.id > 0 && at.mesaId && !tienePedidos(at) ? '<button class="btn o sm" id="btnLiberar" type="button">Liberar mesa</button>' : '')+
       '<button class="btn o sm" id="btnVolver" type="button">← Volver al salón</button></div></div>';

  h += '<div class="pedido">';
  /* catálogo */
  h += '<div><div class="cats">';
  h += '<button type="button" data-cat="0" aria-pressed="'+(Number(V.cat)===0)+'">Todo</button>';
  S.cats.forEach(function(c){
    h += '<button type="button" data-cat="'+c.id+'" aria-pressed="'+(Number(V.cat)===Number(c.id))+'">'+esc(c.nombre)+'</button>';
  });
  h += '</div><div class="g g-prod">';
  var prods = S.productos.filter(function(p){
    return p.estado!=="INACTIVO" && p.estado!=="OCULTO" && (Number(V.cat)===0 || Number(p.cat)===Number(V.cat));
  });
  if(!prods.length){
    h += '<div class="card" style="grid-column:1/-1; padding:24px; text-align:center; color:var(--tinta-3)">No hay productos en esta categoría.</div>';
  }
  prods.forEach(function(p){
    var b = V.borrador.filter(function(x){return Number(x.pid)===Number(p.id);})[0];
    var q = b?b.cant:0;
    var ago = p.estado==="AGOTADO";
    h += '<div class="prod'+(ago?" agotado":"")+'">'+
      '<div class="im">'+(p.img?'<img src="'+p.img+'" alt="">':'<div class="sin">Sin foto</div>')+
      (ago?'<div class="sin" style="background:rgba(246,235,216,.85);color:var(--rojo);font-weight:700">Agotado</div>':'')+'</div>'+
      '<div class="bd"><div class="nm">'+esc(p.nombre)+'</div>'+
      '<div class="muted" style="font-size:12.5px">'+esc(p.desc||"")+'</div>'+
      '<div class="pr">'+sol(p.precio)+'</div>'+
      '<div class="ct"><button type="button" data-menos="'+p.id+'">−</button><b>'+q+'</b>'+
      '<button type="button" data-mas="'+p.id+'">+</button></div></div></div>';
  });
  h += '</div>';
  h += '<div class="split mt"><button class="btn o" id="btnFuera" type="button">+ Pedido fuera de carta</button></div>';
  h += '</div>';

  /* columna lateral: ticket + lo ya servido, juntos */
  h += '<div class="lateral">';
  var nB = V.borrador.reduce(function(s,x){return s+x.cant;},0);
  var tB = V.borrador.reduce(function(s,x){
    var p = x.pid ? prod(x.pid) : null;
    return s + (p && p.precio ? p.precio*x.cant : (x.precio ? x.precio*x.cant : 0));
  },0);
  h += '<div class="ticket'+(V.tkAbierto?'':' plegado')+'" id="tk">';
  h += '<div class="tk-head" id="tkHead"><span class="ch">▾</span>'+
       '<span class="n">'+(nB? nB+' ítem(s) en esta ronda' : 'Toca un plato para empezar')+'</span>'+
       '<span class="t">'+sol(tB)+'</span></div>';
  h += '<div class="tk-body">';
  if(!V.borrador.length){ h += '<div class="vacio">Aún no agregas nada.<br>Toca + en los platos para comenzar tu orden.</div>'; }
  V.borrador.forEach(function(b, idx){
    var p = b.pid ? prod(b.pid) : null;
    var nom = p ? p.nombre : b.libre;
    var pre = p && p.precio ? sol(p.precio*b.cant) : (b.precio ? sol(b.precio*b.cant) : '<span style="color:var(--ambar)">sin precio</span>');
    h += '<div class="tk-row"><span class="q">'+b.cant+'×</span><span class="n">'+esc(nom)+
      (b.obs?'<em>« '+esc(b.obs)+' »</em>':'')+'</span><span>'+pre+'</span>'+
      '<button class="x" type="button" data-quitar="'+idx+'">✕</button>'+
      '<button class="x" type="button" data-nota="'+idx+'" title="Nota para cocina">✎</button></div>';
  });
  h += '<div class="tk-tot"><span>Esta ronda</span><span>'+sol(tB)+'</span></div>';
  if(!cajaAbierta(V.sede)) h += '<div class="aviso rojo" style="margin-top:12px">Caja cerrada: no se pueden enviar pedidos.</div>';
  h += '<button class="btn lg" id="btnEnviar" style="width:100%; margin-top:12px" '+
       (V.borrador.length && cajaAbierta(V.sede)?'':'disabled')+' type="button">Enviar a cocina</button>';
  if(at.comandas && at.comandas.length){
    h += '<button class="btn o sm" id="btnRepetir" style="width:100%; margin-top:8px" type="button">Repetir ronda anterior</button>';
  }

  h += '</div></div>';   // cierra tk-body y ticket

  if(yaServido.length){
    h += '<div class="mesa-actual"><h3>Ya en la mesa</h3><div class="ma-lista">';
    at.comandas.forEach(function(c){
      var puesto = -1;
      cola.forEach(function(g, idx){ if(g.com===c) puesto = idx; });
      var cancelables = c.items.filter(function(i){
        return i.estado!=="ENTREGADO" && i.estado!=="ANULADO" && !cancelacionPendiente(i.id);
      });
      h += '<div class="lbl" style="margin:10px 0 4px">Ronda '+c.n+' · '+hora(c.creadaEn)+
        (puesto>=0 ? ' · <span style="color:var(--verde)">en cola de cocina: puesto '+(puesto+1)+' de '+cola.length+'</span>' : '')+
        (cancelables.length>1 ? ' · <button class="x" type="button" style="width:auto; padding:0 6px" data-cancelar="'+
          cancelables.map(function(i){return i.id;}).join(",")+'" title="Cancelar toda la ronda">Cancelar ronda</button>' : '')+
        '</div>';
      c.items.forEach(function(i){
        var pidio = cancelacionPendiente(i.id);
        h += '<div class="tk-row"><span class="q">'+i.cant+'×</span>'+
          '<span class="n">'+esc(i.nombre)+(i.obs?'<em>« '+esc(i.obs)+' »</em>':'')+
          '<em>'+badge(i.estado)+(pidio?' <span style="color:var(--ambar)">⏳ Cancelación pedida</span>':'')+
          (i.estado==="ANULADO" && i.motivo ? ' <span class="muted">('+esc(i.motivo)+')</span>' : '')+'</em></span>'+
          '<span>'+(i.precioDef?sol((i.precio||0)*i.cant):'<span style="color:var(--ambar)">—</span>')+'</span>'+
          (i.estado==="LISTO"?'<button class="x" type="button" data-entregar="'+i.id+'" title="Entregar">✓</button>':'')+
          (i.estado!=="ENTREGADO" && i.estado!=="ANULADO" && !pidio ?'<button class="x" type="button" data-cancelar="'+i.id+'" title="Cancelar (no hay / cliente cambió)">✕</button>':'')+
          '</div>';
      });
    });
    h += '</div>';   // cierra ma-lista
    h += '<div class="tk-tot"><span>Total mesa</span><span>'+sol(totalAtencion(at))+'</span></div>';
    if(sinPrecio(at).length){
      h += '<div class="aviso" style="margin-top:12px">'+sinPrecio(at).length+' ítem sin precio. Administración debe ponerle precio antes de cobrar.</div>';
    }
    h += '<button class="btn d" id="btnCuenta" style="width:100%; margin-top:12px" type="button">Pedir la cuenta</button>';
    h += '</div>';
  }
  h += '</div>';   // cierra lateral
  h += '</div></div>';
  return h;
}

/* ══════════════════ COCINA ══════════════════ */
function vCocina(){
  var cola = colaKds(V.sede);
  function cuenta(est){ return cola.reduce(function(s,g){return s+g.items.filter(function(i){return i.estado===est;}).length;},0); }
  var h = '<div class="kds"><div class="top2">'+
    '<h2>Cocina · '+esc(sedeDe(V.sede).nombre)+'</h2>'+
    '<div class="sw" id="kdsSw">'+
      '<button type="button" data-modo="pedido" aria-pressed="'+(V.kdsModo==="pedido")+'">Por pedido</button>'+
      '<button type="button" data-modo="producto" aria-pressed="'+(V.kdsModo==="producto")+'">Por producto</button>'+
    '</div><span class="sp"></span>'+ avisoConexion() +
    '<button class="btn o sm" id="btnKdsAgot" type="button" style="border-color:#4A3A2B; color:#C9B9A6">'+
      (V.kdsAgot ? 'Cerrar agotados' : 'Agotados ('+S.productos.filter(function(p){return p.estado==="AGOTADO";}).length+')')+'</button>'+

    '<span style="font-family:Barlow Condensed,sans-serif; letter-spacing:.14em; text-transform:uppercase; font-size:13px; color:#9C8A76">'+
      cuenta("PENDIENTE")+' pendientes · '+cuenta("EN_PREPARACION")+' en preparación · '+cuenta("LISTO")+' listos</span>'+
    '<button class="btn o sm" id="btnSalir" type="button" style="border-color:#4A3A2B; color:#C9B9A6">Salir</button>'+
    '</div>';

  if(V.kdsAgot){
    var cartaK = S.productos.filter(function(p){ return p.estado!=="INACTIVO" && p.estado!=="OCULTO"; });
    h += '<div class="kagot"><div class="kagot-t">Toca un producto para marcarlo <b>agotado</b> o volver a ofrecerlo. Los mozos lo ven al instante.</div><div class="kagot-g">';
    cartaK.forEach(function(p){
      var ag = p.estado==="AGOTADO";
      h += '<button type="button" class="kag'+(ag?' on':'')+'" data-agotar="'+p.id+'">'+esc(p.nombre)+'<small>'+(ag?'Agotado · tocar para reactivar':'Disponible')+'</small></button>';
    });
    h += '</div></div>';
  }
  if(!cola.length){ return h + '<div class="fin">Cocina al día · no hay pedidos pendientes</div></div>'; }

  if(V.kdsModo==="producto"){
    var mapa = {};
    cola.forEach(function(g){ g.items.forEach(function(i){
      var k = i.nombre;
      if(!mapa[k]) mapa[k] = {nombre:i.nombre, total:0, filas:[], desde:i.creadoEn};
      mapa[k].total += i.cant;
      mapa[k].filas.push({dest:destino(g.at), it:i, mozo:mozoDe(g.at, g.com)});
      mapa[k].desde = Math.min(mapa[k].desde, i.creadoEn);
    }); });
    h += '<div class="g g-cocina">';
    Object.keys(mapa).sort(function(a,b){ return mapa[a].desde-mapa[b].desde; }).forEach(function(k){
      var g = mapa[k], m = mins(g.desde);
      h += '<div class="kcard"><div class="hd"><div class="dest">'+esc(g.nombre)+'</div>'+
        '<div class="min '+D.urgencia(m,14)+'">'+m+" min"+'</div></div>'+
        '<div class="sub2">'+g.total+' unidades en cocina</div>';
      g.filas.forEach(function(f){
        h += '<div class="kitem"><span class="q">'+f.it.cant+'×</span>'+
          '<span class="n">'+esc(f.dest)+chipMozo(f.mozo)+(f.it.obs?'<em>« '+esc(f.it.obs)+' »</em>':'')+'</span>'+
          '<span>'+badge(f.it.estado)+'</span></div>';
      });
      var pend = g.filas.filter(function(f){return f.it.estado==="PENDIENTE";});
      var prep = g.filas.filter(function(f){return f.it.estado==="EN_PREPARACION";});
      var lis = g.filas.filter(function(f){return f.it.estado==="LISTO";});
      if(pend.length) h += '<button class="btn kbtn" type="button" data-iniciar-grupo="'+esc(g.nombre)+'">Iniciar los '+pend.length+'</button>';
      if(prep.length) h += '<button class="btn am kbtn" type="button" data-listo-grupo="'+esc(g.nombre)+'">⏳ En preparación ('+prep.length+') · tocar al terminar</button>';
      if(lis.length) h += '<button class="btn g kbtn" type="button" data-cerrar-grupo="'+esc(g.nombre)+'">✓ Listo y cerrar ('+lis.length+')</button>';
      h += '</div>';
    });
    return h + '</div></div>';
  }

  h += '<div class="g g-cocina">';
  cola.forEach(function(g){
    var m = mins(g.com.creadaEn);
    var urg = D.urgencia(m, Math.min.apply(null, g.items.map(function(i){return i.minObj||15;})));
    var enPrep = g.items.some(function(i){return i.estado==="EN_PREPARACION";});
    var todoListo = g.items.every(function(i){return i.estado==="LISTO";});
    var mz = mozoDe(g.at, g.com);
    h += '<div class="kcard'+(todoListo?" listo":(enPrep?" prep":""))+'" style="border-top:4px solid '+colorMozo(mz)+'">'+
      '<div class="hd"><div class="dest">'+esc(destino(g.at))+'</div>'+
      '<div class="min '+urg+'">'+m+' min</div></div>'+
      '<div class="sub2">Ronda '+g.com.n+' · '+hora(g.com.creadaEn)+chipMozo(mz)+'</div>';
    g.items.forEach(function(i){
      h += '<div class="kitem"><span class="q">'+i.cant+'×</span>'+
        '<span class="n">'+esc(i.nombre)+(i.obs?'<em>⚠ '+esc(i.obs)+'</em>':'')+'</span>'+
        '<span>'+badge(i.estado)+'</span></div>';
    });
    // Tres pasos, un botón por paso (cada uno mueve solo los ítems que están en ese paso):
    //  rojo "Iniciar" → amarillo "En preparación" (tocar al terminar) → verde "Listo y cerrar" (ya recogido)
    var idsPend = g.items.filter(function(i){return i.estado==="PENDIENTE";}).map(function(i){return i.id;});
    var idsPrep = g.items.filter(function(i){return i.estado==="EN_PREPARACION";}).map(function(i){return i.id;});
    var idsLis = g.items.filter(function(i){return i.estado==="LISTO";}).map(function(i){return i.id;});
    var mixto = [idsPend, idsPrep, idsLis].filter(function(x){ return x.length; }).length > 1;
    function n(ids){ return mixto ? ' ('+ids.length+')' : ''; }
    if(idsPend.length)
      h += '<button class="btn kbtn" type="button" data-iniciar="'+idsPend.join(",")+'">Iniciar'+n(idsPend)+'</button>';
    if(idsPrep.length)
      h += '<button class="btn am kbtn" type="button" data-listo="'+idsPrep.join(",")+'">⏳ En preparación'+n(idsPrep)+' · tocar al terminar</button>';
    if(idsLis.length)
      h += '<button class="btn g kbtn" type="button" data-cerrar="'+idsLis.join(",")+'">✓ Listo y cerrar'+n(idsLis)+'</button>';
    h += '</div>';
  });
  return h + '</div></div>';
}

/* ══════════════════ ADMIN / CAJA ══════════════════ */
function vAdmin(){
  var esAdmin = true;
  var nPend = notifPendientes(V.sede).length;
  var nBajo = insumosBajos(V.sede).length;
  var tabs = [["dash","Hoy"],["notif","Notificaciones"+(nPend?" ("+nPend+")":"")],["mesas","Mesas"],["cobrar","Por cobrar"],
    ["caja","Caja"+(cajaAbierta(V.sede)?"":" (cerrada)")],["ped","Pedidos"],["prod","Productos"]].concat(V.user && V.user.rol==="ADMIN" ? [["ins","Insumos"+(nBajo?" ("+nBajo+")":"")]] : []).concat([["comp","Comprobantes"]]);
  if(esAdmin) tabs.push(["users","Personal"], ["rep","Reportes"], ["aud","Auditoría"]);
  var h = cabecera();
  h += '<div class="tabs">'+tabs.map(function(t){
      return '<button type="button" data-tab="'+t[0]+'" aria-pressed="'+(V.tab===t[0])+'">'+t[1]+'</button>';
    }).join("")+'</div><div class="pg">';
  if(V.tab==="dash") h += tabDash();
  else if(V.tab==="notif") h += tabNotif();
  else if(V.tab==="mesas") h += tabMesas();
  else if(V.tab==="cobrar") h += tabCobrar();
  else if(V.tab==="caja") h += tabCaja();
  else if(V.tab==="ins") h += tabIns();
  else if(V.tab==="ped") h += tabPedidos();
  else if(V.tab==="prod") h += tabProd();
  else if(V.tab==="comp") h += tabComp();
  else if(V.tab==="users") h += tabUsers();
  else if(V.tab==="rep") h += tabRep();
  else h += tabAud();
  return h + '</div>';
}

function tabNotif(){
  var lista = notifsDe(V.sede);
  var pend = lista.filter(function(n){ return n.estado==="PENDIENTE"; });
  var hist = lista.filter(function(n){ return n.estado!=="PENDIENTE"; });
  var esAdm = V.user.rol==="ADMIN";
  var h = '<h2 class="tit">Notificaciones</h2>'+
    '<p class="sub">Pedidos cancelados por los mozos y solicitudes para cancelar lo que ya está en cocina.</p>';
  if(!pend.length){
    h += '<div class="card mt" style="padding:24px; text-align:center; color:var(--tinta-3)">No hay notificaciones pendientes.</div>';
  }
  pend.forEach(function(n){
    var solicitud = n.tipo==="CANCELACION", color = solicitud ? "var(--rojo)" : "var(--ambar)";
    h += '<div class="card mt" style="border-left:4px solid '+color+'">'+
      '<div class="lbl" style="color:'+color+'">'+(solicitud?'Solicitud de cancelación':'Pedido cancelado')+
        ' · '+hora(n.creadaEn)+' · '+esc(n.solicitadoPor||"—")+'</div>'+
      '<p style="margin:8px 0 4px">'+esc(n.detalle)+'</p>'+
      '<p class="muted">Motivo: '+esc(n.motivo||"—")+'</p><div class="split mt">';
    if(!esAdm){
      h += '<span class="muted">Solo un administrador puede responder.</span>';
    } else if(solicitud){
      h += '<button class="btn g sm" type="button" data-notif="'+n.id+'" data-accion="APROBAR">Aprobar cancelación</button>'+
           '<button class="btn o sm" type="button" data-notif="'+n.id+'" data-accion="RECHAZAR">Rechazar</button>';
    } else {
      h += '<button class="btn o sm" type="button" data-notif="'+n.id+'" data-accion="LEER">Marcar como vista</button>';
    }
    h += '</div></div>';
  });
  if(hist.length){
    var etiqueta = {APROBADA:"Aprobada", RECHAZADA:"Rechazada", LEIDA:"Vista"};
    h += '<div class="card mt"><div class="lbl">Historial</div>';
    hist.forEach(function(n){
      h += '<div class="tk-row"><span class="q">'+hora(n.creadaEn)+'</span>'+
        '<span class="n">'+esc(n.detalle)+'<em>Motivo: '+esc(n.motivo||"—")+' · '+esc(n.solicitadoPor||"—")+'</em></span>'+
        '<span>'+(etiqueta[n.estado]||n.estado)+(n.resueltoPor?' · '+esc(n.resueltoPor):'')+'</span></div>';
    });
    h += '</div>';
  }
  return h;
}

/* Clientes que ya recibieron boleta o factura, el más reciente primero y sin repetir documento. */
function clientesConocidos(){
  var vistos = {}, out = [];
  S.comprobantes.slice().sort(function(a,b){ return (new Date(b.emitidoEn).getTime()||0) - (new Date(a.emitidoEn).getTime()||0); }).forEach(function(c){
    var k = c.cliente; if(!k || !k.num || !k.nombre) return;
    var clave = k.tipo+":"+k.num; if(vistos[clave]) return;
    vistos[clave] = true; out.push({nombre:k.nombre, tipo:k.tipo||"DNI", num:String(k.num)});
  });
  return out.slice(0, 200);
}
function compsDe(sede){ return S.comprobantes.filter(function(c){return Number(c.sede)===Number(sede);}); }
/* Ventas de la jornada en curso (o de hoy si la caja está cerrada). */
function compsHoy(sede){
  var j = jornadaDe(sede), desde = j.abierta ? Number(j.desde) : Date.parse(hoyISO()+"T00:00:00-05:00");
  return compsDe(sede).filter(function(c){ return Number(c.emitidoEn) >= desde; });
}
/* Comprobantes del rango elegido en los filtros: se piden al servidor. */
function rangoFiltros(){
  var d = V.filtros.desde || hoyISO(), h = V.filtros.hasta || d;
  if(h < d){ var x = d; d = h; h = x; }
  return {desde:d, hasta:h};
}
function compsRango(){
  var r = rangoFiltros(), clave = r.desde+"|"+r.hasta;
  if(V.cpsClave !== clave && !V.cpsCargando){
    V.cpsCargando = true;
    API.req("/api/comprobantes?desde="+r.desde+"&hasta="+r.hasta).then(function(res){
      V.cpsCargando = false; V.cpsClave = clave; V.cps = res && res.comprobantes ? res.comprobantes : [];
      render();
    });
  }
  return V.cpsClave === clave ? (V.cps || []) : null;
}

function tabDash(){
  var cps = compsHoy(V.sede), vendido = cps.reduce(function(s,c){return s+c.total;},0);
  var abiertas = abiertasDe(V.sede);
  var mesasSede = S.mesas.filter(function(m){return Number(m.sede)===Number(V.sede);});
  var ocupadas = abiertas.filter(function(a){return a.mesaId;}).length;
  var enPrep = 0, listos = 0, sinPre = 0;
  abiertas.forEach(function(a){
    itemsDe(a).forEach(function(i){
      if(i.estado==="EN_PREPARACION") enPrep++;
      if(i.estado==="LISTO") listos++;
      if(!i.precioDef && i.estado!=="ANULADO") sinPre++;
    });
  });
  var prods = {};
  cps.forEach(function(c){ c.lineas.forEach(function(l){ prods[l.nombre]=(prods[l.nombre]||0)+l.cant; }); });
  abiertas.forEach(function(a){ itemsDe(a).forEach(function(i){ if(i.estado!=="ANULADO") prods[i.nombre]=(prods[i.nombre]||0)+i.cant; }); });
  var rank = Object.keys(prods).map(function(k){return [k,prods[k]];}).sort(function(a,b){return b[1]-a[1];}).slice(0,6);
  var max = rank.length?rank[0][1]:1;

  var j = jornadaDe(V.sede);
  var h = '<h2 class="tit">Jornada de hoy</h2><p class="sub">'+esc(sedeDe(V.sede).nombre)+
    (j.abierta ? ' · caja abierta desde '+hora(j.desde)+' · monto inicial '+sol(j.inicial)
               : ' · <b style="color:var(--rojo)">caja cerrada</b>')+'</p>';
  if(!j.abierta) h += '<div class="aviso rojo"><b>La caja está cerrada.</b> No se puede cobrar hasta abrir una nueva jornada. '+
    '<button class="btn sm" type="button" data-tab="caja">Ir a Caja</button></div>';
  var bajos = insumosBajos(V.sede);
  if(bajos.length) h += '<div class="aviso"><b>📦 '+bajos.length+' insumo(s) por debajo del mínimo:</b> '+
    bajos.slice(0,5).map(function(i){ return esc(i.nombre); }).join(", ")+(bajos.length>5?"…":"")+
    ' <button class="btn o sm" type="button" data-tab="ins">Ver insumos</button></div>';
  h += '<div class="g g-kpi">'+
    kpi(sol(vendido),"Vendido",true)+ kpi(cps.length,"Comprobantes")+
    kpi(cps.length?sol(vendido/cps.length):sol(0),"Ticket promedio")+
    kpi(ocupadas+" / "+mesasSede.length,"Mesas ocupadas")+
    kpi(enPrep,"En preparación")+ kpi(listos,"Listos sin entregar")+
    '</div>';
  if(sinPre){
    h += '<div class="aviso mt"><b>⚠ '+sinPre+' ítem(s) fuera de carta sin precio.</b> '+
      'No se puede cerrar esas cuentas hasta valorizarlos. Ve a la pestaña <b>Por cobrar</b>.</div>';
  }
  h += '<div class="g g-2 mt2">';
  h += '<div class="card"><div class="lbl">Más vendidos hoy</div><div style="margin-top:12px">';
  if(!rank.length) h += '<div class="vacio">Sin ventas todavía.</div>';
  rank.forEach(function(r){
    h += '<div style="display:flex; align-items:center; gap:10px; padding:5px 0">'+
      '<span style="flex:1; font-size:14px">'+esc(r[0])+'</span>'+
      '<span style="width:120px; height:8px; background:var(--crema-3); border-radius:9px; overflow:hidden">'+
      '<span style="display:block; height:100%; width:'+Math.round(r[1]/max*100)+'%; background:var(--ladrillo)"></span></span>'+
      '<b style="width:32px; text-align:right; font-variant-numeric:tabular-nums">'+r[1]+'</b></div>';
  });
  h += '</div></div>';
  h += '<div class="card"><div class="lbl">Cuentas abiertas</div><div style="margin-top:12px">';
  if(!abiertas.length) h += '<div class="vacio">Ninguna.</div>';
  abiertas.forEach(function(a){
    h += '<div style="display:flex; align-items:center; gap:10px; padding:7px 0; border-top:1px solid var(--linea)">'+
      '<b style="flex:1">'+esc(destino(a))+'</b>'+
      '<span class="muted" style="font-size:13px">'+mins(a.abiertaEn)+' min</span>'+
      '<b>'+sol(totalAtencion(a))+'</b></div>';
  });
  h += '</div></div></div>';
  return h;
}
function kpi(v,l,acc){
  return '<div class="card kpi'+(acc?" acc":"")+'"><b>'+v+'</b><div class="lbl">'+l+'</div></div>';
}

function tabMesas(){
  var h = '<h2 class="tit">Mesas</h2><p class="sub">'+esc(sedeDe(V.sede).nombre)+'</p>';
  sedeDe(V.sede).zonas.forEach(function(z){
    h += '<div class="zona-t">'+esc(z)+'</div><div class="g g-mesas">';
    S.mesas.filter(function(m){return Number(m.sede)===Number(V.sede) && m.zona===z;}).forEach(function(m){
      var at = atencionDeMesa(m.id);
      h += '<div class="mesa '+(at?"ocupada":"libre")+'" style="cursor:default">'+
        '<div class="num">'+pad(m.num)+'</div>'+
        '<div class="est">'+(at?"Ocupada":"Libre")+'</div>'+
        '<div class="meta">'+(at? mins(at.abiertaEn)+' min · '+sol(totalAtencion(at))+'<br>'+esc(usuario(at.mozoId).nombre) : m.cap+' personas')+'</div></div>';
    });
    h += '</div>';
  });
  return h;
}

function tabCobrar(){
  var abiertas = abiertasDe(V.sede);
  var h = '<h2 class="tit">Cuentas por cobrar</h2><p class="sub">'+abiertas.length+' cuenta(s) abierta(s) en '+esc(sedeDe(V.sede).nombre)+'.</p>';
  if(!cajaAbierta(V.sede)) h += '<div class="aviso rojo"><b>Caja cerrada.</b> Para cobrar, primero abre la caja de esta sede. '+
    '<button class="btn sm" type="button" data-caja="abrir">Abrir caja</button></div>';
  if(!abiertas.length) return h + '<div class="card"><div class="vacio">No hay cuentas abiertas.</div></div>';
  h += '<div class="tw"><table><thead><tr><th>Destino</th><th>Mozo</th><th>Abierta</th><th>Ítems</th>'+
       '<th class="num">Total</th><th>Estado</th><th></th></tr></thead><tbody>';
  abiertas.forEach(function(a){
    var sp = sinPrecio(a), se = sinEntregar(a);
    h += '<tr><td><b>'+esc(destino(a))+'</b></td><td>'+esc(usuario(a.mozoId).nombre)+'</td>'+
      '<td>'+hora(a.abiertaEn)+' · '+mins(a.abiertaEn)+' min</td>'+
      '<td>'+itemsDe(a).length+'</td><td class="num"><b>'+sol(totalAtencion(a))+'</b></td>'+
      '<td>'+(sp.length? '<span class="badge b-pend">'+sp.length+' sin precio</span>'
            : se.length? '<span class="badge b-prep">'+se.length+' sin entregar</span>'
            : '<span class="badge b-listo">Lista para cobrar</span>')+'</td>'+
      '<td style="text-align:right; white-space:nowrap">'+
        (sp.length? '<button class="btn sm" type="button" data-precios="'+a.id+'">Poner precio</button>'
                  : '<button class="btn g sm" type="button" data-cobrar="'+a.id+'">Cobrar</button>')+
      '</td></tr>';
  });
  return h + '</tbody></table></div>';
}

function catNombre(id){ var c=S.cats.filter(function(x){return Number(x.id)===Number(id);})[0]; return c?c.nombre:"—"; }
/* Unidades vendidas: las cuenta el servidor en la base de datos (cuentas cobradas y abiertas),
   así el número no vuelve a cero cuando se cobra una mesa. */
function vecesVendido(pid){
  var p = prod(pid);
  if(p && p.vendidos != null) return Number(p.vendidos);
  var n=0;   // sin datos del servidor (aún no sincroniza): se cuenta lo que hay en pantalla
  S.atenciones.forEach(function(a){ itemsDe(a).forEach(function(i){
    if(Number(i.productoId)===Number(pid) && i.estado!=="ANULADO") n += i.cant; }); });
  return n;
}
function tabProd(){
  var q = (V.qProd||"").trim().toLowerCase();
  var lista = S.productos.filter(function(p){
    if(!V.verArchivados && p.estado==="INACTIVO") return false;
    if(q && (p.nombre+" "+p.desc+" "+catNombre(p.cat)).toLowerCase().indexOf(q)<0) return false;
    return true;
  });
  var archivados = S.productos.filter(function(p){return p.estado==="INACTIVO";}).length;
  var h = '<div class="split" style="justify-content:space-between; align-items:flex-start">'+
    '<div><h2 class="tit">Productos</h2>'+
    '<p class="sub">Agotar o desactivar un plato aplica solo a '+esc(sedeDe(V.sede).nombre)+'. Precio, foto y receta son de la carta común.</p></div>'+
    '<button class="btn" type="button" id="btnNuevoProd">+ Nuevo producto</button></div>';
  h += '<div class="card" style="margin-bottom:16px"><div class="filtros">'+
    '<div style="flex:2; min-width:220px"><label>Buscar producto</label>'+
      '<input type="search" id="qProd" value="'+esc(V.qProd||"")+'" placeholder="Nombre, descripción o categoría"></div>'+
    '<div style="justify-content:flex-end"><label>&nbsp;</label>'+
      '<button class="btn o" type="button" id="btnArch">'+
      (V.verArchivados?"Ocultar archivados":"Ver archivados ("+archivados+")")+'</button></div>'+
    '</div></div>';
  h += '<div class="tw"><table><thead><tr><th>Producto</th><th>Categoría</th><th class="num">Precio</th>'+
       '<th>Estación</th><th class="num">Vendidos</th><th>Estado</th><th></th></tr></thead><tbody>';
  if(!lista.length) h += '<tr><td colspan="7"><div class="vacio">Ningún producto coincide.</div></td></tr>';
  lista.forEach(function(p){
    var v = vecesVendido(p.id);
    h += '<tr><td><div style="display:flex; gap:10px; align-items:center">'+
        (p.img?'<img class="mini-foto" src="'+esc(p.img)+'" alt="">':'<div class="mini-foto sin">—</div>')+
        '<div><b>'+esc(p.nombre)+'</b><br><span class="muted" style="font-size:12.5px">'+esc(p.desc||"")+'</span></div></div></td>'+
      '<td>'+esc(catNombre(p.cat))+'</td>'+
      '<td class="num"><b>'+sol(p.precio)+'</b></td><td>'+p.est+'</td>'+
      '<td class="num">'+v+'</td>'+
      '<td>'+(p.estado==="ACTIVO"?'<span class="badge b-listo">Activo</span>'
            : p.estado==="AGOTADO"?'<span class="badge b-pend">Agotado</span>'
            : p.estado==="OCULTO"?'<span class="badge b-inactivo">Desactivado en la sede</span>'
            : '<span class="badge b-entr">Archivado</span>')+'</td>'+
      '<td style="text-align:right; white-space:nowrap">'+
        '<button class="btn o sm" type="button" data-edit-prod="'+p.id+'">Editar</button> '+
        '<button class="btn o sm" type="button" data-receta="'+p.id+'" title="Insumos que gasta cada unidad">Receta'+
          (((S.recetas||{})[p.id]||[]).length ? '' : ' ⚠')+'</button> '+
        (p.estado==="INACTIVO"
          ? '<button class="btn o sm" type="button" data-restaurar="'+p.id+'">Restaurar</button>'
          : p.estado==="OCULTO"
          ? '<button class="btn g sm" type="button" data-ocultar="'+p.id+'" data-estado="ACTIVO">Activar en la sede</button>'
          : '<button class="btn o sm" type="button" data-agotar="'+p.id+'">'+(p.estado==="ACTIVO"?"Agotar":"Reactivar")+'</button> '+
            '<button class="btn o sm" type="button" data-ocultar="'+p.id+'" data-estado="OCULTO" title="Deja de venderse solo en esta sede">Desactivar</button>')+
        ' <button class="btn o sm" type="button" data-borrar-prod="'+p.id+'" style="color:var(--rojo); border-color:#E0BCB6">Eliminar</button>'+
      '</td></tr>';
  });
  h += '</tbody></table></div>';
  h += '<p class="muted mini mt">Eliminar quita el plato de la carta de todas las sedes. Si ya tiene ventas, queda archivado para no alterar el historial.</p>';
  return h;
}

/* ══════════════════ CAJA: ARQUEO CIEGO (HU-09) ══════════════════ */
function jornadaDe(sede){
  var j = (S.jornada || {})[Number(sede)];
  return j || {abierta:false, inicial:0, desde:Date.now()};
}
function cajaAbierta(sede){ return jornadaDe(sede).abierta !== false; }
function cierresDe(sede){ return (S.cierres || []).filter(function(c){ return Number(c.sede)===Number(sede); }); }
function cierrePorId(id){ return (S.cierres || []).filter(function(c){ return Number(c.id)===Number(id); })[0]; }
function fechaCorta(ts){ var x=partesLima(ts); return x.day+"/"+x.month+" "+x.hour+":"+x.minute; }
function badgeDiferencia(dif){
  if(Math.abs(dif) < 0.005) return '<span class="badge b-listo">Cuadra</span>';
  return dif < 0 ? '<span class="badge b-pend" style="color:var(--rojo)">Faltante '+sol(-dif)+'</span>'
                 : '<span class="badge b-prep">Sobrante '+sol(dif)+'</span>';
}

function tabCaja(){
  var j = jornadaDe(V.sede), cps = compsDe(V.sede).filter(function(c){ return Number(c.emitidoEn) >= Number(j.desde); });
  var h = '<h2 class="tit">Caja</h2><p class="sub">'+esc(sedeDe(V.sede).nombre)+
    ' · al cerrar se hace un <b>arqueo ciego</b>: quien cierra cuenta el efectivo sin ver cuánto espera el sistema.</p>';
  if(j.abierta){
    h += '<div class="card" style="border-left:4px solid var(--verde)"><div class="split" style="justify-content:space-between; align-items:center">'+
      '<div><div class="lbl" style="color:var(--verde)">Caja abierta</div>'+
      '<p style="margin:6px 0 0">Desde las <b>'+hora(j.desde)+'</b> · monto inicial <b>'+sol(j.inicial)+'</b> · '+
      cps.length+' comprobante(s) emitidos en esta jornada</p></div>'+
      '<button class="btn" type="button" data-caja="cerrar">Cerrar caja (arqueo ciego)</button></div></div>';
  } else {
    h += '<div class="card" style="border-left:4px solid var(--rojo)"><div class="split" style="justify-content:space-between; align-items:center">'+
      '<div><div class="lbl" style="color:var(--rojo)">Caja cerrada</div>'+
      '<p style="margin:6px 0 0">'+(j.hasta?'Se cerró a las <b>'+hora(j.hasta)+'</b>. ':'')+'No se puede cobrar hasta abrir una nueva jornada.</p></div>'+
      '<button class="btn g" type="button" data-caja="abrir">Abrir caja</button></div></div>';
  }
  var hist = cierresDe(V.sede);
  h += '<h3 class="tit mt2" style="font-size:20px">Historial de cierres</h3>';
  if(!hist.length) return h + '<div class="card"><div class="vacio">Todavía no hay cierres de caja en esta sede.</div></div>';
  h += '<div class="tw"><table><thead><tr><th>Jornada</th><th>Cerró</th><th class="num">Ventas</th>'+
    '<th class="num">Efectivo esperado</th><th class="num">Contado</th><th>Resultado</th><th></th></tr></thead><tbody>';
  hist.forEach(function(c){
    h += '<tr><td>'+fechaCorta(c.desde)+' → '+hora(c.hasta)+'</td><td>'+esc(c.cerradoPor||"—")+'</td>'+
      '<td class="num">'+sol(c.ventas||0)+'</td><td class="num">'+sol(c.esperado)+'</td>'+
      '<td class="num"><b>'+sol(c.contado)+'</b></td><td>'+badgeDiferencia(c.diferencia)+'</td>'+
      '<td style="text-align:right"><button class="btn o sm" type="button" data-ver-cierre="'+c.id+'">Ver</button></td></tr>';
  });
  return h + '</tbody></table></div>';
}

function modalCerrarCaja(){
  var c = '<div class="aviso"><b>Arqueo ciego.</b> Cuenta todo el efectivo del cajón (incluido el monto inicial) '+
    'y escribe el total. El sistema no te muestra lo esperado hasta que confirmes.</div>'+
    '<div class="f-row"><label>Efectivo contado (S/)</label>'+
    '<input id="cjCont" type="number" step="0.1" min="0" inputmode="decimal" placeholder="0.00" autocomplete="off"></div>'+
    '<div class="f-row"><label>Observación (opcional)</label>'+
    '<input id="cjObs" maxlength="300" placeholder="Ej. billete de 50 dudoso, faltan monedas…" autocomplete="off"></div>';
  abrirModal("Cerrar caja · "+sedeDe(V.sede).nombre, c,
    '<button class="btn o" type="button" id="cjNo">Cancelar</button>'+
    '<button class="btn" type="button" id="cjOk">Cerrar caja</button>');
  el("cjNo").addEventListener("click", cerrarModal);
  el("cjCont").focus();
  el("cjOk").addEventListener("click", async function(){
    var v = el("cjCont").value.trim(), n = parseFloat(v);
    if(v==="" || !isFinite(n) || n < 0){ toast("Falta el monto","Escribe el efectivo contado (puede ser 0).",true); return; }
    if(!confirm("¿Confirmas que contaste "+sol(n)+"? Después de cerrar no se puede cambiar.")) return;
    var b = el("cjOk"); b.disabled = true; b.textContent = "Cerrando…";
    var r = await API.cerrarCaja(V.sede, Math.round(n*100)/100, el("cjObs").value.trim());
    if(!r || !r.ok){
      b.disabled = false; b.textContent = "Cerrar caja";
      toast("No se cerró", API.red ? "Sin conexión. Inténtalo de nuevo." : (API.ultimoError || "El servidor no registró el cierre."), true);
      if(API.ultimoStatus === 409){ cerrarModal(); await API.sincronizar(true); }
      return;
    }
    cerrarModal();
    await API.sincronizar(true);
    modalResultadoCierre(r.cierre);
  });
}

function modalResultadoCierre(c){
  if(!c) return;
  var metodos = Object.keys(c.porMetodo || {});
  var color = Math.abs(c.diferencia) < 0.005 ? "var(--verde)" : (c.diferencia < 0 ? "var(--rojo)" : "var(--azul)");
  var h = '<div class="card" style="text-align:center; border-top:4px solid '+color+'">'+
    '<div class="lbl">Resultado del arqueo</div>'+
    '<div style="font-family:Alfa Slab One,serif; font-size:28px; color:'+color+'; margin:6px 0">'+
    (Math.abs(c.diferencia) < 0.005 ? 'Cuadra ✓' : (c.diferencia < 0 ? 'Faltante '+sol(-c.diferencia) : 'Sobrante '+sol(c.diferencia)))+'</div>'+
    '<div class="muted">'+fechaCorta(c.desde)+' → '+hora(c.hasta)+' · cerró '+esc(c.cerradoPor||"—")+'</div></div>';
  h += '<div class="tk-row"><span class="n">Monto inicial</span><span>'+sol(c.inicial)+'</span></div>'+
    '<div class="tk-row"><span class="n">+ Cobros en efectivo</span><span>'+sol((c.porMetodo||{}).Efectivo||0)+'</span></div>'+
    '<div class="tk-row"><span class="n"><b>Efectivo esperado</b></span><span><b>'+sol(c.esperado)+'</b></span></div>'+
    '<div class="tk-row"><span class="n"><b>Efectivo contado</b></span><span><b>'+sol(c.contado)+'</b></span></div>';
  h += '<div class="lbl mt">Ventas de la jornada por método · '+(c.comprobantes||0)+' comprobante(s)</div>';
  if(!metodos.length) h += '<div class="vacio">Sin cobros en esta jornada.</div>';
  metodos.forEach(function(m){ h += '<div class="tk-row"><span class="n">'+esc(m)+'</span><span>'+sol(c.porMetodo[m])+'</span></div>'; });
  h += '<div class="tk-row"><span class="n"><b>Total vendido</b></span><span><b>'+sol(c.ventas||0)+'</b></span></div>';
  if(c.observacion) h += '<p class="muted mt">Observación: '+esc(c.observacion)+'</p>';
  abrirModal("Cierre de caja", h, '<button class="btn" type="button" id="rcOk">Listo</button>');
  el("rcOk").addEventListener("click", cerrarModal);
}

function modalAbrirCaja(){
  var ult = cierresDe(V.sede)[0];
  var c = '<p class="muted">Registra el fondo con el que empieza la caja (para dar vuelto).</p>'+
    '<div class="f-row"><label>Monto inicial (S/)</label>'+
    '<input id="caMonto" type="number" step="0.5" min="0" inputmode="decimal" value="'+(ult?ult.inicial:200)+'"></div>';
  abrirModal("Abrir caja · "+sedeDe(V.sede).nombre, c,
    '<button class="btn o" type="button" id="caNo">Cancelar</button><button class="btn g" type="button" id="caOk">Abrir caja</button>');
  el("caNo").addEventListener("click", cerrarModal);
  el("caOk").addEventListener("click", async function(){
    var n = parseFloat(el("caMonto").value);
    if(!isFinite(n) || n < 0){ toast("Monto inválido","Escribe un monto mayor o igual a cero.",true); return; }
    var b = el("caOk"); b.disabled = true;
    var r = await API.abrirCaja(V.sede, Math.round(n*100)/100);
    if(!r || !r.ok){
      b.disabled = false;
      toast("No se abrió", API.red ? "Sin conexión. Inténtalo de nuevo." : (API.ultimoError || "El servidor no abrió la caja."), true);
      if(API.ultimoStatus === 409){ cerrarModal(); await API.sincronizar(true); }
      return;
    }
    cerrarModal();
    toast("Caja abierta", sedeDe(V.sede).nombre+" · monto inicial "+sol(n));
    await API.sincronizar(true);
  });
}

/* ══════════════════ INSUMOS Y RECETAS (CC-006) ══════════════════ */
function insumo(id){ return (S.insumos || []).filter(function(i){ return Number(i.id)===Number(id); })[0]; }
function stockDe(i, sede){ return Number((i.stock || {})[sede] || 0); }
function insumosBajos(sede){ return (S.insumos || []).filter(function(i){ return i.activo !== false && stockDe(i, sede) <= Number(i.minimo); }); }
function cant(n){ return String(Math.round(Number(n)*1000)/1000); }
function badgeStock(i, sede){
  var st = stockDe(i, sede);
  if(st <= 0) return '<span class="badge b-pend" style="color:var(--rojo)">Sin stock</span>';
  if(st <= Number(i.minimo)) return '<span class="badge b-pend">Bajo</span>';
  return '<span class="badge b-listo">OK</span>';
}

function tabIns(){
  var lista = (S.insumos || []).slice().sort(function(a,b){
    var ra = stockDe(a,V.sede) <= a.minimo ? 0 : 1, rb = stockDe(b,V.sede) <= b.minimo ? 0 : 1;
    return ra - rb || a.nombre.localeCompare(b.nombre);
  });
  var esAdm = V.user.rol==="ADMIN";
  var h = '<div class="split" style="justify-content:space-between; align-items:flex-start">'+
    '<div><h2 class="tit">Insumos</h2><p class="sub">Stock de '+esc(sedeDe(V.sede).nombre)+
    '. Cada plato descuenta sus insumos al quedar listo, según su receta.</p></div>'+
    (esAdm?'<button class="btn" type="button" id="btnNuevoIns">+ Nuevo insumo</button>':'')+'</div>';
  if(!lista.length) return h + '<div class="card"><div class="vacio">No hay insumos registrados.</div></div>';
  h += '<div class="tw"><table><thead><tr><th>Insumo</th><th class="num">Stock</th><th class="num">Mínimo</th><th>Estado</th><th></th></tr></thead><tbody>';
  lista.forEach(function(i){
    var activo = i.activo !== false;
    h += '<tr'+(activo?'':' style="opacity:.55"')+'><td><b>'+esc(i.nombre)+'</b></td>'+
      '<td class="num"><b>'+cant(stockDe(i,V.sede))+'</b> '+esc(i.unidad)+'</td>'+
      '<td class="num">'+cant(i.minimo)+' '+esc(i.unidad)+'</td><td>'+(activo?badgeStock(i,V.sede):'<span class="badge b-inactivo">Desactivado</span>')+'</td>'+
      '<td><div style="display:flex; gap:6px; justify-content:flex-end; flex-wrap:nowrap">'+
        (activo?'<button class="btn g sm" type="button" data-ins-mov="'+i.id+'" data-tipo="ENTRADA">+ Ingreso</button>':'')+
        (esAdm && activo?'<button class="btn o sm" type="button" data-ins-mov="'+i.id+'" data-tipo="AJUSTE">Ajustar</button>'+
               '<button class="btn o sm" type="button" data-ins-edit="'+i.id+'">Editar</button>':'')+
        (esAdm?'<button class="btn o sm" type="button" data-ins-sede="'+i.id+'" data-activo="'+(activo?'0':'1')+'">'+(activo?'Desactivar':'Activar')+'</button>':'')+
      '</div></td></tr>';
  });
  h += '</tbody></table></div>';
  var movs = (S.movInsumos || []).filter(function(m){ return Number(m.sede)===Number(V.sede); }).slice(0, 25);
  var tipoTxt = {ENTRADA:"Ingreso", SALIDA:"Consumo", AJUSTE:"Ajuste"};
  h += '<div class="card mt2"><div class="lbl">Movimientos recientes</div>';
  if(!movs.length) h += '<div class="vacio">Sin movimientos todavía.</div>';
  movs.forEach(function(m){
    var ins = insumo(m.insumoId) || {nombre:"Insumo "+m.insumoId, unidad:""};
    h += '<div class="tk-row"><span class="q">'+hora(m.cuando)+'</span>'+
      '<span class="n">'+esc(ins.nombre)+' <b style="color:'+(m.cantidad<0?'var(--rojo)':'var(--verde)')+'">'+
      (m.cantidad>0?'+':'')+cant(m.cantidad)+' '+esc(ins.unidad)+'</b><em>'+(tipoTxt[m.tipo]||m.tipo)+' · '+esc(m.detalle||"")+' · '+esc(m.usuario||"")+'</em></span>'+
      '<span>'+(m.stock===null||m.stock===undefined?'':'quedan '+cant(m.stock))+'</span></div>';
  });
  h += '</div>';
  h += '<p class="muted mini mt"><b>Ingreso</b> suma una compra · <b>Ajustar</b> fija el stock al conteo físico · <b>Desactivar</b> lo oculta solo en esta sede.</p>';
  return h;
}

function activarInsumoSede(id, activo){
  var i = insumo(id); if(!i) return;
  if(!activo && !confirm("¿Desactivar "+i.nombre+" en "+sedeDe(V.sede).nombre+"? La otra sede no cambia.")) return;
  API.req("/api/insumos/"+id+"/sede", "POST", {activo: activo}).then(function(r){
    if(!r || !r.ok){ toast("No se guardó", API.ultimoError || "Revisa la conexión.", true); return; }
    i.activo = activo; toast(activo ? "Insumo activado" : "Insumo desactivado", i.nombre); render();
  });
}
function modalInsumo(id){
  var i = id ? insumo(id) : {nombre:"", unidad:"kg", minimo:1};
  var c = '<div class="f-row"><label>Nombre</label><input id="inNom" maxlength="60" value="'+esc(i.nombre)+'" autocomplete="off"></div>'+
    '<div class="f-row"><label>Unidad</label><select id="inUni">'+["kg","g","L","unid"].map(function(u){
      return '<option'+(u===i.unidad?' selected':'')+'>'+u+'</option>'; }).join("")+'</select></div>'+
    '<div class="f-row"><label>Stock mínimo (avisa cuando baja de aquí)</label>'+
    '<input id="inMin" type="number" step="0.1" min="0" value="'+i.minimo+'"></div>'+
    (id?'':'<p class="muted">Empieza con stock 0 en cada sede. Luego registra un ingreso.</p>');
  abrirModal(id?"Editar insumo":"Nuevo insumo", c,
    '<button class="btn o" type="button" id="inNo">Cancelar</button><button class="btn" type="button" id="inOk">Guardar</button>');
  el("inNo").addEventListener("click", cerrarModal);
  el("inOk").addEventListener("click", async function(){
    var nom = el("inNom").value.trim(), min = parseFloat(el("inMin").value);
    if(nom.length < 2){ toast("Falta el nombre","Escribe el nombre del insumo.",true); return; }
    if(!isFinite(min) || min < 0){ toast("Mínimo inválido","Debe ser un número mayor o igual a cero.",true); return; }
    var r = await API.guardarInsumo({id:id||undefined, nombre:nom, unidad:el("inUni").value, minimo:min});
    if(!r || !r.ok){ toast("No se guardó", API.ultimoError || "Inténtalo de nuevo.", true); return; }
    cerrarModal(); toast("Guardado", nom); await API.sincronizar(true);
  });
}

function modalMovInsumo(id, tipo){
  var i = insumo(id); if(!i) return;
  var ent = tipo==="ENTRADA";
  var c = '<p class="muted">'+esc(sedeDe(V.sede).nombre)+' · stock actual <b>'+cant(stockDe(i,V.sede))+' '+esc(i.unidad)+'</b></p>'+
    '<div class="f-row"><label>'+(ent?'Cantidad que ingresa':'Stock contado físicamente')+' ('+esc(i.unidad)+')</label>'+
    '<input id="mvCant" type="number" step="0.1" min="0" inputmode="decimal" autocomplete="off"></div>'+
    '<div class="f-row"><label>Detalle (opcional)</label><input id="mvDet" maxlength="200" placeholder="'+
    (ent?'Ej. compra en el mercado, proveedor…':'Ej. conteo de cierre, merma…')+'" autocomplete="off"></div>';
  abrirModal((ent?"Ingreso · ":"Ajuste · ")+i.nombre, c,
    '<button class="btn o" type="button" id="mvNo">Cancelar</button><button class="btn '+(ent?'g':'')+'" type="button" id="mvOk">Registrar</button>');
  el("mvNo").addEventListener("click", cerrarModal);
  el("mvCant").focus();
  el("mvOk").addEventListener("click", async function(){
    var n = parseFloat(el("mvCant").value);
    if(!isFinite(n) || n < 0 || (ent && n === 0)){ toast("Cantidad inválida", ent?"Debe ser mayor que cero.":"Debe ser mayor o igual a cero.", true); return; }
    var r = await API.moverInsumo(id, V.sede, tipo, n, el("mvDet").value.trim());
    if(!r || !r.ok){ toast("No se registró", API.ultimoError || "Inténtalo de nuevo.", true); return; }
    cerrarModal(); toast(ent?"Ingreso registrado":"Stock ajustado", i.nombre+": "+cant(r.stock)+" "+i.unidad);
    await API.sincronizar(true);
  });
}

function modalReceta(pid){
  var p = prod(pid); if(!p) return;
  var lineas = ((S.recetas||{})[pid] || []).map(function(l){ return {insumoId:l.insumoId, cantidad:l.cantidad}; });
  var insumos = (S.insumos || []).slice().sort(function(a,b){ return a.nombre.localeCompare(b.nombre); });
  abrirModal("Receta · "+p.nombre,
    '<p class="muted">Lo que gasta <b>una unidad</b> de este producto. Se descuenta del stock de la sede cuando cocina lo marca como listo.</p>'+
    '<div id="rcRows"></div><button type="button" class="btn o sm" id="rcAdd" style="margin-top:6px">+ Agregar insumo</button>',
    '<button class="btn o" type="button" id="rcNo">Cancelar</button><button class="btn" type="button" id="rcGuardar">Guardar receta</button>');
  function pintar(){
    el("rcRows").innerHTML = lineas.length ? lineas.map(function(l, k){
      var ins = insumo(l.insumoId);
      return '<div class="split" style="margin-bottom:6px; flex-wrap:nowrap">'+
        '<select data-ri="'+k+'" style="flex:2">'+insumos.map(function(i){
          return '<option value="'+i.id+'"'+(Number(i.id)===Number(l.insumoId)?' selected':'')+'>'+esc(i.nombre)+'</option>'; }).join("")+'</select>'+
        '<input data-rq="'+k+'" type="number" step="0.01" min="0" value="'+l.cantidad+'" style="width:100px">'+
        '<span class="muted" style="width:38px">'+esc(ins?ins.unidad:"")+'</span>'+
        '<button type="button" class="btn o sm" data-rx="'+k+'" title="Quitar">✕</button></div>';
    }).join("") : '<div class="vacio">Sin receta: este producto no descuenta insumos.</div>';
  }
  el("rcRows").addEventListener("change", function(e){
    if(e.target.dataset.ri!==undefined){ lineas[+e.target.dataset.ri].insumoId = +e.target.value; pintar(); }
  });
  el("rcRows").addEventListener("input", function(e){
    if(e.target.dataset.rq!==undefined) lineas[+e.target.dataset.rq].cantidad = parseFloat(e.target.value)||0;
  });
  el("rcRows").addEventListener("click", function(e){
    var b = e.target.closest("[data-rx]"); if(b){ lineas.splice(+b.dataset.rx, 1); pintar(); }
  });
  el("rcAdd").addEventListener("click", function(){
    var usados = lineas.map(function(l){ return Number(l.insumoId); });
    var libre = insumos.filter(function(i){ return usados.indexOf(Number(i.id))<0; })[0];
    if(!libre){ toast("No hay más insumos","Crea uno nuevo en la pestaña Insumos.",true); return; }
    lineas.push({insumoId:libre.id, cantidad:0.1}); pintar();
  });
  el("rcNo").addEventListener("click", cerrarModal);
  el("rcGuardar").addEventListener("click", async function(){
    var ids = lineas.map(function(l){ return Number(l.insumoId); });
    if(ids.some(function(x,k){ return ids.indexOf(x)!==k; })){ toast("Insumo repetido","Cada insumo va una sola vez.",true); return; }
    if(lineas.some(function(l){ return !(l.cantidad > 0); })){ toast("Cantidad inválida","Cada cantidad debe ser mayor que cero.",true); return; }
    var r = await API.guardarReceta(pid, lineas);
    if(!r || !r.ok){ toast("No se guardó", API.ultimoError || "Inténtalo de nuevo.", true); return; }
    cerrarModal(); toast("Receta guardada", p.nombre+" · "+lineas.length+" insumo(s)"); await API.sincronizar(true);
  });
  pintar();
}

function tabComp(){
  var todos = compsRango();
  var h = '<h2 class="tit">Comprobantes</h2>'+
    '<p class="sub">'+esc(sedeDe(V.sede).nombre)+(todos ? ' · '+todos.length+' emitido(s) en el rango.' : '')+'</p>';
  h += barraFiltros();
  if(!todos) return h + '<div class="card"><div class="vacio">Cargando…</div></div>';
  var cps = filtrar(todos).slice().reverse();
  var suma = cps.reduce(function(s,c){return s+c.total;},0);
  h += '<div class="split" style="justify-content:space-between; margin-bottom:12px">'+
    '<span class="lbl">'+cps.length+' resultado(s)</span>'+
    '<span class="lbl">Suma del filtro: <b style="color:var(--ladrillo); font-size:14px">'+sol(suma)+'</b></span></div>';
  if(!cps.length) return h + '<div class="card"><div class="vacio">Ninguna venta coincide con esa búsqueda.</div></div>';
  h += '<div class="tw"><table><thead><tr><th>Número</th><th>Fecha</th><th>Tipo</th><th>Pedido</th><th>Atención</th>'+
       '<th>Cliente</th><th>Pago</th><th>Cobró</th><th class="num">Total</th><th></th></tr></thead><tbody>';
  cps.forEach(function(c){
    h += '<tr><td><b>'+c.serie+'-'+String(c.numero).padStart(6,"0")+'</b></td>'+
      '<td>'+fechaCorta(c.emitidoEn)+'</td><td>'+c.tipo.replace("_"," ")+'</td>'+
      '<td class="muted">'+esc(c.pedido||"—")+'</td>'+
      '<td>'+(c.destino?esc(c.destino):'<span class="muted">—</span>')+'</td>'+
      '<td>'+(c.cliente? esc(c.cliente.nombre) : '<span class="muted">Sin datos</span>')+'</td>'+
      '<td>'+c.pagos.map(function(p){return esc(p.metodo);}).join(" + ")+'</td>'+
      '<td>'+(c.emitidoPor && usuario(c.emitidoPor) ? esc(usuario(c.emitidoPor).nombre) : '<span class="muted">—</span>')+'</td>'+
      '<td class="num"><b>'+sol(c.total)+'</b></td>'+
      '<td style="text-align:right"><button class="btn o sm" type="button" data-ver-comp="'+c.id+'">Ver</button></td></tr>';
  });
  return h + '</tbody></table></div>';
}

function tabRep(){
  var rango = compsRango();
  if(!rango) return '<h2 class="tit">Reportes</h2>'+barraFiltros()+'<div class="card"><div class="vacio">Cargando…</div></div>';
  var cps = filtrar(rango);
  var porMetodo = {}, porMozo = {}, prods = {};
  cps.forEach(function(c){
    c.pagos.forEach(function(p){ porMetodo[p.metodo]=(porMetodo[p.metodo]||0)+p.monto; });
    c.lineas.forEach(function(l){
      if(!prods[l.nombre]) prods[l.nombre]={cant:0, imp:0};
      prods[l.nombre].cant += l.cant; prods[l.nombre].imp += l.importe;
    });
    if(c.mozo){ if(!porMozo[c.mozo]) porMozo[c.mozo]={n:0, imp:0};
      porMozo[c.mozo].n++; porMozo[c.mozo].imp += c.total; }
  });
  var total = D.redondear(cps.reduce(function(s,c){return s+c.total;},0));
  var base = D.desglosarIGV(total).base;
  var f = V.filtros;
  var rf = rangoFiltros();
  var per = rf.desde === rf.hasta ? fechaLarga(rf.desde) : fechaLarga(rf.desde)+" al "+fechaLarga(rf.hasta);
  var h = '<h2 class="tit">Reportes</h2><p class="sub">'+esc(sedeDe(V.sede).nombre)+' · '+per+'</p>';
  h += barraFiltros();
  h += '<div class="g g-kpi">'+kpi(sol(total),"Total vendido",true)+kpi(sol(base),"Base imponible")+
       kpi(sol(total-base),"IGV 18 %")+kpi(cps.length,"Comprobantes")+'</div>';
  h += '<div class="g g-2 mt2">';
  h += '<div class="card"><div class="lbl">Por método de pago</div><div class="mt">';
  Object.keys(porMetodo).forEach(function(k){
    h += '<div style="display:flex; justify-content:space-between; padding:6px 0; border-top:1px solid var(--linea)">'+
      '<span>'+esc(k)+'</span><b>'+sol(porMetodo[k])+'</b></div>';
  });
  if(!Object.keys(porMetodo).length) h += '<div class="vacio">Sin datos.</div>';
  h += '</div></div>';
  h += '<div class="card"><div class="lbl">Atención por mozo</div><div class="mt">';
  Object.keys(porMozo).forEach(function(k){
    h += '<div style="display:flex; justify-content:space-between; padding:6px 0; border-top:1px solid var(--linea)">'+
      '<span>'+esc(k)+' <span class="muted">· '+porMozo[k].n+' cuentas</span></span><b>'+sol(porMozo[k].imp)+'</b></div>';
  });
  if(!Object.keys(porMozo).length) h += '<div class="vacio">Sin datos.</div>';
  h += '</div></div></div>';
  h += '<div class="mt2 lbl">Ranking de productos</div>';
  h += '<div class="tw" style="margin-top:8px"><table><thead><tr><th>Producto</th><th class="num">Unidades</th>'+
       '<th class="num">Importe</th><th class="num">% del total</th></tr></thead><tbody>';
  Object.keys(prods).sort(function(a,b){return prods[b].imp-prods[a].imp;}).forEach(function(k){
    h += '<tr><td>'+esc(k)+'</td><td class="num">'+prods[k].cant+'</td><td class="num">'+sol(prods[k].imp)+'</td>'+
      '<td class="num">'+(total?Math.round(prods[k].imp/total*100):0)+' %</td></tr>';
  });
  h += '</tbody></table></div>';
  h += '<div class="split mt"><button class="btn o" type="button" data-imprimir="1">Imprimir reporte</button></div>';
  return h;
}

/* ── Personal ── */
var ROLES_OPERACION = ["MOZO","COCINA","CAJA"];
function badgeRol(rol){
  return rol === "SUPERADMIN" ? '<span class="badge b-super">Superadmin</span>' :
         rol === "ADMIN" ? '<span class="badge b-admin">Administrador</span>' :
         rol === "COCINA" ? '<span class="badge b-cocina">Cocina</span>' :
         rol === "CAJA" ? '<span class="badge b-admin">Caja</span>' :
         '<span class="badge b-mozo">Mozo</span>';
}
function fechaHora(ts){ return ts ? fechaCorta(ts) : "—"; }
function badgeCuenta(u){
  var e = u.estadoCuenta || (u.activo === false ? "INACTIVA" : "ACTIVA");
  if(e==="PENDIENTE") return '<span class="badge b-pend" title="Aún no elige su contraseña">Por activar</span><div class="muted mini">código vence '+fechaHora(u.codigoExpira)+'</div>';
  if(e==="CODIGO_VENCIDO") return '<span class="badge b-anul" style="text-decoration:none">Código vencido</span><div class="muted mini">genera uno nuevo</div>';
  if(e==="BLOQUEADA") return '<span class="badge b-bloq">Bloqueada</span><div class="muted mini">'+(u.bloqueadoHasta && u.bloqueadoHasta - Date.now() > 864e5*365 ? "restablece su acceso" : "hasta "+hora(u.bloqueadoHasta))+'</div>';
  if(e==="INACTIVA") return '<span class="badge b-inactivo">Inactiva</span>';
  return '<span class="badge b-listo">Activa</span>';
}
function filaCuenta(u){
  var e = u.estadoCuenta || "ACTIVA";
  var pendiente = e==="PENDIENTE" || e==="CODIGO_VENCIDO";
  var sedeNom = u.multi ? "Multisede" : esc(sedeDe(u.sede).nombre);
  var propio = V.user && Number(u.id) === Number(V.user.id);
  if(propio) return '<tr><td><b>'+esc(u.user)+'</b> <span class="muted mini">(tú)</span></td><td>'+esc(u.nombre || u.user)+'</td><td>'+badgeRol(u.rol)+'</td><td>'+sedeNom+'</td><td>'+badgeCuenta(u)+'</td><td class="muted">'+fechaHora(u.ultimoAcceso)+'</td>'+
    '<td style="text-align:right"><button class="btn o sm" type="button" data-edit-user="'+u.id+'">Editar</button></td></tr>';
  return '<tr>'+
    '<td><b>'+esc(u.user)+'</b></td>'+
    '<td>'+esc(u.nombre || u.nombres || u.user)+'</td>'+
    '<td>'+badgeRol(u.rol)+'</td>'+
    '<td>'+sedeNom+'</td>'+
    '<td>'+badgeCuenta(u)+'</td>'+
    '<td class="muted">'+fechaHora(u.ultimoAcceso)+'</td>'+
    '<td style="text-align:right; white-space:nowrap">'+
      '<button class="btn o sm" type="button" data-edit-user="'+u.id+'" style="margin-right:6px">Editar</button>'+
      (u.activo !== false ? '<button class="btn o sm" type="button" data-pass-user="'+u.id+'" style="margin-right:6px" title="Anula la contraseña actual y genera un código de un solo uso">'+(pendiente ? "Nuevo código" : "Restablecer acceso")+'</button>' : '')+
      (u.activo !== false ?
        '<button class="btn o sm" type="button" data-toggle-user="'+u.id+'" style="color:var(--ambar)">Desactivar</button>' :
        '<button class="btn g sm" type="button" data-toggle-user="'+u.id+'">Reactivar</button>')+
    '</td></tr>';
}
function tablaCuentas(lista){
  return '<div class="tw"><table><thead><tr>'+
    '<th>Usuario</th><th>Nombre</th><th>Rol</th><th>Sede</th><th>Estado</th><th>Último acceso</th><th style="text-align:right">Acciones</th>'+
    '</tr></thead><tbody>'+lista.map(filaCuenta).join("")+'</tbody></table></div>';
}
function tabUsers(){
  var lista = (S.usuarios || []).filter(function(u){ return ROLES_OPERACION.indexOf(u.rol) >= 0; });
  var h = '<div class="split" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px">'+
    '<div><h2 class="tit">Personal</h2>'+
    '<p class="sub">Mozos y cocina de '+esc(sedeDe(V.sede).nombre)+'. Cada cuenta nueva recibe un código para que la persona elija su contraseña.</p></div>'+
    '<button class="btn" id="btnNuevoUsuario" type="button">+ Nueva cuenta</button>'+
    '</div>';
  var bloqueadas = lista.filter(function(u){ return u.estadoCuenta==="BLOQUEADA"; }).length;
  if(bloqueadas) h += '<div class="aviso rojo">'+bloqueadas+' cuenta(s) bloqueada(s). Con «Restablecer acceso» se desbloquean y la persona elige una contraseña nueva.</div>';
  if(!lista.length) return h + '<div class="card"><div class="vacio">Todavía no hay cuentas de personal. Pulsa «+ Nueva cuenta».</div></div>';
  h += tablaCuentas(lista);
  return h;
}

/* ── Historial de pedidos ── */
var ESTADO_PED = {ABIERTA:["En curso","b-prep"], POR_COBRAR:["Por cobrar","b-pend"], CERRADA:["Cobrado","b-listo"], ANULADA:["Anulado","b-inactivo"]};
function cargarPedidos(){
  var p = V.ped;
  if(!p.desde) p.desde = hoyISO();
  if(!p.hasta) p.hasta = p.desde;
  var sede = esSuper() ? (p.sede || 1) : V.sede;
  var clave = [sede, p.desde, p.hasta, p.q, p.estado, p.mozo].join("|");
  if(p.clave === clave || p.cargando) return;
  p.cargando = true; p.error = "";
  var qs = "desde="+p.desde+"&hasta="+p.hasta+"&sede="+sede+(p.q?"&q="+encodeURIComponent(p.q):"")+
    (p.estado?"&estado="+p.estado:"")+(p.mozo?"&mozo="+p.mozo:"");
  API.req("/api/pedidos?"+qs).then(function(r){
    p.cargando = false; p.clave = clave;
    if(r && r.ok){ p.res = r; } else { p.res = null; p.error = API.ultimoError || "No se pudo cargar el historial."; }
    render();
  });
}
function rangoPedidos(id){
  var p = V.ped;
  if(id==="hoy"){ p.desde = p.hasta = hoyISO(); }
  if(id==="ayer"){ p.desde = p.hasta = menosDias(1); }
  if(id==="7"){ p.desde = menosDias(6); p.hasta = hoyISO(); }
  if(id==="30"){ p.desde = menosDias(29); p.hasta = hoyISO(); }
  render();
}
function tabPedidos(){
  cargarPedidos();
  var p = V.ped, r = p.res;
  var mozos = esSuper() ? [] : (S.usuarios||[]).filter(function(u){ return u.rol==="MOZO" || u.rol==="ADMIN"; });
  var h = '<h2 class="tit">Historial de pedidos</h2><p class="sub">'+
    (esSuper() ? 'Elige la sede y el rango de fechas.' : esc(sedeDe(V.sede).nombre)+' · busca por código, mesa, mozo o plato.')+'</p>';
  h += '<div class="card" style="margin-bottom:16px"><div class="filtros">'+
    (esSuper() ? '<div><label for="pedSede">Sede</label><select id="pedSede">'+SEDES.map(function(sd){
      return '<option value="'+sd.id+'"'+(Number(p.sede)===sd.id?' selected':'')+'>'+esc(sd.nombre)+(sd.activa===false?' (inactiva)':'')+'</option>'; }).join("")+'</select></div>' : '')+
    '<div><label for="pedDesde">Desde</label><input type="date" id="pedDesde" value="'+esc(p.desde)+'" max="'+hoyISO()+'"></div>'+
    '<div><label for="pedHasta">Hasta</label><input type="date" id="pedHasta" value="'+esc(p.hasta)+'" max="'+hoyISO()+'"></div>'+
    '<div style="flex:1.5; min-width:200px"><label for="pedQ">Código, mesa, mozo o plato</label><input type="search" id="pedQ" value="'+esc(p.q)+'" placeholder="Ej. SP-261124-0012, Mesa 04, rachi"></div>'+
    '<div><label for="pedEstado">Estado</label><select id="pedEstado"><option value="">Todos</option>'+
      Object.keys(ESTADO_PED).map(function(k){ return '<option value="'+k+'"'+(p.estado===k?' selected':'')+'>'+ESTADO_PED[k][0]+'</option>'; }).join("")+'</select></div>'+
    (mozos.length ? '<div><label for="pedMozo">Mozo</label><select id="pedMozo"><option value="">Todos</option>'+
      mozos.map(function(u){ return '<option value="'+u.id+'"'+(String(p.mozo)===String(u.id)?' selected':'')+'>'+esc(u.nombre)+'</option>'; }).join("")+'</select></div>' : '')+
    '</div><div class="split" style="margin-top:10px">'+
    '<button class="btn o sm" type="button" data-ped-rango="hoy">Hoy</button>'+
    '<button class="btn o sm" type="button" data-ped-rango="ayer">Ayer</button>'+
    '<button class="btn o sm" type="button" data-ped-rango="7">Últimos 7 días</button>'+
    '<button class="btn o sm" type="button" data-ped-rango="30">Últimos 30 días</button></div></div>';
  if(p.error) return h + '<div class="aviso rojo">'+esc(p.error)+'</div>';
  if(!r) return h + '<div class="card"><div class="vacio">Cargando…</div></div>';
  var rs = r.resumen;
  h += '<div class="g g-kpi">'+kpi(rs.pedidos,"Pedidos")+kpi(rs.cobrados,"Cobrados")+kpi(sol(rs.vendido),"Vendido",true)+
    kpi(rs.cobrados?sol(rs.vendido/rs.cobrados):sol(0),"Ticket promedio")+kpi(rs.abiertos,"En curso")+kpi(rs.anulados,"Anulados")+'</div>';
  if(!r.pedidos.length) return h + '<div class="card mt"><div class="vacio">No hay pedidos con esos filtros.</div></div>';
  h += '<div class="tw mt"><table><thead><tr><th>Código</th><th>Fecha</th><th>Atención</th><th>Mozo</th><th class="num">Ítems</th>'+
    '<th class="num">Total</th><th>Estado</th><th>Comprobante</th><th></th></tr></thead><tbody>';
  r.pedidos.forEach(function(x){
    var e = ESTADO_PED[x.estado] || [x.estado, "b-entr"];
    h += '<tr><td><b class="cod-ped">'+esc(x.codigo||"—")+'</b></td><td>'+fechaCorta(x.abiertaEn)+(x.cerradaEn?' <span class="muted">→ '+hora(x.cerradaEn)+'</span>':'')+'</td>'+
      '<td>'+esc(x.destino)+(x.comensales?' <span class="muted">· '+x.comensales+' pers.</span>':'')+'</td><td>'+esc(x.mozo)+'</td>'+
      '<td class="num">'+x.items+'</td><td class="num"><b>'+sol(x.total)+'</b></td>'+
      '<td><span class="badge '+e[1]+'">'+e[0]+'</span></td>'+
      '<td>'+(x.comprobante?esc(x.comprobante.numero)+' <span class="muted">· '+esc(x.comprobante.metodos.join(" + "))+'</span>':'<span class="muted">—</span>')+'</td>'+
      '<td style="text-align:right"><button class="btn o sm" type="button" data-ver-ped="'+x.id+'">Ver</button></td></tr>';
  });
  h += '</tbody></table></div>';
  if(r.hayMas) h += '<p class="muted mini mt">Se muestran los 500 más recientes. Acota el rango de fechas para ver el resto.</p>';
  return h;
}
function modalPedido(id){
  var x = ((V.ped.res && V.ped.res.pedidos) || []).filter(function(p){ return Number(p.id)===Number(id); })[0];
  if(!x) return;
  abrirModal("Pedido "+(x.codigo||""), '<div class="vacio">Cargando…</div>', '<button class="btn o" type="button" id="pdX">Cerrar</button>');
  el("pdX").addEventListener("click", cerrarModal);
  API.req("/api/pedidos/"+id).then(function(r){
    if(!el("pdX")) return;
    if(!r || !r.ok){ document.querySelector("#modal .mb").innerHTML = '<div class="aviso rojo">'+esc(API.ultimoError||"No se pudo cargar.")+'</div>'; return; }
    var e = ESTADO_PED[x.estado] || [x.estado, "b-entr"];
    var h = '<div class="split" style="justify-content:space-between; margin-bottom:10px"><div><b>'+esc(x.destino)+'</b> · '+esc(x.mozo)+
      '<div class="muted mini">Abierto '+fechaCorta(x.abiertaEn)+(x.cerradaEn?' · cerrado '+fechaCorta(x.cerradaEn):'')+'</div></div>'+
      '<span class="badge '+e[1]+'">'+e[0]+'</span></div>';
    r.rondas.forEach(function(g){
      h += '<div class="lbl" style="margin:12px 0 4px">Ronda '+g.n+' · '+hora(g.hora)+' · '+esc(g.mozo)+'</div>';
      g.items.forEach(function(i){
        h += '<div class="tk-row"><span class="q">'+i.cant+'×</span><span class="n">'+esc(i.nombre)+
          (i.obs?'<em>« '+esc(i.obs)+' »</em>':'')+'<em>'+badge(i.estado)+(i.motivo?' <span class="muted">('+esc(i.motivo)+')</span>':'')+'</em></span>'+
          '<span>'+(i.precioDef && i.estado!=="ANULADO" ? sol((i.precio||0)*i.cant) : '<span class="muted">—</span>')+'</span></div>';
      });
    });
    h += '<div class="tk-tot"><span>Total</span><span>'+sol(x.total)+'</span></div>';
    if(x.comprobante) h += '<p class="muted mini mt">'+esc(x.comprobante.tipo)+' '+esc(x.comprobante.numero)+' · '+esc(x.comprobante.metodos.join(" + "))+'</p>';
    document.querySelector("#modal .mb").innerHTML = h;
  });
}

/* Auditoría: se busca en la base de datos por rango de fechas (y texto opcional).
   Por defecto muestra el día de hoy. */
function rangoAud(){
  var f = V.aud;
  if(!f.desde) f.desde = hoyISO();
  if(!f.hasta) f.hasta = f.desde;
  if(f.hasta < f.desde){ var t = f.desde; f.desde = f.hasta; f.hasta = t; }
  var d = new Date(f.desde+"T00:00:00").getTime();
  var h = new Date(f.hasta+"T00:00:00").getTime() + 86400000;   // hasta incluye todo ese día
  return {desde:d, hasta:h, clave:d+"|"+h+"|"+f.q.trim().toLowerCase()+"|"+((S.auditoria||[]).length)};
}
function cargarAuditoria(){
  var r = rangoAud(), f = V.aud;
  if(f.cargando && f.clave===r.clave) return;
  f.clave = r.clave; f.cargando = true; f.error = false;
  API.buscarAuditoria(r.desde, r.hasta, f.q.trim()).then(function(res){
    if(f.clave !== r.clave) return;           // llegó tarde: ya se pidió otro rango
    f.cargando = false;
    if(res && res.ok){ f.res = res; } else { f.res = null; f.error = true; }
    if(V.vista==="admin" && V.tab==="aud"){
      // Si estaba escribiendo en el buscador, el cursor se queda donde estaba
      var foco = document.activeElement && document.activeElement.id==="audQ" ? el("audQ").selectionStart : -1;
      render();
      var n = el("audQ");
      if(foco>=0 && n){ n.focus(); try{ n.setSelectionRange(foco, foco); }catch(e){} }
    }
  });
}
function tabAud(){
  var f = V.aud, r = rangoAud();
  if(f.clave !== r.clave) cargarAuditoria();
  var h = '<h2 class="tit">Auditoría</h2><p class="sub">Toda acción sensible queda registrada en la base de datos con usuario y hora.</p>';
  h += '<div class="card" style="margin-bottom:16px"><div class="lbl">Buscar por fecha</div>'+
    '<div class="filtros">'+
    '<div><label>Desde</label><input type="date" id="audDesde" value="'+esc(f.desde)+'" max="'+hoyISO()+'"></div>'+
    '<div><label>Hasta</label><input type="date" id="audHasta" value="'+esc(f.hasta)+'" max="'+hoyISO()+'"></div>'+
    '<div style="flex:1.6; min-width:190px"><label>Usuario, acción o detalle (opcional)</label>'+
      '<input type="search" id="audQ" value="'+esc(f.q)+'" placeholder="Ej. Carlos, anulado, Mesa 04"></div>'+
    '</div><div class="split" style="margin-top:10px">'+
    '<button class="btn o sm" type="button" data-aud-rango="0">Hoy</button>'+
    '<button class="btn o sm" type="button" data-aud-rango="1">Ayer</button>'+
    '<button class="btn o sm" type="button" data-aud-rango="7">Últimos 7 días</button>'+
    '<button class="btn o sm" type="button" data-aud-rango="30">Últimos 30 días</button></div></div>';

  var titulo = f.desde===f.hasta ? fechaLarga(f.desde) : fechaLarga(f.desde)+' al '+fechaLarga(f.hasta);
  if(f.error) return h + '<div class="card"><div class="vacio">No se pudo cargar la auditoría. Revisa la conexión e inténtalo otra vez.</div></div>';
  if(!f.res) return h + '<div class="card"><div class="vacio">Buscando movimientos del '+esc(titulo)+'…</div></div>';
  var lista = f.res.registros;
  h += '<p class="sub" style="margin:0 0 8px">'+lista.length+' movimiento(s) · '+esc(titulo)+(f.q.trim()?' · «'+esc(f.q.trim())+'»':'')+
    (f.cargando ? ' · actualizando…' : '')+'</p>';
  if(f.res.hayMas) h += '<div class="aviso">Se muestran los 500 movimientos más recientes de este rango. Acorta las fechas para ver el resto.</div>';
  if(!lista.length) return h + '<div class="card"><div class="vacio">No hay movimientos en esas fechas.</div></div>';
  h += '<div class="tw"><table><thead><tr><th>Hora</th><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>';
  lista.forEach(function(a){
    h += '<tr><td>'+hora(a.cuando)+'</td><td class="muted">'+fechaCorta(a.cuando)+'</td><td'+(a.ip?' title="Desde '+esc(a.ip)+'"':'')+'>'+esc(a.usuario)+'</td><td><b>'+esc(a.accion)+'</b></td><td>'+esc(a.detalle)+'</td></tr>';
  });
  return h + '</tbody></table></div>';
}
function fechaLarga(iso){
  var p = String(iso).split("-");
  var meses = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  return p.length===3 ? Number(p[2])+" "+meses[Number(p[1])-1]+" "+p[0] : iso;
}

/* ══════════════════ MODALES ══════════════════ */
function cerrarModal(){ el("modal").innerHTML=""; }
function abrirModal(titulo, cuerpo, pie, ancho){
  el("modal").innerHTML = '<div class="ov" id="ov"><div class="modal'+(ancho?" wide":"")+'">'+
    '<div class="mh"><h3>'+esc(titulo)+'</h3><button type="button" id="mX">✕</button></div>'+
    '<div class="mb">'+cuerpo+'</div>'+(pie?'<div class="mf">'+pie+'</div>':'')+'</div></div>';
  el("mX").addEventListener("click", cerrarModal);
  el("ov").addEventListener("click", function(e){ if(e.target.id==="ov") cerrarModal(); });
}

function modalFueraCarta(){
  abrirModal("Pedido fuera de carta",
    '<div class="aviso"><b>Consulta el precio con el administrador</b> antes de anotarlo.</div>'+
    '<div class="f-row"><label for="fcTxt">¿Qué pidió el cliente?</label>'+
    '<input id="fcTxt" placeholder="Ej. Rachi con mollejitas" autocomplete="off" maxlength="60"></div>'+
    '<div class="split"><div class="f-row" style="flex:1"><label for="fcPre">Precio unitario (S/)</label>'+
    '<input id="fcPre" type="number" min="0.5" step="0.5" inputmode="decimal" placeholder="0.00"></div>'+
    '<div class="f-row" style="flex:1"><label for="fcCant">Cantidad</label><input id="fcCant" type="number" value="1" min="1" max="50"></div></div>'+
    '<div class="f-row"><label for="fcObs">Nota para cocina (opcional)</label><input id="fcObs" autocomplete="off" maxlength="120">'+chipsNota()+'</div>'+
    '<div class="err" id="fcErr"></div>',
    '<button class="btn o" type="button" id="fcNo">Cancelar</button>'+
    '<button class="btn" type="button" id="fcOk">Agregar a la ronda</button>');
  el("fcNo").addEventListener("click", cerrarModal);
  enlazarChipsNota("fcObs");
  el("fcOk").addEventListener("click", function(){
    var t = el("fcTxt").value.trim(), pr = parseFloat(el("fcPre").value), c = parseInt(el("fcCant").value, 10) || 1;
    if(!t){ el("fcTxt").focus(); return; }
    if(!(pr > 0)){ el("fcErr").textContent = "Pon el precio que te indicó el administrador."; el("fcPre").focus(); return; }
    V.borrador.push({pid:null, libre:t, precio:Math.round(pr*100)/100, cant:Math.min(Math.max(c,1),50), obs:el("fcObs").value.trim()||null});
    cerrarModal(); render();
  });
}

var NOTAS_RAPIDAS = ["Sin ají","Poco ají","Sin sal","Poca sal","Bien cocido","Término medio","Sin cebolla","Para llevar"];
function chipsNota(){
  return '<div class="notas-r" id="notasR">'+NOTAS_RAPIDAS.map(function(n){
    return '<button type="button" data-nr="'+esc(n)+'">'+esc(n)+'</button>';
  }).join("")+'</div>';
}
/* Tocar una nota la agrega al texto; tocarla otra vez la quita */
function enlazarChipsNota(inputId){
  var box = el("notasR"), inp = el(inputId);
  if(!box || !inp) return;
  function marcar(){
    [].forEach.call(box.children, function(b){
      b.setAttribute("aria-pressed", inp.value.toLowerCase().indexOf(b.dataset.nr.toLowerCase())>=0);
    });
  }
  box.addEventListener("click", function(e){
    var b = e.target.closest("[data-nr]"); if(!b) return;
    var partes = inp.value.split(",").map(function(x){ return x.trim(); }).filter(Boolean);
    var k = partes.map(function(x){ return x.toLowerCase(); }).indexOf(b.dataset.nr.toLowerCase());
    if(k>=0) partes.splice(k,1); else partes.push(b.dataset.nr);
    inp.value = partes.join(", ");
    marcar();
  });
  inp.addEventListener("input", marcar);
  marcar();
}

function modalNota(idx){
  var b = V.borrador[idx];
  abrirModal("Nota para cocina",
    '<div class="f-row"><label>'+esc(b.pid?prod(b.pid).nombre:b.libre)+'</label>'+
    '<input id="ntTxt" value="'+esc(b.obs||"")+'" placeholder="Ej. uno sin mucha sal" autocomplete="off">'+chipsNota()+'</div>',
    '<button class="btn o" type="button" id="ntNo">Cancelar</button>'+
    '<button class="btn" type="button" id="ntOk">Guardar</button>');
  el("ntNo").addEventListener("click", cerrarModal);
  enlazarChipsNota("ntTxt");
  el("ntOk").addEventListener("click", function(){
    b.obs = el("ntTxt").value.trim()||null; cerrarModal(); render();
  });
}

function buscarItem(id){
  var r = null;
  S.atenciones.forEach(function(a){ itemsDe(a).forEach(function(i){ if(Number(i.id)===Number(id)) r = {it:i, at:a}; }); });
  return r;
}
/* Cancelar un pedido ya tomado: porque no hay, porque el cliente lo cambió u otro motivo. */
function modalCancelar(ids){
  var sel = ids.map(buscarItem).filter(function(x){
    return x && x.it.estado!=="ENTREGADO" && x.it.estado!=="ANULADO";
  });
  if(!sel.length) return;
  var enCocina = sel.filter(function(x){ return x.it.estado!=="PENDIENTE"; });
  var esAdm = V.user.rol==="ADMIN";
  abrirModal("¿Deseas cancelar un pedido ya tomado?",
    '<div class="aviso">Esta solicitud será informada a administración por medio de una notificación.</div>'+
    '<div style="margin:10px 0">'+sel.map(function(x){
      return '<div class="tk-row"><span class="q">'+x.it.cant+'×</span><span class="n">'+esc(x.it.nombre)+
        '<em>'+esc(destino(x.at))+'</em></span><span>'+badge(x.it.estado)+'</span></div>';
    }).join("")+'</div>'+
    (enCocina.length && !esAdm ? '<div class="aviso" style="border-color:var(--rojo)">'+enCocina.length+
      ' ítem(s) ya están en cocina: quedarán a la espera de que administración apruebe la cancelación.</div>' : '')+
    '<div class="f-row"><label>¿Por qué se cancela?</label>'+
      '<div class="split" id="cnMots">'+
        ['No hay (se acabó)','El cliente cambió su pedido','Otro motivo'].map(function(m, k){
          return '<button type="button" class="btn sm'+(k?' o':'')+'" data-mot="'+(k===2?'otro':esc(m))+'" aria-pressed="'+(k===0)+'">'+esc(m)+'</button>';
        }).join('')+
      '</div>'+
      '<input id="cnOtro" placeholder="Escribe el motivo" autocomplete="off" style="margin-top:8px; display:none"></div>'+
    '<label id="cnAgotBox" style="display:flex; gap:8px; align-items:center; font-size:14px; cursor:pointer">'+
      '<input type="checkbox" id="cnAgot" checked style="width:auto"> Marcar también como <b>agotado</b> en la carta</label>',
    '<button class="btn o" type="button" id="cnNo">No, volver</button>'+
    '<button class="btn" type="button" id="cnOk" style="background:var(--rojo)">Sí, cancelar pedido</button>');
  var motSel = "No hay (se acabó)";
  el("cnMots").addEventListener("click", function(e){
    var b = e.target.closest("[data-mot]"); if(!b) return;
    motSel = b.dataset.mot;
    [].forEach.call(el("cnMots").children, function(x){
      var on = x===b; x.setAttribute("aria-pressed", on); x.classList.toggle("o", !on);
    });
    el("cnOtro").style.display = motSel==="otro" ? "" : "none";
    el("cnAgotBox").style.display = motSel==="No hay (se acabó)" ? "flex" : "none";
    if(motSel==="otro") el("cnOtro").focus();
  });
  el("cnNo").addEventListener("click", cerrarModal);
  el("cnOk").addEventListener("click", async function(){
    var motivo = motSel;
    if(motivo==="otro"){
      motivo = el("cnOtro").value.trim();
      if(!motivo){ el("cnOtro").focus(); return; }
    }
    var btn = el("cnOk"); btn.disabled = true;
    if(motivo==="No hay (se acabó)" && el("cnAgot").checked){
      var vistos = {};
      sel.forEach(function(x){
        var pr = x.it.productoId ? prod(x.it.productoId) : null;
        if(pr && pr.estado==="ACTIVO" && !vistos[pr.id]){ vistos[pr.id] = 1; marcarAgotado(pr, "AGOTADO", true); }
      });
    }
    var res = await API.cancelarItems(sel.map(function(x){ return Number(x.it.id); }), motivo);
    cerrarModal();
    if(!res || !res.ok){ toast("No se pudo cancelar", "Revisa la conexión e inténtalo otra vez.", true); return; }
    if(res.anulados && res.anulados.length) toast("Pedido cancelado", res.anulados.length+" ítem(s) anulados · administración fue notificada", true);
    if(res.solicitados && res.solicitados.length) toast("Solicitud enviada", res.solicitados.length+" ítem(s) en cocina esperan aprobación de administración");
    if(motivo==="El cliente cambió su pedido") toast("Elige el reemplazo", "Agrégalo desde la carta y envíalo a cocina.");
    await API.sincronizar(true);
  });
}

async function resolverNotif(id, accion){
  if(accion==="APROBAR" && !confirm("¿Aprobar la cancelación? Los ítems se anularán y no se cobrarán.")) return;
  var r = await API.resolverNotificacion(id, accion);
  if(!r || !r.ok){ toast("No se pudo guardar", "Inténtalo otra vez.", true); return; }
  toast(accion==="APROBAR" ? "Cancelación aprobada" : accion==="RECHAZAR" ? "Cancelación rechazada" : "Notificación vista", "");
  await API.sincronizar(true);
}

function modalLlevar(){
  abrirModal("Pedido para llevar",
    '<div class="f-row"><label>Nombre de quien recoge</label>'+
    '<input id="llNom" placeholder="Ej. José" autocomplete="off"></div>'+
    '<div class="aviso">Se usa para llamarlo cuando esté listo.</div>',
    '<button class="btn o" type="button" id="llNo">Cancelar</button>'+
    '<button class="btn" type="button" id="llOk">Abrir pedido</button>');
  el("llNo").addEventListener("click", cerrarModal);
  el("llOk").addEventListener("click", function(){
    var n = el("llNom").value.trim();
    if(!n){ el("llNom").focus(); return; }
    var at = abrirAtencion(null, V.user.id, null, Date.now(), n);
    at.sede = V.sede;
    var local = at.id;
    at._listo = API.abrirAtencion(null, V.user.id, null, n, V.sede).then(function(res){
      if(res && res.id){ at.id = Number(res.id); if(Number(V.mesaId)===Number(local)) V.mesaId = at.id; }
      return res;
    });
    cerrarModal(); V.mesaId = at.id; V.mesaRef = null; V.borrador=[]; V.vista="mesa"; render();
  });
}

function modalPrecios(atId){
  var at = S.atenciones.filter(function(a){return a.id===atId;})[0];
  var pend = sinPrecio(at);
  var c = '<div class="aviso">Estos ítems los pidió el cliente fuera de carta. Ponles precio para poder cobrar.</div>';
  pend.forEach(function(i){
    c += '<div class="f-row"><label>'+esc(destino(at))+' · '+i.cant+'× '+esc(i.nombre)+
      (i.obs?' <span class="muted">« '+esc(i.obs)+' »</span>':'')+'</label>'+
      '<input type="number" min="1" step="0.5" placeholder="Precio unitario en soles" data-pi="'+i.id+'"></div>';
  });
  abrirModal("Poner precio", c,
    '<button class="btn o" type="button" id="pcNo">Cancelar</button>'+
    '<button class="btn" type="button" id="pcOk">Guardar precios</button>');
  el("pcNo").addEventListener("click", cerrarModal);
  el("pcOk").addEventListener("click", function(){
    var faltan = false;
    var preciosArr = [];
    Array.prototype.forEach.call(document.querySelectorAll("[data-pi]"), function(inp){
      var v = parseFloat(inp.value);
      if(!(v>0)){ faltan = true; inp.style.borderColor="var(--rojo)"; return; }
      var it = pend.filter(function(x){return x.id===+inp.dataset.pi;})[0];
      it.precio = v; it.precioDef = true;
      preciosArr.push({ id: it.id, precio: v });
      auditar("Precio asignado", it.nombre+" → "+sol(v)+" ("+destino(at)+")");
    });
    if(faltan) return;
    API.asignarPrecios(preciosArr, V.user ? V.user.nombre : "Sistema");
    cerrarModal(); toast("Precios guardados","La cuenta ya se puede cobrar."); render();
  });
}

function modalCobrar(atId){
  if(!cajaAbierta(V.sede)){
    toast("Caja cerrada", "Abre la caja de esta sede antes de cobrar.", true);
    return modalAbrirCaja();
  }
  var at = S.atenciones.filter(function(a){return a.id===atId;})[0];
  var se = sinEntregar(at);
  var total = totalAtencion(at);
  var c = '';
  if(se.length) c += '<div class="aviso rojo"><b>Ojo:</b> '+se.length+' ítem(s) todavía no se entregan. '+
    'Puedes cobrar igual, pero revisa con el mozo.</div>';
  c += '<div class="f-row"><label>Tipo de comprobante</label><div class="radio">'+
    '<label><input type="radio" name="tc" value="BOLETA" checked> Boleta</label>'+
    '<label><input type="radio" name="tc" value="FACTURA"> Factura</label>'+
    '<label><input type="radio" name="tc" value="NOTA_INTERNA"> Nota interna</label></div></div>';
  c += '<div class="f-row"><label>Datos del cliente (opcional)</label><div class="radio">'+
    '<label><input type="radio" name="dc" value="no" checked> Sin datos</label>'+
    '<label><input type="radio" name="dc" value="si"> Con nombre y documento</label></div></div>';
  c += '<div id="boxCli" style="display:none">'+
    '<div class="f-row"><label>Nombre o razón social · escribe para buscar clientes anteriores</label>'+
    '<input id="cliNom" list="dlCli" autocomplete="off"><datalist id="dlCli">'+clientesConocidos().map(function(k){
      return '<option value="'+esc(k.nombre)+'">'+esc(k.tipo+' '+k.num)+'</option>'; }).join("")+'</datalist></div>'+
    '<div class="f-row"><label>Documento</label><div class="split">'+
    '<select id="cliTipo" style="width:110px"><option>DNI</option><option>RUC</option><option>CE</option></select>'+
    '<input id="cliNum" style="flex:1" autocomplete="off" placeholder="Número"></div></div></div>';
  c += '<div class="f-row"><label>Pago · puedes combinar métodos (ej. Efectivo + Yape)</label>'+
    '<div id="pgRows"></div>'+
    '<button type="button" class="btn o sm" id="pgAdd" style="margin-top:6px">+ Otro método</button>'+
    '<div id="pgRes" style="margin-top:8px; font-size:14px"></div></div>';
  c += '<div class="card" style="background:var(--crema-2)"><div class="split" style="justify-content:space-between">'+
    '<span class="lbl">Total a cobrar</span><b style="font-family:Alfa Slab One,serif; font-size:24px">'+sol(total)+'</b></div>'+
    '<div class="muted" style="font-size:12.5px; margin-top:6px">Incluye IGV. La boleta no lo desglosa.</div></div>';
  abrirModal("Cobrar · "+destino(at), c,
    '<button class="btn o" type="button" id="cbNo">Cancelar</button>'+
    '<button class="btn g" type="button" id="cbOk">Emitir y cobrar</button>');
  el("cbNo").addEventListener("click", cerrarModal);
  var pagosM = [{metodo:"Efectivo", monto:total}];
  function r2(n){ return Math.round(n*100)/100; }
  function cuentas(){
    var suma = r2(pagosM.reduce(function(s,p){ return s+(Number(p.monto)||0); },0));
    var efectivo = r2(pagosM.filter(function(p){return p.metodo==="Efectivo";}).reduce(function(s,p){ return s+(Number(p.monto)||0); },0));
    return {suma:suma, falta:r2(total-suma), vuelto:r2(Math.max(0, suma-total)), efectivo:efectivo};
  }
  function pintarResumen(){
    var k = cuentas(), h;
    if(k.falta > 0.005) h = '<b style="color:var(--rojo)">Falta cobrar '+sol(k.falta)+'</b>';
    else if(k.vuelto > 0.005 && k.vuelto > k.efectivo + 0.005) h = '<b style="color:var(--rojo)">Solo el efectivo puede dar vuelto. Ajusta los montos.</b>';
    else if(k.vuelto > 0.005) h = '<b style="color:var(--verde)">Vuelto: '+sol(k.vuelto)+'</b>';
    else h = '<b style="color:var(--verde)">Pago completo ✓</b>';
    if(pagosM.length>1) h = pagosM.map(function(p){ return esc(p.metodo)+' '+sol(Number(p.monto)||0); }).join(' + ')+' · '+h;
    el("pgRes").innerHTML = h;
  }
  function pintarPagos(){
    el("pgRows").innerHTML = pagosM.map(function(p, i){
      return '<div class="split" style="margin-bottom:6px; flex-wrap:nowrap">'+
        '<select data-pm="'+i+'" style="width:150px">'+METODOS.map(function(m){
          return '<option'+(m===p.metodo?' selected':'')+'>'+m+'</option>'; }).join("")+'</select>'+
        '<input data-pv="'+i+'" type="number" step="0.5" min="0" value="'+p.monto+'" style="flex:1">'+
        (pagosM.length>1 ? '<button type="button" class="btn o sm" data-px="'+i+'" title="Quitar">✕</button>' : '')+
        '</div>';
    }).join("");
    pintarResumen();
  }
  el("pgRows").addEventListener("input", function(e){
    var i = e.target.dataset.pv; if(i===undefined) return;
    pagosM[+i].monto = parseFloat(e.target.value)||0; pintarResumen();
  });
  el("pgRows").addEventListener("change", function(e){
    var i = e.target.dataset.pm; if(i===undefined) return;
    pagosM[+i].metodo = e.target.value; pintarResumen();
  });
  el("pgRows").addEventListener("click", function(e){
    var b = e.target.closest("[data-px]"); if(!b) return;
    pagosM.splice(+b.dataset.px, 1); pintarPagos();
  });
  el("pgAdd").addEventListener("click", function(){
    var usados = pagosM.map(function(p){ return p.metodo; });
    var libre = METODOS.filter(function(m){ return usados.indexOf(m)<0; })[0] || "Yape";
    pagosM.push({metodo:libre, monto:Math.max(0, cuentas().falta)}); pintarPagos();
  });
  pintarPagos();
  Array.prototype.forEach.call(document.getElementsByName("dc"), function(r){
    r.addEventListener("change", function(){ el("boxCli").style.display = r.value==="si"&&r.checked ? "block":"none"; });
  });
  Array.prototype.forEach.call(document.getElementsByName("tc"), function(r){
    r.addEventListener("change", function(){
      if(r.value==="FACTURA" && r.checked){
        document.querySelector('[name=dc][value=si]').checked = true;
        el("boxCli").style.display="block"; el("cliTipo").value="RUC";
      }
    });
  });
  // Buscador de clientes: al elegir un nombre o escribir un documento ya usado, se completa el resto
  function completarCliente(k){ if(!k) return; el("cliNom").value = k.nombre; el("cliTipo").value = k.tipo; el("cliNum").value = k.num; }
  el("cliNom").addEventListener("input", function(){
    var v = el("cliNom").value.trim().toLowerCase();
    completarCliente(clientesConocidos().filter(function(k){ return k.nombre.toLowerCase()===v; })[0]);
  });
  el("cliNum").addEventListener("input", function(){
    var v = el("cliNum").value.trim();
    if(v.length >= 8) completarCliente(clientesConocidos().filter(function(k){ return k.num===v; })[0]);
  });
  el("cbOk").addEventListener("click", async function(){
    var tipo = document.querySelector("[name=tc]:checked").value;
    var conD = document.querySelector("[name=dc]:checked").value==="si";
    var cli = null;
    if(conD){
      var n = el("cliNom").value.trim(), num = el("cliNum").value.trim();
      if(!n || !num){ toast("Faltan datos","Con documento, el nombre también es obligatorio.",true); return; }
      cli = {nombre:n, tipo:el("cliTipo").value, num:num};
    }
    if(tipo==="FACTURA" && (!cli || cli.tipo!=="RUC")){
      toast("Factura sin RUC","Una factura exige RUC del cliente.",true); return;
    }
    var k = cuentas();
    if(k.falta > 0.005){ toast("Pago incompleto", "Falta cobrar "+sol(k.falta)+".", true); return; }
    if(k.vuelto > k.efectivo + 0.005){ toast("Revisa los montos", "Solo el efectivo puede dar vuelto.", true); return; }
    // Lo que se registra es lo que queda en caja: el vuelto se descuenta del efectivo
    var resto = k.vuelto;
    var pagos = pagosM.map(function(p){ return {metodo:p.metodo, monto:r2(Number(p.monto)||0)}; });
    for(var j=pagos.length-1; j>=0 && resto>0.005; j--){
      if(pagos[j].metodo!=="Efectivo") continue;
      var quita = Math.min(pagos[j].monto, resto); pagos[j].monto = r2(pagos[j].monto-quita); resto = r2(resto-quita);
    }
    pagos = pagos.filter(function(p){ return p.monto > 0; });
    // Se espera la respuesta del servidor: él asigna el número (boletas y facturas llevan
    // contadores distintos) y rechaza una cuenta ya cobrada. Si no cobra, nada cambia en pantalla.
    var btn = el("cbOk"); btn.disabled = true; btn.textContent = "Cobrando…";
    var r = await API.emitirComprobante(at.id, tipo, cli, pagos, V.user ? V.user.id : 1);
    if(!r || !r.ok || !r.comprobante){
      if(API.ultimoStatus === 409 && /caja/i.test(API.ultimoError || "")){
        cerrarModal();
        toast("Caja cerrada", API.ultimoError, true);
        await API.sincronizar(true);
        return;
      }
      if(API.ultimoStatus === 409){
        cerrarModal();
        toast("Ya estaba cobrada", "Esta cuenta ya fue cobrada desde otro equipo. No se emitió otra boleta.", true);
        await API.sincronizar(true);
        return;
      }
      btn.disabled = false; btn.textContent = "Emitir y cobrar";
      toast("No se cobró", API.red ? "No hay conexión. La cuenta sigue pendiente; inténtalo de nuevo."
        : (API.ultimoError || "El servidor no registró el cobro. La cuenta sigue pendiente."), true);
      return;
    }
    var cpSrv = r.comprobante, numero = cpSrv.serie+"-"+String(cpSrv.numero).padStart(6,"0");
    cerrarModal();
    if(k.vuelto > 0.005) toast("Vuelto", "Entregar "+sol(k.vuelto)+" en efectivo");
    toast("Cobrado", destino(at)+" · "+numero+" · "+sol(total)+" · la mesa quedó libre");
    await API.sincronizar(true);
    if(S.comprobantes.some(function(x){ return Number(x.id)===Number(cpSrv.id); })) modalComprobante(Number(cpSrv.id));
    else render();
  });
}

function modalComprobante(cpId){
  var c = (V.cps || []).concat(S.comprobantes).filter(function(x){return Number(x.id)===Number(cpId);})[0];
  if(!c) return;
  var at = S.atenciones.filter(function(a){return a.id===c.atencionId;})[0];
  var t = '<div class="tick"><div class="c"><b>Anticuchería Cecis</b>'+
    esc(sedeDe(c.sede).dir)+'<br>Desde 1949</div><hr>'+
    '<div class="l"><span>'+c.tipo.replace("_"," ")+'</span><b>'+c.serie+'-'+String(c.numero).padStart(6,"0")+'</b></div>'+
    '<div class="l"><span>Fecha</span><span>'+fechaDia(c.emitidoEn)+' '+hora(c.emitidoEn)+'</span></div>'+
    '<div class="l"><span>Atención</span><span>'+esc(at?destino(at):(c.destino||"—"))+'</span></div>'+
    (c.pedido||(at&&at.codigo) ? '<div class="l"><span>Pedido</span><span>'+esc(c.pedido||at.codigo)+'</span></div>' : '')+
    (c.cliente? '<div class="l"><span>Cliente</span><span>'+esc(c.cliente.nombre)+'</span></div>'+
                '<div class="l"><span>'+c.cliente.tipo+'</span><span>'+esc(c.cliente.num)+'</span></div>' : '')+
    '<hr>';
  c.lineas.forEach(function(l){
    t += '<div class="l"><span>'+l.cant+'× '+esc(l.nombre)+'</span><span>'+sol(l.importe)+'</span></div>';
  });
  t += '<hr><div class="l tot"><span>Total</span><span>'+sol(c.total)+'</span></div>';
  c.pagos.forEach(function(p){ t += '<div class="l"><span>'+esc(p.metodo)+'</span><span>'+sol(p.monto)+'</span></div>'; });
  t += '<div class="fin">Comprobante interno · no válido ante SUNAT<br>¡Gracias por su visita!</div></div>';
  abrirModal("Comprobante", t,
    '<button class="btn o" type="button" id="cpX">Cerrar</button>'+
    '<button class="btn" type="button" data-imprimir="1">Imprimir</button>');
  el("cpX").addEventListener("click", cerrarModal);
}

// Reduce la foto en el navegador (lado mayor <= max px) y la devuelve como data URL JPEG,
// lista para guardarse en la columna producto.imagen_url.
function reducirFoto(file, max, calidad){
  return new Promise(function(resolve, reject){
    var lector = new FileReader();
    lector.onerror = reject;
    lector.onload = function(){
      var img = new Image();
      img.onerror = reject;
      img.onload = function(){
        var k = Math.min(1, max / Math.max(img.width, img.height));
        var w = Math.max(1, Math.round(img.width*k)), h = Math.max(1, Math.round(img.height*k));
        var cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        var cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, h); // fondo blanco para PNG transparentes
        cx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL("image/jpeg", calidad));
      };
      img.src = lector.result;
    };
    lector.readAsDataURL(file);
  });
}

function guardarProdServidor(p){
  API.guardarProducto(p).then(function(r){
    if(!r && API.isPostgres) toast("No se guardó en la base de datos", "Revisa la conexión e inténtalo de nuevo.", true);
  });
}

function modalProducto(pid){
  var p = pid ? prod(pid) : null;
  var nuevo = !p;
  var c = '';
  if(!nuevo && vecesVendido(p.id)){
    c += '<div class="aviso">Este producto ya se vendió '+vecesVendido(p.id)+' vez(ces). '+
      'Cambiar el nombre o el precio no afecta las boletas ya emitidas.</div>';
  }
  c += '<div class="f-row"><label>Nombre</label><input id="pNom" value="'+esc(p?p.nombre:"")+'" placeholder="Ej. Anticucho de pollo"></div>';
  c += '<div class="f-row"><label>Descripción corta</label><input id="pDesc" value="'+esc(p?(p.desc||""):"")+'" placeholder="Ej. Incluye papas"></div>';
  c += '<div class="f-row"><label>Categoría</label><select id="pCat">'+
    S.cats.map(function(x){ return '<option value="'+x.id+'"'+(p&&p.cat===x.id?" selected":"")+'>'+esc(x.nombre)+'</option>'; }).join("")+
    '<option value="nueva">+ Nueva categoría…</option></select></div>';
  c += '<div class="f-row" id="rowCatNueva" style="display:none"><label>Nombre de la categoría nueva</label>'+
       '<input id="pCatNueva" placeholder="Ej. Postres"></div>';
  c += '<div class="f-row"><label>Precio en soles</label><input id="pPrecio" type="number" step="0.5" min="0" value="'+(p?p.precio:"")+'" placeholder="Déjalo vacío si aún no lo definen"></div>';
  c += '<div class="f-row"><label>¿Dónde se prepara?</label><div class="radio">'+
    '<label><input type="radio" name="pEst" value="PARRILLA"'+((!p||p.est==="PARRILLA")?" checked":"")+'> Parrilla</label>'+
    '<label><input type="radio" name="pEst" value="COCINA"'+((p&&p.est==="COCINA")?" checked":"")+'> Cocina</label>'+
    '<label><input type="radio" name="pEst" value="BARRA"'+((p&&p.est==="BARRA")?" checked":"")+'> Barra (no pasa por cocina)</label>'+
    '</div></div>';
  c += '<div class="f-row"><label>Foto del producto</label>'+
    '<div class="foto-prod">'+
      '<div class="foto-prev" id="pFotoPrev">'+(p&&p.img?'<img src="'+esc(p.img)+'" alt="">':'<span>Sin foto</span>')+'</div>'+
      '<div class="foto-acc">'+
        '<label class="btn o sm" for="pFoto" style="cursor:pointer">'+(p&&p.img?"Cambiar foto":"Subir foto")+'</label>'+
        '<input id="pFoto" type="file" accept="image/jpeg,image/png,image/webp" style="display:none">'+
        '<button class="btn o sm" type="button" id="pFotoQuitar"'+(p&&p.img?'':' style="display:none"')+'>Quitar foto</button>'+
        '<div class="muted" style="font-size:12.5px">JPG, PNG o WebP. Se reduce automáticamente.</div>'+
      '</div></div></div>';
  c += '<div class="f-row"><label>Tiempo objetivo en minutos</label><input id="pMin" type="number" min="1" max="90" value="'+(p?p.min:14)+'"></div>';
  c += '<div class="aviso" style="background:var(--verde-2); border-color:#B7E0CD; color:#0B5C42">'+
    'Sin precio, el producto se guarda como <b>archivado</b> y no se puede vender hasta que le pongas uno.</div>';
  abrirModal(nuevo?"Nuevo producto":"Editar producto", c,
    '<button class="btn o" type="button" id="prNo">Cancelar</button>'+
    '<button class="btn" type="button" id="prOk">'+(nuevo?"Crear producto":"Guardar cambios")+'</button>');
  el("prNo").addEventListener("click", cerrarModal);
  el("pCat").addEventListener("change", function(){
    el("rowCatNueva").style.display = this.value==="nueva" ? "block" : "none";
  });
  var foto = p ? (p.img||null) : null, fotoCargando = false;
  function pintarFoto(){
    el("pFotoPrev").innerHTML = foto ? '<img src="'+esc(foto)+'" alt="">' : '<span>Sin foto</span>';
    el("pFotoQuitar").style.display = foto ? "" : "none";
    document.querySelector('label[for="pFoto"]').textContent = foto ? "Cambiar foto" : "Subir foto";
  }
  el("pFoto").addEventListener("change", function(){
    var f = this.files && this.files[0];
    this.value = "";
    if(!f) return;
    if(!/^image\/(jpeg|png|webp)$/.test(f.type)){ toast("Formato no válido","Usa una foto JPG, PNG o WebP.",true); return; }
    if(f.size > 15*1024*1024){ toast("Foto muy pesada","Elige una foto de menos de 15 MB.",true); return; }
    fotoCargando = true;
    el("pFotoPrev").innerHTML = '<span>Procesando…</span>';
    reducirFoto(f, 800, 0.82).then(function(url){
      foto = url; fotoCargando = false; pintarFoto();
    }).catch(function(){
      fotoCargando = false; pintarFoto();
      toast("No se pudo leer la foto","Prueba con otra imagen.",true);
    });
  });
  el("pFotoQuitar").addEventListener("click", function(){ foto = null; pintarFoto(); });
  el("prOk").addEventListener("click", function(){
    if(fotoCargando){ toast("Espera un momento","La foto aún se está procesando.",true); return; }
    var nom = el("pNom").value.trim();
    if(!nom){ el("pNom").focus(); toast("Falta el nombre","Todo producto necesita un nombre.",true); return; }
    var catSel = el("pCat").value, catId;
    if(catSel==="nueva"){
      var cn = el("pCatNueva").value.trim();
      if(!cn){ el("pCatNueva").focus(); return; }
      catId = Math.max.apply(null, S.cats.map(function(x){return x.id;}))+1;
      S.cats.push({id:catId, nombre:cn});
      auditar("Categoría creada", cn);
    } else catId = +catSel;
    var precioTxt = el("pPrecio").value.trim();
    var precio = precioTxt==="" ? null : parseFloat(precioTxt);
    if(precio!==null && !(precio>0)){ toast("Precio inválido","Debe ser mayor que cero.",true); return; }
    var est = document.querySelector("[name=pEst]:checked").value;
    var min = parseInt(el("pMin").value,10)||14;
    if(nuevo){
      var id = Math.max.apply(null, S.productos.map(function(x){return x.id;}))+1;
      var newP = {id:id, cat:catId, nombre:nom, desc:el("pDesc").value.trim(),
        precio:precio, est:est, min:min, img:foto, estado: D.estadoSegunPrecio(precio, "ACTIVO")};
      S.productos.push(newP);
      guardarProdServidor(newP);
      auditar("Producto creado", nom+(precio===null?" (sin precio, archivado)":" · "+sol(precio)));
      toast("Producto creado", nom + (precio===null?" · queda archivado hasta que tenga precio":""));
    } else {
      var antes = p.nombre+" · "+(p.precio===null?"sin precio":sol(p.precio));
      p.nombre = nom; p.desc = el("pDesc").value.trim(); p.cat = catId;
      p.precio = precio; p.est = est; p.min = min; p.img = foto;
      if(precio===null && p.estado!=="INACTIVO") p.estado = "INACTIVO";
      p.estado = D.estadoSegunPrecio(precio, p.estado);
      guardarProdServidor(p);
      auditar("Producto editado", antes+" → "+nom+" · "+(precio===null?"sin precio":sol(precio)));
      toast("Guardado", nom);
    }
    cerrarModal(); render();
  });
}

function borrarProducto(pid){
  var p = prod(pid), v = vecesVendido(pid);
  if(D.accionAlEliminar(v) === "ARCHIVAR"){
    if(!confirm("«"+p.nombre+"» ya se vendió "+v+" vez(ces).\n\nNo se puede borrar sin romper las boletas antiguas, "+
      "pero se puede ARCHIVAR: desaparece de la carta y de la tablet del mozo.\n\n¿Archivarlo?")) return;
    p.estado = "INACTIVO";
    API.eliminarProducto(pid);
    auditar("Producto archivado", p.nombre+" ("+v+" vendidos, no se puede borrar)");
    toast("Archivado", p.nombre+" ya no aparece en la carta");
  } else {
    if(!confirm("¿Eliminar «"+p.nombre+"» de forma definitiva?\n\nNunca se ha vendido, así que se puede borrar sin romper nada.")) return;
    S.productos = S.productos.filter(function(x){return x.id!==pid;});
    API.eliminarProducto(pid);
    auditar("Producto eliminado", p.nombre+" (nunca se vendió)");
    toast("Eliminado", p.nombre, true);
  }
  render();
}

function modalPrecioProd(pid){
  var p = prod(pid);
  abrirModal("Cambiar precio · "+p.nombre,
    '<div class="aviso">Las ventas ya hechas conservan su precio. Solo cambia de aquí en adelante.</div>'+
    '<div class="f-row"><label>Precio actual</label><input value="'+p.precio+'" disabled></div>'+
    '<div class="f-row"><label>Precio nuevo</label><input id="ppNuevo" type="number" step="0.5" min="1" value="'+p.precio+'"></div>',
    '<button class="btn o" type="button" id="ppNo">Cancelar</button>'+
    '<button class="btn" type="button" id="ppOk">Guardar</button>');
  el("ppNo").addEventListener("click", cerrarModal);
  el("ppOk").addEventListener("click", function(){
    var v = parseFloat(el("ppNuevo").value);
    if(!(v>0)) return;
    auditar("Precio cambiado", p.nombre+": "+sol(p.precio)+" → "+sol(v));
    p.precio = v;
    API.guardarProducto(p);
    cerrarModal(); toast("Precio actualizado", p.nombre+" ahora "+sol(v)); render();
  });
}

function listaCuentasUI(){ return esSuper() ? ((SP && SP.cuentas) || []) : (S.usuarios || []); }
function cuentaUI(id){ return listaCuentasUI().filter(function(x){ return Number(x.id) === Number(id); })[0]; }
function rolesCreables(){
  return esSuper()
    ? [["ADMIN","Administrador (caja, carta, reportes, personal)"],["SUPERADMIN","Superadministrador (plataforma)"]]
    : [["MOZO","Mozo (toma de pedidos y salón)"],["COCINA","Cocina (pantalla de pedidos / parrilla)"]];
}
async function refrescar(){ API._ultimoHash = ""; await API.sincronizar(true); render(); }

function modalUsuario(id){
  var u = id ? cuentaUI(id) : null;
  var esNuevo = !u;
  var roles = rolesCreables();
  if(u && !roles.some(function(r){ return r[0]===u.rol; })) roles = roles.concat([[u.rol, u.rol]]);
  var sedes = SEDES.filter(function(s){ return s.activa !== false || (u && Number(u.sede)===s.id); }).map(function(s){ return '<option value="'+s.id+'" '+(u && Number(u.sede)===s.id ? 'selected' : '')+'>'+esc(s.nombre)+' · '+esc(s.dir)+'</option>'; }).join("");
  var esPropio = u && V.user && Number(u.id) === Number(V.user.id);

  var cuerpo = '<form id="fUsuario" novalidate>'+
    '<div class="f-row"><label for="uUser">Usuario (para iniciar sesión)</label>'+
    '<input id="uUser" value="'+(u ? esc(u.user) : '')+'" placeholder="Ej. luis.quispe" '+(esNuevo ? '' : 'readonly class="ro"')+' required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="32">'+
    (esNuevo ? '<div class="muted mini">3 a 32 caracteres: minúsculas, números, punto, guion o guion bajo.</div>' : '')+'</div>'+
    '<div class="f-row"><label for="uNombres">Nombres</label><input id="uNombres" value="'+(u ? esc(u.nombres || u.nombre) : '')+'" required maxlength="60"></div>'+
    '<div class="f-row"><label for="uApellidos">Apellidos</label><input id="uApellidos" value="'+(u ? esc(u.apellidos || '') : '')+'" maxlength="60"></div>'+
    '<div class="f-row"><label for="uRol">Rol</label><select id="uRol" '+(esPropio ? 'disabled' : '')+'>'+
      roles.map(function(r){ return '<option value="'+r[0]+'" '+(u && u.rol===r[0] ? 'selected' : '')+'>'+esc(r[1])+'</option>'; }).join("")+
    '</select></div>'+
    (esSuper() ? '<div class="f-row"><label for="uSede">Sede</label><select id="uSede">'+sedes+'</select>'+
      '<div class="muted mini">Un administrador solo ve y opera la sede asignada.</div></div>' : '')+
    (esNuevo ? '<div class="aviso verde">No escribas ninguna contraseña. Al crear la cuenta verás un <b>código de un solo uso</b> para entregárselo a la persona.</div>' : '')+
    '<div class="err" id="errUser" role="alert"></div>'+
    '<div class="split mt" style="justify-content:flex-end">'+
      '<button class="btn o" type="button" id="btnCancUser">Cancelar</button>'+
      '<button class="btn" type="submit">'+(esNuevo ? 'Crear cuenta' : 'Guardar cambios')+'</button>'+
    '</div></form>';

  abrirModal(esNuevo ? "Nueva cuenta" : "Editar cuenta: " + u.user, cuerpo, "", true);
  el("btnCancUser").addEventListener("click", cerrarModal);
  el("fUsuario").addEventListener("submit", async function(e){
    e.preventDefault();
    var errEl = el("errUser"); errEl.textContent = "";
    var datos = {
      id: u ? u.id : null,
      user: el("uUser").value.trim().toLowerCase(),
      nombres: el("uNombres").value.trim(),
      apellidos: el("uApellidos").value.trim(),
      rol: el("uRol").value,
      sede: el("uSede") ? parseInt(el("uSede").value, 10) : V.sede
    };
    if (!/^[a-z0-9_.-]{3,32}$/.test(datos.user)) { errEl.textContent = "Revisa el usuario: 3 a 32 caracteres, minúsculas, números, punto o guion."; return; }
    if (!datos.nombres) { errEl.textContent = "El nombre es obligatorio."; return; }
    if (esPropio) delete datos.rol;
    var btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    var res = await API.guardarUsuario(datos);
    btn.disabled = false;
    if (!res || !res.ok) { errEl.textContent = API.ultimoError || "No se pudo guardar."; return; }
    if (esNuevo && res.codigo) {
      modalCodigo(res.user, res.codigo, res.expira, "ACTIVACION");
    } else {
      toast("Cuenta actualizada", datos.user);
      cerrarModal();
    }
    refrescar();
  });
}

/* El código de un solo uso se muestra una sola vez. */
function modalCodigo(u, codigo, expira, tipo){
  var cuerpo = '<p>'+(tipo==="ACTIVACION" ? 'Cuenta creada para' : 'Acceso restablecido para')+' <b>'+esc(u.nombre || u.user)+'</b> · usuario <b>'+esc(u.user)+'</b>.</p>'+
    '<div class="codigo-box" aria-label="Código de un solo uso"><span id="codTxt">'+esc(codigo)+'</span></div>'+
    '<button class="btn o sm" type="button" id="btnCopiarCod" style="width:100%">Copiar código</button>'+
    '<ul class="pasos-olvido mt">'+
      '<li>Entrégaselo <b>en persona</b> o por un canal privado.</li>'+
      '<li>La persona entra a <b>sistema.html → «Tengo un código de activación»</b>, escribe su usuario, el código y elige su contraseña.</li>'+
      '<li>Sirve <b>una sola vez</b> y vence el <b>'+fechaHora(expira)+'</b>. Admite 5 intentos.</li>'+
    '</ul>'+
    '<div class="aviso">Esta es la única vez que verás el código. Si se pierde, genera uno nuevo con «Restablecer acceso».</div>';
  abrirModal(tipo==="ACTIVACION" ? "Código de activación" : "Código para restablecer", cuerpo, '<button class="btn" type="button" id="btnCodListo">Ya lo entregué</button>');
  el("btnCodListo").addEventListener("click", cerrarModal);
  el("btnCopiarCod").addEventListener("click", function(){
    var b = el("btnCopiarCod");
    if(navigator.clipboard) navigator.clipboard.writeText(codigo).then(function(){ b.textContent = "Copiado ✓"; }, function(){ b.textContent = "Cópialo a mano"; });
  });
}

async function restablecerUsuario(id){
  var u = cuentaUI(id);
  if (!u) return;
  var pendiente = u.estadoCuenta==="PENDIENTE" || u.estadoCuenta==="CODIGO_VENCIDO";
  var cuerpo = pendiente
    ? '<p>Se generará un código nuevo para <b>'+esc(u.user)+'</b>. El código anterior deja de servir.</p>'
    : '<p>Se hará esto con la cuenta de <b>'+esc(u.user)+'</b> ('+esc(u.nombre || u.nombres)+'):</p>'+
      '<ul class="pasos-olvido"><li>Su contraseña actual <b>deja de funcionar</b>.</li><li>Se cierran sus sesiones abiertas en todas las tablets.</li>'+
      '<li>Si estaba bloqueada, se desbloquea.</li><li>Recibirás un código de un solo uso para entregárselo.</li></ul>';
  abrirModal(pendiente ? "Nuevo código" : "Restablecer acceso", cuerpo,
    '<button class="btn o" type="button" id="btnNoRest">Cancelar</button><button class="btn" type="button" id="btnSiRest">'+(pendiente ? "Generar código" : "Restablecer")+'</button>');
  el("btnNoRest").addEventListener("click", cerrarModal);
  el("btnSiRest").addEventListener("click", async function(){
    this.disabled = true;
    var r = await API.restablecerAcceso(u.id);
    if (!r || !r.ok) { cerrarModal(); toast("No se pudo", API.ultimoError || "Revisa la conexión", true); return; }
    modalCodigo(u, r.codigo, r.expira, r.tipo);
    refrescar();
  });
}

async function toggleUsuario(id){
  var u = cuentaUI(id);
  if (!u) return;
  var activar = u.activo === false;
  var msg = activar ? "¿Reactivar la cuenta de " + u.user + "?"
                    : "¿Desactivar la cuenta de " + u.user + "?\n\nNo podrá iniciar sesión y se cerrarán sus sesiones abiertas. Su historial (pedidos, ventas, auditoría) se conserva.";
  if (!confirm(msg)) return;
  var r = await API.guardarUsuario({ id: u.id, activo: activar });
  if (!r || !r.ok) { toast("No se pudo", API.ultimoError || "Revisa la conexión", true); return; }
  toast(activar ? "Cuenta reactivada" : "Cuenta desactivada", u.user);
  refrescar();
}

/* ── Mi contraseña ── */
function modalMiPassword(){
  var cuerpo = '<form id="fMiClave" novalidate>'+
    '<input type="text" autocomplete="username" value="'+esc(V.user.user)+'" hidden>'+
    '<div class="f-row"><label for="mActual">Contraseña actual</label><input id="mActual" type="password" autocomplete="current-password" required></div>'+
    '<div class="f-row"><label for="cP1">Contraseña nueva</label><input id="cP1" type="password" autocomplete="new-password" required></div>'+
    '<div class="f-row"><label for="cP2">Repite la nueva</label><input id="cP2" type="password" autocomplete="new-password" required></div>'+
    reglasClave()+
    '<p class="muted mini">Al cambiarla se cierran tus sesiones en otros dispositivos.</p>'+
    '<div class="err" id="errMi" role="alert"></div>'+
    '<div class="split mt" style="justify-content:flex-end"><button class="btn o" type="button" id="btnCancMi">Cancelar</button><button class="btn" type="submit">Cambiar contraseña</button></div>'+
    '</form>';
  abrirModal("Mi contraseña", cuerpo);
  el("btnCancMi").addEventListener("click", cerrarModal);
  var rev = function(){ return revisarReglas(V.user.user, el("cP1").value, el("cP2").value); };
  ["cP1","cP2"].forEach(function(id){ el(id).addEventListener("input", rev); });
  el("fMiClave").addEventListener("submit", async function(e){
    e.preventDefault();
    if(!el("mActual").value){ el("errMi").textContent = "Escribe tu contraseña actual."; return; }
    if(!rev()){ el("errMi").textContent = "La contraseña nueva aún no cumple todas las reglas."; return; }
    var btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    var r = await API.cambiarMiPassword(el("mActual").value, el("cP1").value);
    btn.disabled = false;
    if(r && r.ok){ cerrarModal(); toast("Contraseña cambiada", "Tus otras sesiones se cerraron."); return; }
    el("errMi").textContent = API.ultimoError || "No se pudo cambiar la contraseña.";
  });
}

/* ── Tema y sedes que vienen del servidor ── */
function esSuper(){ return !!(V.user && V.user.rol === "SUPERADMIN"); }
function mezclar(hex, con, t){
  var a = [1,3,5].map(function(i){ return parseInt(hex.slice(i,i+2),16); });
  var b = [1,3,5].map(function(i){ return parseInt(con.slice(i,i+2),16); });
  return "#" + a.map(function(x,i){ return Math.round(x + (b[i]-x)*t).toString(16).padStart(2,"0"); }).join("");
}
function aplicarTema(t){
  if(!t || !/^#[0-9a-f]{6}$/i.test(t.primario||"")) return;
  var r = document.documentElement.style;
  r.setProperty("--ladrillo", t.primario);
  r.setProperty("--ladrillo-2", mezclar(t.primario, "#FFFFFF", 0.14));
  r.setProperty("--fuego", t.acento);
  r.setProperty("--crema", t.fondo);
  r.setProperty("--crema-2", mezclar(t.fondo, "#FFFFFF", 0.55));
  r.setProperty("--crema-3", mezclar(t.fondo, "#000000", 0.06));
  r.setProperty("--linea", mezclar(t.fondo, "#000000", 0.1));
  r.setProperty("--linea-2", mezclar(t.fondo, "#000000", 0.18));
  try{ localStorage.setItem(TEMA_KEY, JSON.stringify(t)); }catch(e){}
}
function actualizarSedes(lista){
  (lista || []).forEach(function(s){
    var local = SEDES.filter(function(x){ return x.id === Number(s.id); })[0];
    var datos = {id:Number(s.id), nombre:s.nombre, dir:s.dir, telefono:s.telefono, apertura:s.apertura, cierre:s.cierre,
      codigo:s.codigo, activa:s.activa !== false, serie:s.serie || (local && local.serie) || "",
      zonas:(s.zonas && s.zonas.length) ? s.zonas : (local ? local.zonas : ["Salón"])};
    if(local) Object.keys(datos).forEach(function(k){ local[k] = datos[k]; });
    else SEDES.push(datos);
  });
}

/* ══════════════════ PANEL DEL SUPERADMINISTRADOR ══════════════════ */
var PRESETS_TEMA = [
  {n:"Cecis clásico", primario:"#96301C", acento:"#D9782B", fondo:"#F6EBD8"},
  {n:"Carbón",        primario:"#2A1B11", acento:"#C2410C", fondo:"#F3EEE7"},
  {n:"Chalaco",       primario:"#1F4E79", acento:"#C8102E", fondo:"#EEF3F8"},
  {n:"Olivo",         primario:"#3F5B2A", acento:"#B7791F", fondo:"#F2F0E4"},
  {n:"Vino",          primario:"#6D1A36", acento:"#C2884B", fondo:"#F7EEF0"}
];
function vSuper(){
  var tabs = [["inicio","Inicio"],["vivo","En vivo"],["ped","Pedidos"],["admins","Administradores"],["sedes","Sedes"],["tema","Apariencia"],["seg","Seguridad"],["ses","Sesiones"],["saud","Auditoría"]];
  if(!tabs.some(function(t){ return t[0]===V.tab; })) V.tab = "inicio";
  var u = V.user;
  var h = '<div class="top">'+
    '<div class="marca"><img src="'+LOGO+'" alt=""><div><b>Cecis · Plataforma</b><span>'+esc(u.nombre)+' · Superadministrador</span></div></div>'+
    '<span class="sp"></span>'+
    '<button class="btn o sm" id="btnMiClave" type="button">Mi contraseña</button>'+
    '<button class="btn o sm" id="btnSalir" type="button">Salir</button></div>';
  h += '<div class="tabs">'+tabs.map(function(t){ return '<button type="button" data-tab="'+t[0]+'" aria-pressed="'+(V.tab===t[0])+'">'+t[1]+'</button>'; }).join("")+'</div><div class="pg">';
  if(!SP) return h + '<div class="card"><div class="vacio">Cargando…</div></div></div>';
  if(V.tab==="inicio") h += superInicio();
  else if(V.tab==="vivo") h += superVivo();
  else if(V.tab==="ped") h += tabPedidos();
  else if(V.tab==="admins") h += superAdmins();
  else if(V.tab==="sedes") h += superSedes();
  else if(V.tab==="tema") h += superTema();
  else if(V.tab==="seg") h += superSeguridad();
  else if(V.tab==="ses") h += superSesiones();
  else h += superAuditoria();
  return h + '</div>';
}
function cuenta(r, e){ var x = (SP.resumen || {})[r]; return x ? (e ? x[e] : x.total) : 0; }
function superInicio(){
  var sis = SP.sistema;
  var adminsActivos = SP.cuentas.filter(function(c){ return c.rol==="ADMIN" && c.estadoCuenta==="ACTIVA"; }).length;
  var bloqueadas = ["ADMIN","MOZO","COCINA","CAJA"].reduce(function(s,r){ return s + cuenta(r,"BLOQUEADA"); }, 0);
  var h = '<h2 class="tit">Plataforma</h2><p class="sub">Configuración general del sistema. La operación diaria (mesas, caja, ventas, carta y personal) la maneja el administrador.</p>';
  if(!SP.cuentas.some(function(c){ return c.rol==="ADMIN"; })) h += '<div class="aviso">Todavía no hay administradores. Empieza creando uno en <b>Administradores</b>.</div>';
  else if(!adminsActivos) h += '<div class="aviso">Ningún administrador ha activado su cuenta todavía.</div>';
  if(bloqueadas) h += '<div class="aviso rojo">'+bloqueadas+' cuenta(s) bloqueada(s). Las de administrador se desbloquean desde <b>Administradores</b>; las de mozos y cocina, desde el panel del administrador.</div>';
  if(!sis.postgres) h += '<div class="aviso rojo">El sistema corre en <b>modo local</b>: los datos viven en memoria y se pierden al reiniciar. Configura <b>DATABASE_URL</b> antes de usarlo en el local.</div>';
  h += '<div class="g g-kpi">'+
    kpi(sis.postgres ? "PostgreSQL" : "Memoria", "Base de datos", !sis.postgres)+
    kpi(esc(sis.entorno), "Entorno")+
    kpi(cuenta("ADMIN","ACTIVA")+" / "+cuenta("ADMIN"), "Administradores activos")+
    kpi(cuenta("MOZO","ACTIVA")+cuenta("COCINA","ACTIVA"), "Personal activo")+
    kpi(SP.sesiones.length, "Sesiones abiertas")+
    kpi(fechaHora(sis.arranque), "En línea desde")+
  '</div>';
  var pasos = [
    [SP.cuentas.some(function(c){ return c.rol==="ADMIN"; }), "Crear la cuenta del administrador", "admins"],
    [adminsActivos > 0, "Que el administrador active su cuenta con el código", "admins"],
    [SP.auditoria.some(function(a){ return a.accion==="Sede actualizada"; }), "Revisar los datos de las sedes", "sedes"],
    [SP.auditoria.some(function(a){ return /Apariencia/.test(a.accion); }), "Elegir los colores de la plataforma (opcional)", "tema"],
    [SP.auditoria.some(function(a){ return /Política de seguridad/.test(a.accion); }), "Revisar la política de seguridad", "seg"]
  ];
  h += '<div class="card mt"><div class="lbl" style="margin-bottom:8px">Primeros pasos</div><ol class="checklist">'+
    pasos.map(function(p){ return '<li class="'+(p[0]?"hecho":"")+'"><button type="button" class="lnk" data-tab="'+p[2]+'">'+esc(p[1])+'</button></li>'; }).join("")+'</ol></div>';
  h += '<div class="card mt"><div class="lbl" style="margin-bottom:8px">Cuentas por rol</div><div class="tw"><table><thead><tr><th>Rol</th><th>Total</th><th>Activas</th><th>Por activar</th><th>Bloqueadas</th><th>Inactivas</th></tr></thead><tbody>'+
    ["SUPERADMIN","ADMIN","MOZO","COCINA"].map(function(r){
      return '<tr><td>'+badgeRol(r)+'</td><td>'+cuenta(r)+'</td><td>'+cuenta(r,"ACTIVA")+'</td><td>'+(cuenta(r,"PENDIENTE")+cuenta(r,"CODIGO_VENCIDO"))+'</td><td>'+cuenta(r,"BLOQUEADA")+'</td><td>'+cuenta(r,"INACTIVA")+'</td></tr>';
    }).join("")+'</tbody></table></div></div>';
  return h;
}
function superVivo(){
  var ops = SP.operacion || [];
  var h = '<h2 class="tit">Sedes en funcionamiento</h2><p class="sub">Lo que pasa ahora en cada local. Solo lectura · se actualiza solo.</p>';
  if(!ops.length) return h + '<div class="card"><div class="vacio">Sin datos.</div></div>';
  ops.forEach(function(o){
    var sd = o.sede;
    h += '<div class="card vivo'+(sd.activa?'':' inactiva')+'"><div class="split" style="justify-content:space-between; align-items:center">'+
      '<div><h3 class="tit" style="font-size:22px; margin:0">'+esc(sd.nombre)+'</h3><div class="muted mini">'+esc(sd.dir)+'</div></div>'+
      '<div class="split">'+(sd.activa ? '' : '<span class="badge b-inactivo">Sede desactivada</span>')+
      (o.caja.abierta ? '<span class="badge b-listo">Caja abierta desde '+hora(o.caja.desde)+' · '+sol(o.caja.inicial)+'</span>' : '<span class="badge b-anul" style="text-decoration:none">Caja cerrada</span>')+
      '</div></div>';
    h += '<div class="g g-kpi mt">'+kpi(sol(o.ventas.total),"Vendido hoy",true)+kpi(o.ventas.comprobantes,"Comprobantes")+
      kpi(sol(o.ventas.ticket),"Ticket promedio")+kpi(o.mesas.ocupadas+" / "+o.mesas.total,"Mesas ocupadas")+
      kpi(o.cocina.pendientes+" · "+o.cocina.enPreparacion+" · "+o.cocina.listos,"Cocina: pend. · prep. · listos")+kpi(o.cuentas.length,"Cuentas abiertas")+'</div>';
    h += '<div class="g g-2 mt">';
    h += '<div><div class="lbl" style="margin-bottom:6px">Cuentas abiertas</div>';
    if(!o.cuentas.length) h += '<div class="vacio">Ninguna.</div>';
    else h += '<div class="tw"><table><thead><tr><th>Pedido</th><th>Atención</th><th>Mozo</th><th class="num">Min</th><th class="num">Total</th></tr></thead><tbody>'+
      o.cuentas.map(function(c){ return '<tr><td class="cod-ped">'+esc(c.codigo||"—")+'</td><td>'+esc(c.destino)+(c.estado==="POR_COBRAR"?' <span class="badge b-pend">Por cobrar</span>':'')+'</td><td>'+esc(c.mozo)+'</td>'+
        '<td class="num">'+mins(c.desde)+'</td><td class="num"><b>'+sol(c.total)+'</b></td></tr>'; }).join("")+'</tbody></table></div>';
    h += '</div><div>';
    var metodos = Object.keys(o.ventas.metodos || {});
    h += '<div class="lbl" style="margin-bottom:6px">Cobrado por método</div>'+(metodos.length ? metodos.map(function(m){
      return '<div class="fila-dato"><span>'+esc(m)+'</span><b>'+sol(o.ventas.metodos[m])+'</b></div>'; }).join("") : '<div class="vacio">Sin cobros hoy.</div>');
    h += '<div class="lbl" style="margin:14px 0 6px">Más vendidos hoy</div>'+(o.top.length ? o.top.map(function(t){
      return '<div class="fila-dato"><span>'+esc(t.nombre)+'</span><b>'+t.cant+'</b></div>'; }).join("") : '<div class="vacio">Sin ventas.</div>');
    if(o.agotados.length) h += '<div class="aviso mt"><b>Agotados:</b> '+o.agotados.map(esc).join(", ")+'</div>';
    if(o.insumosBajos.length) h += '<div class="aviso mt"><b>Insumos bajo el mínimo:</b> '+o.insumosBajos.map(esc).join(", ")+'</div>';
    h += '<button class="btn o sm mt" type="button" data-tab="ped" data-ped-sede="'+sd.id+'">Ver pedidos de la sede</button>';
    h += '</div></div></div>';
  });
  return h;
}
function superAdmins(){
  var h = '<div class="split" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px">'+
    '<div><h2 class="tit">Administradores</h2><p class="sub">Cada administrador opera una sola sede. Al crear la cuenta recibes un código para entregárselo.</p></div>'+
    '<button class="btn" id="btnNuevoUsuario" type="button">+ Nuevo administrador</button></div>';
  if(!SP.cuentas.length) return h + '<div class="card"><div class="vacio">No hay cuentas.</div></div>';
  return h + tablaCuentas(SP.cuentas);
}
function superSedes(){
  var h = '<div class="split" style="justify-content:space-between; align-items:flex-start; margin-bottom:16px">'+
    '<div><h2 class="tit">Sedes</h2><p class="sub">Datos de cada local. Una sede se desactiva, no se borra: su historial de ventas y auditoría se conserva.</p></div>'+
    '<button class="btn" type="button" id="btnNuevaSede">+ Nueva sede</button></div><div class="g g-2">';
  SP.sedes.forEach(function(s){
    h += '<form class="card'+(s.activa?'':' inactiva')+'" data-sede-form="'+s.id+'" novalidate>'+
      '<div class="split" style="justify-content:space-between; margin-bottom:10px"><div class="lbl">'+esc(s.codigo||"")+' · serie '+esc(s.serie||"—")+'</div>'+
      (s.activa ? '<span class="badge b-listo">Activa</span>' : '<span class="badge b-inactivo">Desactivada</span>')+'</div>'+
      '<div class="f-row"><label>Nombre</label><input name="nombre" value="'+esc(s.nombre)+'" maxlength="60" required></div>'+
      '<div class="f-row"><label>Dirección</label><input name="dir" value="'+esc(s.dir)+'" maxlength="160" required></div>'+
      '<div class="f-row"><label>Teléfono / WhatsApp</label><input name="telefono" value="'+esc(s.telefono||"")+'" maxlength="20" inputmode="tel" placeholder="+51 9…"></div>'+
      '<div class="split"><div class="f-row" style="flex:1"><label>Abre</label><input name="apertura" type="time" value="'+esc(s.apertura)+'" required></div>'+
      '<div class="f-row" style="flex:1"><label>Cierra</label><input name="cierre" type="time" value="'+esc(s.cierre)+'" required></div></div>'+
      '<div class="muted mini">Zonas: '+esc((s.zonas||[]).join(", ")||"—")+'</div>'+
      '<div class="err" data-err></div><div class="split mt"><button class="btn sm" type="submit">Guardar</button>'+
      '<button class="btn o sm" type="button" data-sede-estado="'+s.id+'" data-activa="'+(s.activa?'0':'1')+'"'+(s.activa?' style="color:var(--rojo)"':'')+'>'+(s.activa?'Desactivar sede':'Reactivar sede')+'</button></div></form>';
  });
  return h + '</div>';
}
function modalNuevaSede(){
  var c = '<form id="fSede" novalidate>'+
    '<div class="split"><div class="f-row" style="flex:2"><label for="nsNom">Nombre</label><input id="nsNom" maxlength="60" placeholder="Ej. La Perla"></div>'+
    '<div class="f-row" style="flex:1"><label for="nsCod">Código</label><input id="nsCod" maxlength="4" placeholder="LP" style="text-transform:uppercase"></div></div>'+
    '<div class="f-row"><label for="nsDir">Dirección</label><input id="nsDir" maxlength="160"></div>'+
    '<div class="split"><div class="f-row" style="flex:1"><label for="nsTel">Teléfono</label><input id="nsTel" maxlength="20" inputmode="tel"></div>'+
    '<div class="f-row" style="flex:1"><label for="nsAbre">Abre</label><input id="nsAbre" type="time" value="16:00"></div>'+
    '<div class="f-row" style="flex:1"><label for="nsCierra">Cierra</label><input id="nsCierra" type="time" value="23:00"></div></div>'+
    '<div class="f-row"><label for="nsZonas">Zonas y mesas</label><input id="nsZonas" value="Salón: 10" placeholder="Salón: 10, Terraza: 4">'+
    '<div class="muted mini">Una zona por coma, con su número de mesas.</div></div>'+
    '<div class="muted mini">El código (2 a 4 letras) va al inicio de cada pedido, por ejemplo LP-261125-0001. Las series de boleta y factura se asignan solas.</div>'+
    '<div class="err" id="nsErr"></div></form>';
  abrirModal("Nueva sede", c, '<button class="btn o" type="button" id="nsNo">Cancelar</button><button class="btn" type="button" id="nsOk">Crear sede</button>');
  el("nsNo").addEventListener("click", cerrarModal);
  el("nsOk").addEventListener("click", async function(){
    var zonas = el("nsZonas").value.split(",").map(function(z){
      var m = z.split(":"); return {nombre:(m[0]||"").trim(), mesas:parseInt(m[1],10)};
    }).filter(function(z){ return z.nombre; });
    var b = this; b.disabled = true;
    var r = await API.super("sedes", {nombre:el("nsNom").value.trim(), codigo:el("nsCod").value.trim().toUpperCase(), dir:el("nsDir").value.trim(),
      telefono:el("nsTel").value.trim(), apertura:el("nsAbre").value, cierre:el("nsCierra").value, zonas:zonas});
    b.disabled = false;
    if(r && r.ok){ cerrarModal(); toast("Sede creada", r.sede.nombre+" · "+(r.sede.zonas||[]).join(", ")); refrescar(); }
    else el("nsErr").textContent = API.ultimoError || "No se pudo crear la sede.";
  });
}
async function cambiarSede(id, activa){
  var s = SP.sedes.filter(function(x){ return x.id===id; })[0];
  if(!s) return;
  var msg = activa ? "¿Reactivar "+s.nombre+"? Su personal podrá volver a entrar."
    : "¿Desactivar "+s.nombre+"?\n\nSu personal no podrá iniciar sesión y no se podrán tomar pedidos. Las ventas y la auditoría se conservan. Requiere la caja cerrada y ninguna cuenta abierta.";
  if(!confirm(msg)) return;
  var r = await API.super("sedes/"+id+"/estado", {activa: activa});
  if(r && r.ok){ toast(activa ? "Sede reactivada" : "Sede desactivada", s.nombre); refrescar(); }
  else toast("No se pudo", API.ultimoError || "", true);
}
function superTema(){
  var t = V.temaBorrador || SP.tema;
  var h = '<h2 class="tit">Apariencia</h2><p class="sub">Colores de la plataforma para todas las pantallas del personal. Se valida que el texto siga siendo legible (contraste WCAG AA).</p>';
  h += '<div class="g g-2"><div class="card"><div class="lbl" style="margin-bottom:10px">Combinaciones listas</div><div class="presets">'+
    PRESETS_TEMA.map(function(p, i){
      return '<button type="button" class="preset" data-preset="'+i+'" title="'+esc(p.n)+'"><span style="background:'+p.primario+'"></span><span style="background:'+p.acento+'"></span><span style="background:'+p.fondo+'"></span><b>'+esc(p.n)+'</b></button>';
    }).join("")+'</div>'+
    '<div class="lbl" style="margin:16px 0 10px">Personalizado</div>'+
    '<div class="split">'+
      '<label class="color-in">Principal<input type="color" id="tPri" value="'+t.primario+'"></label>'+
      '<label class="color-in">Acento<input type="color" id="tAcc" value="'+t.acento+'"></label>'+
      '<label class="color-in">Fondo<input type="color" id="tFon" value="'+t.fondo+'"></label>'+
    '</div><div class="err" id="errTema"></div>'+
    '<div class="split mt"><button class="btn" type="button" id="btnGuardarTema">Guardar colores</button><button class="btn o" type="button" id="btnTemaOrig">Volver al original</button></div></div>'+
    '<div class="card"><div class="lbl" style="margin-bottom:10px">Vista previa</div>'+
      '<div class="preview" style="background:'+t.fondo+'">'+
        '<div class="pv-top" style="border-color:'+mezclar(t.fondo,"#000000",.1)+'"><b>Cecis</b><span class="pv-tab" style="color:'+t.primario+'; border-color:'+t.primario+'">Hoy</span><span class="pv-tab">Caja</span></div>'+
        '<div style="padding:14px"><div class="pv-card"><div class="lbl">Vendido hoy</div><b style="color:'+t.primario+'">S/ 1 284.00</b></div>'+
        '<button type="button" class="btn sm" style="background:'+t.primario+'; border-color:'+t.primario+'">Cobrar</button> '+
        '<span class="badge" style="color:'+t.acento+'; background:'+mezclar(t.acento,"#FFFFFF",.85)+'">En preparación</span></div>'+
      '</div></div></div>';
  return h;
}
function superSeguridad(){
  var g = SP.seguridad;
  var campo = function(k, etiqueta, ayuda, min, max){
    return '<div class="f-row"><label for="s_'+k+'">'+etiqueta+'</label><input id="s_'+k+'" name="'+k+'" type="number" min="'+min+'" max="'+max+'" step="1" value="'+g[k]+'" required><div class="muted mini">'+ayuda+' ('+min+'–'+max+')</div></div>';
  };
  return '<h2 class="tit">Seguridad</h2><p class="sub">Política para todas las cuentas. Los cambios se aplican desde el siguiente inicio de sesión o código generado.</p>'+
    '<form class="card" id="fSeg" novalidate style="max-width:560px">'+
      campo("minLongitud", "Longitud mínima de contraseña", "OWASP recomienda 12 o más", 8, 32)+
      campo("intentosMax", "Intentos fallidos antes de bloquear", "Cuenta los intentos seguidos", 3, 10)+
      campo("bloqueoMin", "Minutos de bloqueo", "Tras ese tiempo se desbloquea sola", 5, 120)+
      campo("sesionHoras", "Duración máxima de una sesión (horas)", "Luego hay que volver a entrar", 1, 24)+
      campo("codigoMinutos", "Vigencia del código de un solo uso (minutos)", "Activación y restablecimiento · 60 = 1 hora · 1440 = 1 día", 5, 4320)+
      '<div class="err" id="errSeg"></div><button class="btn" type="submit">Guardar política</button>'+
    '</form>'+
''
}
function dispositivo(ua){
  ua = ua || "";
  var so = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "—";
  var nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : (ua ? "Otro" : "");
  return nav ? nav + " · " + so : so;
}
function superSesiones(){
  var h = '<h2 class="tit">Sesiones abiertas</h2><p class="sub">Quién tiene el sistema abierto ahora. Si una tablet se pierde o alguien dejó la sesión abierta, ciérrala aquí.</p>';
  if(!SP.sesiones.length) return h + '<div class="card"><div class="vacio">No hay sesiones abiertas.</div></div>';
  return h + '<div class="tw"><table><thead><tr><th>Usuario</th><th>Rol</th><th>Dispositivo</th><th>IP</th><th>Inició</th><th>Última actividad</th><th>Vence</th><th></th></tr></thead><tbody>'+
    SP.sesiones.map(function(s){
      return '<tr><td><b>'+esc(s.user)+'</b><div class="muted mini">'+esc(s.nombre)+'</div></td><td>'+badgeRol(s.rol)+'</td><td>'+esc(dispositivo(s.ua))+'</td><td class="muted">'+esc(s.ip||"—")+'</td>'+
        '<td>'+fechaHora(s.creadaEn)+'</td><td>'+fechaHora(s.ultimoUso)+'</td><td class="muted">'+fechaHora(s.expira)+'</td>'+
        '<td style="text-align:right"><button class="btn o sm" type="button" data-cerrar-ses="'+s.id+'" style="color:var(--rojo)">Cerrar</button></td></tr>';
    }).join("")+'</tbody></table></div>';
}
function superAuditoria(){
  var h = '<h2 class="tit">Auditoría de seguridad</h2><p class="sub">Inicios de sesión, bloqueos, códigos generados y canjeados, cambios de configuración. La operación (ventas, anulaciones) está en la auditoría del administrador.</p>';
  if(!SP.auditoria.length) return h + '<div class="card"><div class="vacio">Sin eventos todavía.</div></div>';
  return h + '<div class="tw"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Usuario</th><th>Acción</th><th>Detalle</th><th>IP</th></tr></thead><tbody>'+
    SP.auditoria.map(function(a){
      return '<tr><td>'+fechaHora(a.cuando)+'</td><td><span class="badge '+(a.categoria==="PLATAFORMA"?"b-prep":"b-pend")+'">'+esc(a.categoria==="PLATAFORMA"?"Plataforma":"Seguridad")+'</span></td>'+
        '<td>'+esc(a.usuario)+'</td><td><b>'+esc(a.accion)+'</b></td><td>'+esc(a.detalle)+'</td><td class="muted">'+esc(a.ip||"")+'</td></tr>';
    }).join("")+'</tbody></table></div>';
}
function enlazarSuper(){
  var ns = el("btnNuevaSede"); if(ns) ns.addEventListener("click", modalNuevaSede);
  document.querySelectorAll("[data-sede-estado]").forEach(function(b){
    b.addEventListener("click", function(){ cambiarSede(+b.dataset.sedeEstado, b.dataset.activa==="1"); });
  });
  document.querySelectorAll("[data-sede-form]").forEach(function(f){
    f.addEventListener("submit", async function(e){
      e.preventDefault();
      var datos = {}; ["nombre","dir","telefono","apertura","cierre"].forEach(function(k){ datos[k] = f.elements[k].value.trim(); });
      var btn = f.querySelector("button[type=submit]"); btn.disabled = true;
      var r = await API.super("sedes/" + f.dataset.sedeForm, datos);
      btn.disabled = false;
      if(r && r.ok){ toast("Sede guardada", r.sede.nombre); refrescar(); }
      else f.querySelector("[data-err]").textContent = API.ultimoError || "No se pudo guardar.";
    });
  });
  var temaInputs = function(){ return { primario: el("tPri").value.toUpperCase(), acento: el("tAcc").value.toUpperCase(), fondo: el("tFon").value.toUpperCase() }; };
  ["tPri","tAcc","tFon"].forEach(function(id){
    var i = el(id); if(i) i.addEventListener("change", function(){ V.temaBorrador = temaInputs(); render(); });
  });
  document.querySelectorAll("[data-preset]").forEach(function(b){
    b.addEventListener("click", function(){ var p = PRESETS_TEMA[+b.dataset.preset]; V.temaBorrador = {primario:p.primario, acento:p.acento, fondo:p.fondo}; render(); });
  });
  var gt = el("btnGuardarTema");
  if(gt) gt.addEventListener("click", async function(){
    gt.disabled = true;
    var r = await API.super("tema", temaInputs());
    gt.disabled = false;
    if(r && r.ok){ V.temaBorrador = null; aplicarTema(r.tema); toast("Colores guardados", "Las tablets los verán al actualizarse."); refrescar(); }
    else el("errTema").textContent = API.ultimoError || "No se pudo guardar.";
  });
  var to = el("btnTemaOrig");
  if(to) to.addEventListener("click", function(){ V.temaBorrador = {primario:PRESETS_TEMA[0].primario, acento:PRESETS_TEMA[0].acento, fondo:PRESETS_TEMA[0].fondo}; render(); });
  var fs = el("fSeg");
  if(fs) fs.addEventListener("submit", async function(e){
    e.preventDefault();
    var datos = {}; ["minLongitud","intentosMax","bloqueoMin","sesionHoras","codigoMinutos"].forEach(function(k){ datos[k] = parseInt(fs.elements[k].value, 10); });
    var r = await API.super("seguridad", datos);
    if(r && r.ok){ toast("Política guardada", "Se aplica desde ahora."); refrescar(); }
    else el("errSeg").textContent = API.ultimoError || "No se pudo guardar.";
  });
  document.querySelectorAll("[data-cerrar-ses]").forEach(function(b){
    b.addEventListener("click", async function(){
      if(!confirm("¿Cerrar esta sesión? La persona tendrá que volver a iniciar sesión.")) return;
      var r = await API.super("sesiones/" + b.dataset.cerrarSes + "/cerrar");
      if(r && r.ok){ toast("Sesión cerrada", ""); refrescar(); }
      else toast("No se pudo", API.ultimoError || "", true);
    });
  });
}

/* ══════════════════ EVENTOS ══════════════════ */
function enlazar(){
  var app = el("app");
  var s = el("btnSalir"); if(s) s.addEventListener("click", function(){ salir(); });
  var mc = el("btnMiClave"); if(mc) mc.addEventListener("click", modalMiPassword);
  var sw = el("sedeSw");
  if(sw) sw.addEventListener("click", function(e){
    var b = e.target.closest("button"); if(!b) return;
    V.sede = +b.dataset.sede; V.mesaId=null; V.borrador=[]; if(V.vista==="mesa") V.vista="salon";
    render();
  });
  var ka = el("btnKdsAgot"); if(ka) ka.addEventListener("click", function(){ V.kdsAgot = !V.kdsAgot; render(); });
  var k = el("kdsSw");
  if(k) k.addEventListener("click", function(e){
    var b = e.target.closest("button"); if(!b) return; V.kdsModo = b.dataset.modo; render();
  });
  var bl = el("btnLlevar"); if(bl) bl.addEventListener("click", modalLlevar);
  var bv = el("btnVolver"); if(bv) bv.addEventListener("click", function(){ V.vista="salon"; V.borrador=[]; V.mesaId=null; V.mesaRef=null; render(); });
  var bo = el("btnOcupar"); if(bo) bo.addEventListener("click", ocuparMesa);
  var bli = el("btnLiberar"); if(bli) bli.addEventListener("click", liberarMesaActual);
  var bf = el("btnFuera"); if(bf) bf.addEventListener("click", modalFueraCarta);
  var th = el("tkHead");
  if(th) th.addEventListener("click", function(){ V.tkAbierto = !V.tkAbierto; el("tk").classList.toggle("plegado", !V.tkAbierto); });
  ["fDesde","fHasta","fQ","fMetodo"].forEach(function(id){
    var e2 = el(id); if(!e2) return;
    e2.addEventListener("change", function(){ leerFiltros(); render(); });
    if(id==="fQ") e2.addEventListener("input", function(){ leerFiltros(); render(); });
  });
  ["pedDesde","pedHasta","pedEstado","pedMozo","pedSede"].forEach(function(id){
    var ep = el(id); if(!ep) return;
    ep.addEventListener("change", function(){
      var p = V.ped;
      if(id==="pedDesde"){ p.desde = ep.value || hoyISO(); if(p.hasta < p.desde) p.hasta = p.desde; }
      if(id==="pedHasta"){ p.hasta = ep.value || p.desde; if(p.hasta < p.desde) p.desde = p.hasta; }
      if(id==="pedEstado") p.estado = ep.value;
      if(id==="pedMozo") p.mozo = ep.value;
      if(id==="pedSede") p.sede = +ep.value;
      render();
    });
  });
  var pq = el("pedQ");
  if(pq) pq.addEventListener("input", function(){
    clearTimeout(V.ped._t);
    V.ped._t = setTimeout(function(){
      V.ped.q = pq.value.trim(); var pos = pq.selectionStart; render();
      var n = el("pedQ"); if(n){ n.focus(); try{ n.setSelectionRange(pos,pos); }catch(e){} }
    }, 400);
  });
  ["audDesde","audHasta"].forEach(function(id){
    var e4 = el(id); if(!e4) return;
    e4.addEventListener("change", function(){
      V.aud.desde = el("audDesde").value || hoyISO(); V.aud.hasta = el("audHasta").value || V.aud.desde; render();
    });
  });
  var aq = el("audQ");
  if(aq) aq.addEventListener("input", function(){
    clearTimeout(V.aud._t);
    V.aud._t = setTimeout(function(){
      V.aud.q = aq.value; var pos = aq.selectionStart; render();
      var n = el("audQ"); if(n){ n.focus(); try{ n.setSelectionRange(pos,pos); }catch(e){} }
    }, 350);
  });
  var bn = el("btnNuevoProd"); if(bn) bn.addEventListener("click", function(){ modalProducto(null); });
  var bu = el("btnNuevoUsuario"); if(bu) bu.addEventListener("click", function(){ modalUsuario(null); });
  var ba = el("btnArch"); if(ba) ba.addEventListener("click", function(){ V.verArchivados=!V.verArchivados; render(); });
  var qp = el("qProd");
  if(qp) qp.addEventListener("input", function(){ V.qProd = qp.value; var pos=qp.selectionStart; render();
    var n=el("qProd"); if(n){ n.focus(); try{n.setSelectionRange(pos,pos);}catch(e){} } });
  var fl = el("fLimpiar");
  if(fl) fl.addEventListener("click", function(){ V.filtros={desde:"",hasta:"",q:"",metodo:""}; render(); });
  ["r7","r30","rHoy"].forEach(function(id){
    var e3 = el(id); if(e3) e3.addEventListener("click", function(){ rangoRapido(id); render(); });
  });

  app.addEventListener("click", onClick);
}

function onClick(e){
  var t = e.target.closest("[data-mesa],[data-at],[data-cat],[data-mas],[data-menos],[data-quitar],[data-nota],"+
    "[data-tab],[data-iniciar],[data-listo],[data-iniciar-grupo],[data-listo-grupo],[data-cerrar],[data-cerrar-grupo],[data-entregar],"+
    "[data-precios],[data-cobrar],[data-ver-comp],[data-precio-prod],[data-agotar],[data-ocultar],[data-ins-sede],[data-ver-ped],[data-ped-rango],"+
    "[data-edit-prod],[data-borrar-prod],[data-restaurar],"+
    "[data-edit-user],[data-pass-user],[data-toggle-user],[data-cancelar],[data-notif],[data-aud-rango],[data-cola],"+
    "[data-caja],[data-ver-cierre],[data-ins-mov],[data-ins-edit],[data-receta]");
  if(!t) {
    if(e.target.id==="btnNuevoUsuario") return modalUsuario(null);
    if(e.target.id==="btnNuevoIns") return modalInsumo(null);
    if(e.target.id==="btnEnviar") return enviar();
    if(e.target.id==="btnRepetir") return repetir();
    if(e.target.id==="btnCuenta") return pedirCuenta();
    return;
  }
  var d = t.dataset;

  if(d.caja!==undefined){ return d.caja==="cerrar" ? modalCerrarCaja() : modalAbrirCaja(); }
  if(d.verCierre!==undefined){ return modalResultadoCierre(cierrePorId(+d.verCierre)); }
  if(d.insMov!==undefined){ return modalMovInsumo(+d.insMov, d.tipo || "ENTRADA"); }
  if(d.insEdit!==undefined){ return modalInsumo(+d.insEdit); }
  if(d.receta!==undefined){ return modalReceta(+d.receta); }
  if(d.editUser!==undefined){ return modalUsuario(+d.editUser); }
  if(d.passUser!==undefined){ return restablecerUsuario(+d.passUser); }
  if(d.toggleUser!==undefined){ return toggleUsuario(+d.toggleUser); }

  if(d.mesa!==undefined){
    // Entrar a ver una mesa NO la ocupa: se ocupa al enviar el primer pedido
    var mid = +d.mesa, at = atencionDeMesa(mid);
    if(!at && !cajaAbierta(V.sede)){ toast("Caja cerrada", "No se pueden tomar pedidos hasta que el administrador abra la caja.", true); return; }
    V.mesaRef = mid; V.mesaId = at ? at.id : null;
    V.borrador = []; V.tkAbierto=false; V.vista="mesa"; return render();
  }
  if(d.at!==undefined){ V.mesaId = +d.at; V.mesaRef = null; V.borrador=[]; V.vista="mesa"; return render(); }
  if(d.audRango!==undefined){
    var dias = +d.audRango;
    if(dias===1){ V.aud.desde = V.aud.hasta = menosDias(1); }
    else { V.aud.hasta = hoyISO(); V.aud.desde = dias ? menosDias(dias-1) : hoyISO(); }
    return render();
  }
  if(d.cancelar!==undefined){ return modalCancelar(String(d.cancelar).split(",").map(Number)); }
  if(d.notif!==undefined){ return resolverNotif(+d.notif, d.accion); }
  if(d.cat!==undefined){ V.cat = +d.cat; return render(); }
  if(d.mas!==undefined){ var vacio=!V.borrador.length; sumar(+d.mas, 1); if(vacio) V.tkAbierto=true; return render(); }
  if(d.menos!==undefined){ sumar(+d.menos, -1); return render(); }
  if(d.quitar!==undefined){ V.borrador.splice(+d.quitar,1); return render(); }
  if(d.nota!==undefined){ return modalNota(+d.nota); }
  if(d.tab!==undefined){ V.tab = d.tab; if(d.irAdmin) V.vista = "admin"; if(d.pedSede){ V.ped.sede = +d.pedSede; V.ped.clave = ""; } return render(); }

  if(d.iniciar!==undefined){ moverItems(d.iniciar.split(",").map(Number), "EN_PREPARACION"); return render(); }
  if(d.listo!==undefined){ moverItems(d.listo.split(",").map(Number), "LISTO"); return render(); }
  if(d.iniciarGrupo!==undefined){ moverGrupo(d.iniciarGrupo, "PENDIENTE", "EN_PREPARACION"); return render(); }
  if(d.listoGrupo!==undefined){ moverGrupo(d.listoGrupo, "EN_PREPARACION", "LISTO"); return render(); }
  if(d.cerrar!==undefined){ moverItems(d.cerrar.split(",").map(Number), "ENTREGADO"); return render(); }
  if(d.cerrarGrupo!==undefined){ moverGrupo(d.cerrarGrupo, "LISTO", "ENTREGADO"); return render(); }

  if(d.cola!==undefined){ V.colaFiltro = d.cola; return render(); }
  if(d.entregar!==undefined){
    if(d.ajeno && !confirm("Este pedido es de "+d.ajeno+". ¿Lo vas a llevar tú?")) return;
    moverItems([+d.entregar], "ENTREGADO"); return render();
  }

  if(d.precios!==undefined){ return modalPrecios(+d.precios); }
  if(d.cobrar!==undefined){ return modalCobrar(+d.cobrar); }
  if(d.verComp!==undefined){ return modalComprobante(+d.verComp); }
  if(d.precioProd!==undefined){ return modalPrecioProd(+d.precioProd); }
  if(d.editProd!==undefined){ return modalProducto(+d.editProd); }
  if(d.borrarProd!==undefined){ return borrarProducto(+d.borrarProd); }
  if(d.restaurar!==undefined){
    var pr = prod(+d.restaurar);
    if(pr.precio===null){ toast("Falta el precio","Ponle un precio antes de restaurarlo.",true); return modalProducto(pr.id); }
    pr.estado = "ACTIVO"; auditar("Producto restaurado", pr.nombre);
    toast("Restaurado", pr.nombre+" vuelve a la carta"); return render();
  }
  if(d.ocultar!==undefined){
    var po = prod(+d.ocultar);
    if(!po || po.estado==="INACTIVO") return;
    if(d.estado==="OCULTO" && !confirm(po.nombre+" dejará de venderse en "+sedeDe(V.sede).nombre+". La otra sede no cambia. ¿Continuar?")) return;
    return marcarAgotado(po, d.estado);
  }
  if(d.insSede!==undefined){ return activarInsumoSede(+d.insSede, d.activo==="1"); }
  if(d.verPed!==undefined){ return modalPedido(+d.verPed); }
  if(d.pedRango!==undefined){ return rangoPedidos(d.pedRango); }
  if(d.agotar!==undefined){
    var p = prod(+d.agotar);
    if(!p || p.estado==="INACTIVO") return;
    return marcarAgotado(p, p.estado==="ACTIVO" ? "AGOTADO" : "ACTIVO");
  }
}

/* Botón rápido "Agotado" (CC-001): se guarda en el servidor y llega al instante a todas las tablets */
function marcarAgotado(p, estado, silencioso){
  var antes = p.estado;
  p.estado = estado;
  if(!silencioso) toast(estado==="AGOTADO" ? "Marcado agotado" : estado==="OCULTO" ? "Desactivado en la sede" : "Disponible otra vez", p.nombre+(estado!=="ACTIVO" ? " ya no se puede pedir aquí" : ""));
  render();
  API.estadoProducto(p.id, estado).then(function(r){
    if(!r || !r.ok){ p.estado = antes; render(); toast("No se guardó", "No se pudo marcar "+p.nombre+". Revisa la conexión.", true); }
  });
}

function sumar(pid, delta){
  var p = prod(pid);
  if(!p || p.estado==="AGOTADO") return;
  var b = V.borrador.filter(function(x){return Number(x.pid)===Number(pid);})[0];
  if(!b){ if(delta<0) return; V.borrador.push({pid:Number(pid), cant:1, obs:null}); return; }
  b.cant += delta;
  if(b.cant<=0) V.borrador.splice(V.borrador.indexOf(b),1);
}

function liberarMesaActual(){
  var at = atencionActual();
  if(!at || at.id < 0) return;
  if(!confirm("¿Liberar "+destino(at)+"? La mesa queda libre para otros clientes.")) return;
  API.req("/api/atenciones/"+at.id+"/liberar", "POST", {}).then(function(r){
    if(!r || !r.ok){ toast("No se liberó", API.ultimoError || "Revisa la conexión.", true); return; }
    at.estado = "ANULADA"; at.cerradaEn = Date.now();
    toast("Mesa liberada", destino(at));
    V.vista="salon"; V.mesaId=null; V.mesaRef=null; V.borrador=[]; render();
    API.sincronizar(true);
  });
}
function ocuparMesa(){
  if(!V.mesaRef || atencionActual() || !cajaAbierta(V.sede)) return;
  var at = crearAtencionMesa(V.mesaRef);
  toast("Mesa ocupada", destino(at)+" · si no piden en "+MESA_SIN_PEDIDO_MIN+" min se libera sola");
  render();
}
function enviar(){
  if(!V.borrador.length) return;
  if(!cajaAbierta(V.sede)){ toast("Caja cerrada", "No se pueden tomar pedidos hasta que el administrador abra la caja.", true); return; }
  var at = atencionActual();
  if(!at){
    if(!V.mesaRef) return;
    at = crearAtencionMesa(V.mesaRef);   // la mesa se ocupa recién con el primer pedido
  }
  var lineas = V.borrador.map(function(b){ return {pid:b.pid, libre:b.libre, precio:b.pid ? undefined : b.precio, cant:b.cant, obs:b.obs}; });
  var c = agregarComanda(at, lineas, V.user.id);
  // Llave única del pedido: si se reenvía (corte de Wi-Fi), el servidor no lo duplica
  var envioId = V.user.id + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  var extra = { envioId: envioId, mesaId: at.mesaId, comensales: at.comensales, sede: V.sede,
    desc: destino(at) + " · " + c.items.map(function(i){ return i.cant + "× " + i.nombre; }).join(", ") };
  var avisoCola = function(){ toast("Sin conexión", "El pedido quedó guardado en la tablet y se enviará solo al volver la señal.", true); };
  (at._listo || Promise.resolve({id: at.id})).then(function(res){
    if(res && res.id) return API.agregarComanda(Number(res.id), lineas, V.user.id, extra).then(function(r){
      if(r && r.enCola) avisoCola();
      else if(!r){ toast("⚠ Pedido NO enviado", extra.desc + " · " + (API.ultimoError || "el servidor lo rechazó"), true); API.sincronizar(true); }
    });
    if(at._guardable && at.mesaId){
      API.encolar({tipo:"pedidoMesa", mesaId:at.mesaId, mozoId:V.user.id, comensales:at.comensales, sede:V.sede, lineas:lineas, envioId:envioId, desc:extra.desc});
      avisoCola();
      return;
    }
    toast("No se pudo enviar", API.ultimoError || "No se pudo abrir la mesa en el servidor. Inténtalo otra vez.", true);
    API.sincronizar(true);
  });
  var fc = c.items.filter(function(i){return !i.precioDef;});
  V.borrador = [];
  toast("Enviado a cocina", destino(at)+" · ronda "+c.n+" · "+c.items.length+" ítem(s)");
  render();
}
function repetir(){
  var at = atencionActual();
  if(!at || !at.comandas || !at.comandas.length) return;
  var ult = at.comandas[at.comandas.length-1];
  if(!ult) return;
  V.borrador = ult.items.filter(function(i){return i.estado!=="ANULADO";}).map(function(i){
    return {pid:i.productoId, libre:i.libre, cant:i.cant, obs:i.obs};
  });
  toast("Ronda copiada","Revisa antes de enviar.");
  render();
}
function pedirCuenta(){
  var at = atencionActual();
  if(!at) return;
  at.estado = "POR_COBRAR";
  toast("Cuenta pedida","Administración ya la ve en «Por cobrar».");
  V.vista="salon"; V.mesaId=null; V.mesaRef=null; render();
}
function moverItems(ids, nuevo){
  var avisos = [];
  var pedidos = ids.map(Number), numIds = [];
  S.atenciones.forEach(function(a){
    itemsDe(a).forEach(function(i){
      if(pedidos.indexOf(Number(i.id))<0) return;
      // Un producto ya recogido (o anulado) no vuelve atrás: solo se avanza un paso a la vez
      if(!D.transicionValida(i.estado, nuevo)) return;
      numIds.push(Number(i.id));
      i.estado = nuevo;
      if(nuevo==="EN_PREPARACION") i.iniciadoEn = Date.now();
      if(nuevo==="LISTO"){ i.listoEn = Date.now(); avisos.push({a:a, i:i}); }
      if(nuevo==="ENTREGADO") i.entregadoEn = Date.now();
    });
  });
  if(!numIds.length){ toast("Sin cambios", "Ese pedido ya cambió de estado.", true); return; }
  API.moverItems(numIds, nuevo);
  if(nuevo==="LISTO" && avisos.length){
    avisos.forEach(function(x){ toast("🔔 Listo", destino(x.a)+" · "+x.i.cant+"× "+x.i.nombre); });
  }
  if(nuevo==="ENTREGADO"){
    if(V.user && V.user.rol==="COCINA") toast("Pedido cerrado","Ya fue preparado y recogido.");
    else toast("Entregado","Marcado en la mesa.");
  }
  if(numIds.length < pedidos.length) API.sincronizar(true);
}
function moverGrupo(nombre, desde, hasta){
  var ids = [];
  S.atenciones.forEach(function(a){
    if(a.estado!=="ABIERTA" && a.estado!=="POR_COBRAR") return;
    if(Number(a.sede)!==Number(V.sede)) return;
    itemsDe(a).forEach(function(i){ if(i.nombre===nombre && i.estado===desde) ids.push(Number(i.id)); });
  });
  moverItems(ids, hasta);
}
/* ══════════════════ ARRANQUE ══════════════════ */
var dDemo = el("demo");
if(dDemo){
  dDemo.addEventListener("click", function(e){
    var b = e.target.closest("button"); if(!b) return;
    if(b.id==="btnReset"){
      if(confirm("¿Reiniciar todos los datos de prueba?")){
        sembrar();
        API.reset();
        if(V.user) login(V.user); else render();
      }
      return;
    }
  });
}

S = nuevoEstado();
document.addEventListener("click", function(e){ if(e.target.closest("[data-imprimir]")) window.print(); });
try{ sessionStorage.removeItem(SES_KEY); }catch(e){}
try{ var temaGuardado = JSON.parse(localStorage.getItem(TEMA_KEY) || "null"); if(temaGuardado) aplicarTema(temaGuardado); }catch(e){}
// Al abrir: tema, configuración inicial y sesión
(async function arrancar(){
  var pub = await API.req("/api/tema");
  if(pub && pub.ok){ PUBLICO.configurar = !!pub.configurar; PUBLICO.minLongitud = pub.minLongitud || 10; aplicarTema(pub.tema); }
  var ses = PUBLICO.configurar ? null : await API.sesionActual();
  if(ses && ses.ok && ses.user){ login(ses.user); await API.sincronizar(true); API.iniciarSSE(); }
  else render();
})();
// La cuenta regresiva de las mesas sin pedido se repinta cada 20 s en lo que ve el mozo
// (sin interrumpir si hay una ventana abierta). Al llegar a 0 la mesa se ve libre.
setInterval(function(){
  var modal = el("modal");
  if(V.user && (V.vista==="salon"||V.vista==="mesa") && !(modal && modal.innerHTML)) render();
}, 20000);
function reintentarEnvios(){
  if(!API.token) return;
  API.sincronizar(true);
  if(!API._es) API.iniciarSSE();
}
window.addEventListener("online", reintentarEnvios);
setInterval(function(){ if(leerCola().length || API.offline) reintentarEnvios(); }, 10000);
setInterval(function(){
  if(V.user && (V.vista==="cocina"||V.vista==="salon"||V.vista==="admin"||V.vista==="mesa"||V.vista==="super")){
    API.sincronizar(false);
  }
}, 15000);
})();
