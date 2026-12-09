// Talks to the dev server's /api (see vite-plugin-level-publisher.js). On a plain
// static host there is no API, so callers fall back to downloading the file.
const JSON_HEADERS = { "Content-Type": "application/json", "X-Carrot-Editor": "1" };

async function request(url, options) {
  const res = await fetch(url, { cache: "no-cache", ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body;
}

export async function detectPublishServer() {
  try {
    const status = await request("/api/status");
    return status.canPublish === true;
  } catch {
    return false;
  }
}

// Works on any host: the manifest is just a static file.
export async function fetchPublished() {
  try {
    const { levels } = await request("./levels/manifest.json");
    return Array.isArray(levels) ? levels : [];
  } catch {
    return [];
  }
}

export const fetchPublishedLevel = (file) => request(`./levels/${encodeURIComponent(file)}`);
export const publishLevel = (level) => request("/api/levels", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(level) });
export const unpublishLevel = (id) => request(`/api/levels/${encodeURIComponent(id)}`, { method: "DELETE", headers: JSON_HEADERS });
export const reorderPublished = (order) => request("/api/levels/order", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ order }) });
