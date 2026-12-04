import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import api from "./api-publica.js";

const port = Number(process.env.PORT || 4174);
const root = resolve("dist");
const types = {
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function fileInDist(pathname) {
  const file = resolve(root, "." + pathname);
  return file === root || file.startsWith(root + sep) ? file : "";
}

function sendFile(response, file) {
  response.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" });
  createReadStream(file).pipe(response);
}

createServer(async (request, response) => {
  let url;
  try { url = new URL(request.url, "http://127.0.0.1"); }
  catch { response.writeHead(400).end(); return; }
  if (url.pathname.startsWith("/api/")) return api(request, response);
  if (url.pathname === "/") {
    response.writeHead(302, { Location: "/campanhas/" }).end();
    return;
  }

  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { response.writeHead(400).end(); return; }
  const file = fileInDist(pathname);
  if (!file) { response.writeHead(400).end(); return; }

  const info = await stat(file).catch(() => undefined);
  if (info?.isDirectory()) {
    if (!pathname.endsWith("/")) {
      response.writeHead(302, { Location: pathname + "/" }).end();
      return;
    }
    const index = fileInDist(pathname + "index.html");
    if (index && await stat(index).then(() => true, () => false)) return sendFile(response, index);
  } else if (info?.isFile()) return sendFile(response, file);

  response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Não encontrado");
}).listen(port, "127.0.0.1", () => console.log("Aplicação em http://127.0.0.1:" + port));
