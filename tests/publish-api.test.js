import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBlankLevel } from "../level-schema.js";
import { createLevelApi } from "../vite-plugin-level-publisher.js";

async function withServer(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "carrot-api-"));
  const levelsDir = path.join(dir, "levels");
  const handler = createLevelApi(levelsDir);
  const server = http.createServer((req, res) => handler(req, res, () => ((res.statusCode = 418), res.end("next"))));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ base, levelsDir });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
}
const editorHeaders = { "Content-Type": "application/json", "X-Carrot-Editor": "1" };
const post = (base, body, headers = editorHeaders) => fetch(`${base}/api/levels`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

test("status and passthrough", () =>
  withServer(async ({ base }) => {
    assert.deepEqual(await (await fetch(`${base}/api/status`)).json(), { canPublish: true });
    assert.equal((await fetch(`${base}/index.html`)).status, 418); // non-API requests go to the next middleware
  }));

test("publish, list, reorder, unpublish round trip", () =>
  withServer(async ({ base, levelsDir }) => {
    for (const [name, id] of [["One", "one-aaaa"], ["Two", "two-aaaa"]]) {
      const res = await post(base, createBlankLevel(name, id));
      assert.equal(res.status, 200);
    }
    const reorder = await fetch(`${base}/api/levels/order`, { method: "PUT", headers: editorHeaders, body: JSON.stringify({ order: ["two-aaaa", "one-aaaa"] }) });
    assert.deepEqual((await reorder.json()).levels.map((l) => l.id), ["two-aaaa", "one-aaaa"]);
    const del = await fetch(`${base}/api/levels/one-aaaa`, { method: "DELETE", headers: editorHeaders });
    assert.deepEqual((await del.json()).levels.map((l) => l.id), ["two-aaaa"]);
    assert.deepEqual((await readdir(levelsDir)).sort(), ["manifest.json", "two-aaaa.json"]);
  }));

test("rejections", async (t) => {
  await withServer(async ({ base, levelsDir }) => {
    const cases = [
      ["missing editor header", () => post(base, createBlankLevel("A", "a-aaaa"), { "Content-Type": "application/json" }), 403],
      ["invalid JSON", () => post(base, "{nope"), 400],
      ["invalid level", () => post(base, { ...createBlankLevel("A", "a-aaaa"), objects: [] }), 400],
      ["oversized body", () => post(base, JSON.stringify({ pad: "x".repeat(300 * 1024) })), 413],
      ["unknown route", () => fetch(`${base}/api/nope`), 404],
      ["unpublish missing", () => fetch(`${base}/api/levels/missing-aaaa`, { method: "DELETE", headers: editorHeaders }), 404],
    ];
    for (const [name, call, status] of cases) {
      await t.test(name, async () => {
        const res = await call();
        assert.equal(res.status, status);
      });
    }
    await assert.rejects(readdir(levelsDir), { code: "ENOENT" }); // nothing was written
  });
});
