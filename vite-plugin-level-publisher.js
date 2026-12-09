// Dev/preview-server API behind the editor's Publish button. Writes into ./levels.
import path from "node:path";
import { LevelStoreError, publishLevel, readManifest, reorderLevels, unpublishLevel } from "./level-store.js";

const MAX_BODY_BYTES = 256 * 1024;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let tooLarge = false;
    req.on("data", (chunk) => {
      if (tooLarge) return; // discard the rest; the caller answers 413 and closes the connection
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        reject(new LevelStoreError("Level is too large.", 413));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new LevelStoreError("Body must be valid JSON."));
      }
    });
    req.on("error", reject);
  });
}

function send(res, status, body) {
  res.statusCode = status;
  if (status === 413) res.setHeader("Connection", "close");
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export function createLevelApi(levelsDir) {
  return async function levelApi(req, res, next) {
    const url = new URL(req.url, "http://localhost");
    if (!url.pathname.startsWith("/api/")) return next();

    // `npm run host` exposes the dev server to the network; only the machine
    // running it may change the game's levels.
    if (!LOOPBACK.has(req.socket.remoteAddress)) return send(res, 403, { error: "Publishing is local-only." });
    // A custom header forces a CORS preflight, so other websites can't POST here.
    if (req.method !== "GET" && req.headers["x-carrot-editor"] !== "1") return send(res, 403, { error: "Missing editor header." });

    try {
      const route = url.pathname.replace(/\/+$/, "");
      if (req.method === "GET" && route === "/api/status") return send(res, 200, { canPublish: true });
      if (req.method === "GET" && route === "/api/levels") return send(res, 200, await readManifest(levelsDir));
      if (req.method === "POST" && route === "/api/levels") return send(res, 200, await publishLevel(levelsDir, await readJson(req)));
      if (req.method === "PUT" && route === "/api/levels/order") {
        const body = await readJson(req);
        return send(res, 200, await reorderLevels(levelsDir, body?.order));
      }
      const match = route.match(/^\/api\/levels\/([^/]+)$/);
      if (req.method === "DELETE" && match) return send(res, 200, await unpublishLevel(levelsDir, decodeURIComponent(match[1])));
      return send(res, 404, { error: "Not found." });
    } catch (err) {
      if (err instanceof LevelStoreError) return send(res, err.status, { error: err.message });
      console.error("[level-publisher]", err);
      return send(res, 500, { error: "Unexpected server error." });
    }
  };
}

export default function levelPublisher() {
  let levelsDir;
  return {
    name: "carrot-hero-level-publisher",
    configResolved(config) {
      levelsDir = path.join(config.root, "levels");
    },
    configureServer(server) {
      server.middlewares.use(createLevelApi(levelsDir));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createLevelApi(levelsDir));
    },
  };
}
