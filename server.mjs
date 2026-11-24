/**
 * Servidor de producción y desarrollo · Anticuchería Cecis
 * Conectado con PostgreSQL y sincronización en tiempo real vía SSE.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { initDb, isPostgres } from "./src/db.mjs";
import { handleApiRequest } from "./src/api.mjs";

// Cargar variables de entorno de .env si existe
try {
  if (process.loadEnvFile) {
    process.loadEnvFile();
  }
} catch {
  // Ignorar si el archivo .env no existe
}

const RAIZ = join(fileURLToPath(new URL(".", import.meta.url)), "public");
const PUERTO = parseInt(process.env.PORT, 10) || 5173;

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css":  "text/css; charset=utf-8",
  ".js":   "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg":  "image/svg+xml",
  ".png":  "image/png",
  ".jpg":  "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4":  "video/mp4",
  ".webm": "video/webm",
  ".woff2":"font/woff2",
  ".ico":  "image/x-icon",
};

// Iniciar conexión con la base de datos. En producción, si falla, el proceso termina:
// es preferible que Railway/Render lo reinicie a servir datos falsos.
try {
  await initDb();
} catch (err) {
  console.error("✖ No se pudo iniciar:", err.message);
  process.exit(1);
}

const esProd = process.env.NODE_ENV === "production";

/* Cabeceras de seguridad para TODAS las respuestas (OWASP Secure Headers).
   CSP: solo se ejecuta JavaScript propio; nada de scripts en línea ni de terceros. */
const CABECERAS_SEGURIDAD = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  ...(esProd ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" } : {}),
};

const server = createServer(async (req, res) => {
  for (const [k, v] of Object.entries(CABECERAS_SEGURIDAD)) res.setHeader(k, v);
  try {
    // Si la ruta pertenece a la API, procesarla
    if (req.url.startsWith("/api/")) {
      const atendido = await handleApiRequest(req, res);
      if (atendido) return;
    }

    let ruta = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (ruta === "/") ruta = "/index.html";

    // Evitar ataques de directory traversal
    const archivo = join(RAIZ, normalize(ruta).replace(/^(\.\.[/\\])+/, ""));
    if (!archivo.startsWith(RAIZ)) {
      res.writeHead(403).end("Prohibido");
      return;
    }

    const info = await stat(archivo);
    if (info.isDirectory()) {
      res.writeHead(302, { Location: ruta.replace(/\/?$/, "/index.html") }).end();
      return;
    }

    const tipo = TIPOS[extname(archivo).toLowerCase()] || "application/octet-stream";
    const datos = await readFile(archivo);

    // Soporte para video streaming / HTTP range requests
    const rango = req.headers.range;
    if (rango && tipo.startsWith("video/")) {
      const [ini, fin] = rango.replace("bytes=", "").split("-");
      const desde = parseInt(ini, 10);
      const hasta = fin ? Math.min(parseInt(fin, 10), datos.length - 1) : datos.length - 1;
      if (!Number.isInteger(desde) || !Number.isInteger(hasta) || desde < 0 || desde > hasta) {
        res.writeHead(416, { "Content-Range": `bytes */${datos.length}` }).end();
        return;
      }
      res.writeHead(206, {
        "Content-Type": tipo,
        "Content-Range": `bytes ${desde}-${hasta}/${datos.length}`,
        "Accept-Ranges": "bytes",
        "Content-Length": hasta - desde + 1,
      });
      res.end(datos.subarray(desde, hasta + 1));
      return;
    }

    // Cabeceras de caché: código dinámico (HTML, JS, CSS) siempre fresco, multimedia cacheable
    const isProd = process.env.NODE_ENV === "production";
    const ext = extname(archivo).toLowerCase();
    const isStaticCode = ext === ".html" || ext === ".js" || ext === ".css";
    res.writeHead(200, {
      "Content-Type": tipo,
      "Content-Length": datos.length,
      "Cache-Control": isStaticCode ? "no-cache, no-store, must-revalidate" : (isProd ? "public, max-age=86400" : "no-store"),
    });
    res.end(datos);
  } catch {
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta charset="utf-8">
      <body style="font-family:system-ui;background:#F6EBD8;color:#2A1B11;padding:48px">
      <h1 style="margin:0 0 8px">404</h1>
      <p>No existe <code>${String(req.url).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";")}</code></p>
      <p><a href="/index.html">Landing</a> · <a href="/sistema.html">Sistema</a></p>
      </body>`);
  }
});

// Sin "X-Powered-By" ni versión; tiempos límite contra conexiones lentas (slowloris)
server.headersTimeout = 20_000;
server.requestTimeout = 30_000;

server.listen(PUERTO, "0.0.0.0", () => {
  console.log(`
  ╔══════════════════════════════════════════════╗
     ANTICUCHERÍA CECIS · Producción y Dinámico
  ╚══════════════════════════════════════════════╝

    Motor BD:   ${isPostgres ? "PostgreSQL Conectado" : "Motor Dinámico Reactivo (Local)"}
    Landing:    http://localhost:${PUERTO}/
    Sistema:    http://localhost:${PUERTO}/sistema.html
    API:        http://localhost:${PUERTO}/api/health
`);
});
