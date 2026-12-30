/* Serves the Birkhill staff apps on Grok Build.
   GitHub Pages does not use this file. It keeps serving the static repo root. */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const ROOT = __dirname;
const ASSETS = path.join(ROOT, "__cursor", "assets");
const AUTH_UPSTREAM = "https://rewards-club-staging-production.up.railway.app";
const MAX_BODY = 1024 * 1024;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".enc": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".gz": "application/gzip",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4"
};

function safeJoin(base, reqPath) {
  const decoded = decodeURIComponent(reqPath.split("?")[0]);
  const cleaned = path.normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(base, cleaned);
  if (!full.startsWith(base)) return null;
  return full;
}

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

function fileHeaders(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" || ext === ".js" || ext === ".enc" ? "no-cache" : "public, max-age=60"
  };
}

function tryFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (st.isFile()) return st;
  } catch (e) {}
  return null;
}

function resolveStatic(urlPath) {
  let rel = urlPath;
  if (rel.endsWith("/")) rel += "index.html";
  const primary = safeJoin(ROOT, rel);
  if (primary && tryFile(primary)) return primary;
  if (primary && !path.extname(primary)) {
    const asIndex = path.join(primary, "index.html");
    if (tryFile(asIndex)) return asIndex;
  }
  if (rel.indexOf("/count/img/") === 0 || rel.indexOf("count/img/") === 0) {
    const name = path.basename(rel);
    const asset = safeJoin(ASSETS, path.join("count", "img", name));
    if (asset && tryFile(asset)) return asset;
  }
  if (rel.indexOf("/__cursor/assets/") === 0) {
    const asset = safeJoin(ASSETS, rel.slice("/__cursor/assets/".length));
    if (asset && tryFile(asset)) return asset;
  }
  return null;
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (chunk) {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () { resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

async function proxyAuth(req, res, url) {
  if (!/^\/api\/shop-apps(?:\/|$)/.test(url.pathname)) {
    send(res, 404, { "Content-Type": "application/json" }, "{\"error\":\"not found\"}");
    return;
  }
  const target = AUTH_UPSTREAM + url.pathname + url.search;
  const headers = { Accept: "application/json" };
  if (req.headers["content-type"]) headers["Content-Type"] = req.headers["content-type"];
  if (req.headers.authorization) headers.Authorization = req.headers.authorization;
  let body;
  if (req.method !== "GET" && req.method !== "HEAD") {
    try { body = await readBody(req); } catch (e) {
      send(res, 413, { "Content-Type": "application/json" }, "{\"error\":\"too large\"}");
      return;
    }
  }
  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers: headers,
      body: body && body.length ? body : undefined
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    const out = {
      "Content-Type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    };
    res.writeHead(upstream.status, out);
    res.end(buf);
  } catch (e) {
    send(res, 502, { "Content-Type": "application/json" }, "{\"error\":\"sign-in unavailable\"}");
  }
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (url.pathname.indexOf("/api/shop-apps") === 0) {
    proxyAuth(req, res, url);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, { "Content-Type": "text/plain; charset=utf-8" }, "Method not allowed");
    return;
  }
  const filePath = resolveStatic(url.pathname);
  if (!filePath) {
    send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
    return;
  }
  const headers = fileHeaders(filePath);
  if (req.method === "HEAD") {
    send(res, 200, headers, "");
    return;
  }
  fs.readFile(filePath, function (err, data) {
    if (err) {
      send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
      return;
    }
    send(res, 200, headers, data);
  });
});

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "0.0.0.0";
server.listen(port, host, function () {
  console.log("Birkhill staff apps on http://127.0.0.1:" + port);
});
