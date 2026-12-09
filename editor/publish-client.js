// Talks to the dev server's /api (see vite-plugin-level-publisher.js). On a plain
// static host there is no API, so callers fall back to downloading the file.
const JSON_HEADERS = { "Content-Type": "application/json", "X-Carrot-Editor": "1" };

async function request(url, options) {
  const res = await fetch(url, { cache: "no-cache", ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body;
}

// What the dev server will do when you publish: { target: "pull-request" | "local", repo?, dryRun? },
// or null when there is no server (a static host), where Publish downloads a file instead.
export async function getPublishInfo() {
  try {
    const status = await request("/api/status");
    return status.canPublish === true ? status : null;
  } catch {
    return null;
  }
}

// With a server the list is whatever is live (on GitHub's main, or in ./levels when local);
// without one it falls back to the manifest bundled with the page.
export async function fetchPublished(viaServer) {
  try {
    const { levels } = await request(viaServer ? "/api/levels" : "./levels/manifest.json");
    return Array.isArray(levels) ? levels : [];
  } catch {
    return [];
  }
}

export const fetchPublishedLevel = (file, viaServer) => request(viaServer ? `/api/levels/file/${encodeURIComponent(file)}` : `./levels/${encodeURIComponent(file)}`);
export const releaseStatus = (number) => request(`/api/releases/${number}`);
export const publishLevel = (level) => request("/api/levels", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(level) });
export const unpublishLevel = (id) => request(`/api/levels/${encodeURIComponent(id)}`, { method: "DELETE", headers: JSON_HEADERS });
export const reorderPublished = (order) => request("/api/levels/order", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ order }) });
