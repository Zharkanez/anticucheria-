/**
 * Empaqueta cada página en un solo archivo HTML con todo incrustado.
 * Sirve para mandar la landing por WhatsApp o abrirla sin servidor.
 *   npm run build   →   dist/
 */
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = join(fileURLToPath(new URL("..", import.meta.url)));
const PUB = join(BASE, "public");
const DIST = join(BASE, "dist");

const MIME = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".webm": "video/webm",
};

async function aDataURI(rel) {
  const buf = await readFile(join(PUB, rel));
  const tipo = MIME[extname(rel).toLowerCase()] || "application/octet-stream";
  return `data:${tipo};base64,${buf.toString("base64")}`;
}

async function empaquetar(pagina) {
  let html = await readFile(join(PUB, pagina), "utf8");

  // CSS
  for (const m of [...html.matchAll(/<link rel="stylesheet" href="(css\/[^"]+)">/g)]) {
    const fileRel = m[1].split("?")[0];
    const css = await readFile(join(PUB, fileRel), "utf8");
    html = html.replace(m[0], `<style>\n${css}\n</style>`);
  }
  // JS
  for (const m of [...html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)]) {
    const fileRel = m[1].split("?")[0];
    const js = await readFile(join(PUB, fileRel), "utf8");
    html = html.replace(m[0], `<script>\n${js}\n</script>`);
  }
  // imágenes y video
  const refs = new Set([...html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map((m) => m[1]));
  for (const rel of refs) {
    html = html.replaceAll(`"${rel}"`, `"${await aDataURI(rel)}"`);
  }
  // el poster del video va como atributo
  for (const m of [...html.matchAll(/poster="(assets\/[^"]+)"/g)]) {
    html = html.replace(m[0], `poster="${await aDataURI(m[1])}"`);
  }

  await writeFile(join(DIST, pagina), html);
  const kb = Math.round(Buffer.byteLength(html) / 1024);
  console.log(`  ✓ dist/${pagina.padEnd(16)} ${String(kb).padStart(5)} KB`);
}

await mkdir(DIST, { recursive: true });
console.log("\n  Empaquetando páginas en un solo archivo…\n");
for (const f of (await readdir(PUB)).filter((f) => f.endsWith(".html"))) {
  await empaquetar(f);
}
console.log("\n  Listo. Los archivos de dist/ se abren con doble clic, sin servidor.\n");
