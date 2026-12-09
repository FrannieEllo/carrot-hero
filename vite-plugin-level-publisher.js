// Dev/preview-server API behind the editor's Publish button. Where Publish lands depends on
// the store: a pull request on GitHub for the owner to merge (when `gh` is available), or just
// ./levels otherwise. See publishTarget() below.
import path from "node:path";
import { createGhRunner, detectRepo, isGhLoggedIn } from "./github-cli.js";
import { createGithubRelease } from "./level-release.js";
import { LevelStoreError, createLocalStore } from "./level-store.js";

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

export function createLevelApi(store) {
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
      if (req.method === "GET" && route === "/api/status") return send(res, 200, { canPublish: true, ...store.describe() });
      if (req.method === "GET" && route === "/api/levels") return send(res, 200, await store.readManifest());
      if (req.method === "POST" && route === "/api/levels") return send(res, 200, await store.publish(await readJson(req)));
      if (req.method === "PUT" && route === "/api/levels/order") {
        const body = await readJson(req);
        return send(res, 200, await store.reorder(body?.order));
      }
      const file = route.match(/^\/api\/levels\/file\/([^/]+)$/);
      if (req.method === "GET" && file) return send(res, 200, await store.readLevel(decodeURIComponent(file[1])));
      const release = route.match(/^\/api\/releases\/(\d+)$/);
      if (req.method === "GET" && release && store.releaseStatus) return send(res, 200, await store.releaseStatus(Number(release[1])));
      const one = route.match(/^\/api\/levels\/([^/]+)$/);
      if (req.method === "DELETE" && one) return send(res, 200, await store.unpublish(decodeURIComponent(one[1])));
      return send(res, 404, { error: "Not found." });
    } catch (err) {
      if (err instanceof LevelStoreError) return send(res, err.status, { error: err.message });
      console.error("[level-publisher]", err);
      return send(res, 500, { error: "Unexpected server error." });
    }
  };
}

// CARROT_PUBLISH picks where Publish lands:
//   (unset)  pull request: open a PR on this repo for the owner to merge (needs `gh`, logged in)
//   dry-run  like the above but read-only: nothing is created on GitHub (for trying the flow safely)
//   local    just write ./levels, like the first version
export async function publishTarget(root, env = process.env, deps = { detectRepo, isGhLoggedIn }) {
  const local = createLocalStore(path.join(root, "levels"));
  const mode = env.CARROT_PUBLISH ?? "pull-request";
  if (mode === "local") return { store: local, note: "Publish writes ./levels only (CARROT_PUBLISH=local)." };

  const repo = await deps.detectRepo(root);
  if (!repo || !(await deps.isGhLoggedIn())) {
    return { store: local, note: "Publish writes ./levels only: it needs a GitHub repo and a logged-in `gh` (run `gh auth login`) to open pull requests." };
  }
  const dryRun = mode === "dry-run";
  const store = createGithubRelease({ gh: createGhRunner(), repo, dryRun });
  return { store, note: dryRun ? `Publish is a DRY RUN against ${repo}: nothing will be created on GitHub.` : `Publish opens a pull request on ${repo} for the owner to merge; it goes live after that.` };
}

export default function levelPublisher() {
  let root;
  const install = async (server) => {
    const { store, note } = await publishTarget(root);
    console.log(`[level-publisher] ${note}`);
    server.middlewares.use(createLevelApi(store));
  };
  return {
    name: "carrot-hero-level-publisher",
    configResolved(config) {
      root = config.root;
    },
    configureServer: (server) => install(server),
    configurePreviewServer: (server) => install(server),
  };
}
