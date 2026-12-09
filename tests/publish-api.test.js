import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBlankLevel } from "../level-schema.js";
import { createLevelApi, publishTarget } from "../vite-plugin-level-publisher.js";
import { createLocalStore } from "../level-store.js";

async function withServer(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "carrot-api-"));
  const levelsDir = path.join(dir, "levels");
  const handler = createLevelApi(createLocalStore(levelsDir));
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
    assert.deepEqual(await (await fetch(`${base}/api/status`)).json(), { canPublish: true, target: "local" });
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

// ---- the API in front of a pull-request store ----

async function withStore(store, fn) {
  const handler = createLevelApi(store);
  const server = http.createServer((req, res) => handler(req, res, () => ((res.statusCode = 418), res.end("next"))));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("the API reports the target and forwards publish, level files and release status to the store", async () => {
  const seen = [];
  const store = {
    describe: () => ({ target: "pull-request", repo: "o/r", dryRun: false }),
    readManifest: async () => ({ levels: [] }),
    readLevel: async (file) => ({ file }),
    publish: async (level) => (seen.push(["publish", level.id]), { levels: [], release: { url: "https://github.com/o/r/pull/9", number: 9 } }),
    unpublish: async (id) => (seen.push(["unpublish", id]), { levels: [], release: { number: 10 } }),
    reorder: async (order) => (seen.push(["reorder", order]), { levels: [], release: { number: 11 } }),
    releaseStatus: async (n) => ({ number: n, state: "open" }),
  };
  await withStore(store, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/status`)).json(), { canPublish: true, target: "pull-request", repo: "o/r", dryRun: false });
    assert.deepEqual(await (await fetch(`${base}/api/levels/file/level-1.json`)).json(), { file: "level-1.json" });
    assert.deepEqual(await (await fetch(`${base}/api/releases/9`)).json(), { number: 9, state: "open" });
    const published = await post(base, createBlankLevel("P", "p-aaaa"));
    assert.equal((await published.json()).release.number, 9);
    await fetch(`${base}/api/levels/p-aaaa`, { method: "DELETE", headers: editorHeaders });
    await fetch(`${base}/api/levels/order`, { method: "PUT", headers: editorHeaders, body: JSON.stringify({ order: ["b", "a"] }) });
    assert.deepEqual(seen, [["publish", "p-aaaa"], ["unpublish", "p-aaaa"], ["reorder", ["b", "a"]]]);
    assert.equal((await fetch(`${base}/api/releases/abc`)).status, 404);
  });
});

test("the API still demands the editor header and loopback for pull-request publishing", async () => {
  const store = { describe: () => ({}), publish: async () => assert.fail("must not be reached") };
  await withStore(store, async (base) => {
    assert.equal((await post(base, createBlankLevel("P", "p-bbbb"), { "Content-Type": "application/json" })).status, 403);
  });
});

test("a local store has no release status route", () =>
  withServer(async ({ base }) => {
    assert.equal((await fetch(`${base}/api/releases/1`)).status, 404);
  }));

// ---- where Publish lands ----

test("publishTarget picks pull requests, dry run or local files", async () => {
  const signedIn = { detectRepo: async () => "FrannieEllo/carrot-hero", isGhLoggedIn: async () => true };
  const cases = [
    ["default is a pull request", {}, signedIn, { target: "pull-request", repo: "FrannieEllo/carrot-hero", dryRun: false }],
    ["dry run reads only", { CARROT_PUBLISH: "dry-run" }, signedIn, { target: "pull-request", repo: "FrannieEllo/carrot-hero", dryRun: true }],
    ["local when asked", { CARROT_PUBLISH: "local" }, signedIn, { target: "local" }],
    ["local when gh is not logged in", {}, { ...signedIn, isGhLoggedIn: async () => false }, { target: "local" }],
    ["local when there is no GitHub remote", {}, { ...signedIn, detectRepo: async () => null }, { target: "local" }],
  ];
  for (const [name, env, deps, expected] of cases) {
    const { store, note } = await publishTarget("/tmp/some-checkout", env, deps);
    assert.deepEqual(store.describe(), expected, name);
    assert.ok(note.length > 0, `${name}: explains itself in the dev server log`);
  }
});
