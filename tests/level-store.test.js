import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { LevelStoreError, publishLevel, readManifest, reorderLevels, unpublishLevel } from "../level-store.js";
import { createBlankLevel } from "../level-schema.js";

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "carrot-levels-"));
  try {
    await fn(path.join(dir, "levels"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const level = (name, id) => createBlankLevel(name, id);

test("readManifest returns an empty list when nothing is published", () =>
  withTempDir(async (dir) => assert.deepEqual(await readManifest(dir), { levels: [] })));

test("publishLevel writes the level file and appends to the manifest", () =>
  withTempDir(async (dir) => {
    const manifest = await publishLevel(dir, level("First", "first-aaaa"), () => new Date("2026-01-01T00:00:00Z"));
    assert.equal(manifest.levels.length, 1);
    assert.deepEqual(manifest.levels[0], {
      id: "first-aaaa",
      name: "First",
      author: "",
      file: "first-aaaa.json",
      publishedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const written = JSON.parse(await readFile(path.join(dir, "first-aaaa.json"), "utf8"));
    assert.equal(written.name, "First");
  }));

test("republishing keeps position and original publish date", () =>
  withTempDir(async (dir) => {
    await publishLevel(dir, level("One", "one-aaaa"), () => new Date("2026-01-01T00:00:00Z"));
    await publishLevel(dir, level("Two", "two-aaaa"), () => new Date("2026-01-02T00:00:00Z"));
    const manifest = await publishLevel(dir, level("One v2", "one-aaaa"), () => new Date("2026-02-01T00:00:00Z"));
    assert.deepEqual(manifest.levels.map((l) => l.name), ["One v2", "Two"]);
    assert.equal(manifest.levels[0].publishedAt, "2026-01-01T00:00:00.000Z");
    assert.equal(manifest.levels[0].updatedAt, "2026-02-01T00:00:00.000Z");
  }));

test("publishLevel rejects invalid levels and writes nothing", () =>
  withTempDir(async (dir) => {
    const bad = level("Bad", "bad-aaaa");
    bad.objects = [];
    await assert.rejects(publishLevel(dir, bad), LevelStoreError);
    await assert.rejects(publishLevel(dir, { ...level("Evil", "x"), id: "../../etc/passwd" }), LevelStoreError);
    await assert.rejects(readdir(dir), { code: "ENOENT" });
  }));

test("unpublishLevel removes the file and the manifest entry", () =>
  withTempDir(async (dir) => {
    await publishLevel(dir, level("One", "one-aaaa"));
    await publishLevel(dir, level("Two", "two-aaaa"));
    const manifest = await unpublishLevel(dir, "one-aaaa");
    assert.deepEqual(manifest.levels.map((l) => l.id), ["two-aaaa"]);
    assert.deepEqual((await readdir(dir)).sort(), ["manifest.json", "two-aaaa.json"]);
  }));

test("unpublishLevel errors", () =>
  withTempDir(async (dir) => {
    await assert.rejects(unpublishLevel(dir, "../manifest"), { status: 400 });
    await assert.rejects(unpublishLevel(dir, "missing-aaaa"), { status: 404 });
  }));

test("reorderLevels requires every id exactly once", () =>
  withTempDir(async (dir) => {
    await publishLevel(dir, level("One", "one-aaaa"));
    await publishLevel(dir, level("Two", "two-aaaa"));
    const manifest = await reorderLevels(dir, ["two-aaaa", "one-aaaa"]);
    assert.deepEqual(manifest.levels.map((l) => l.id), ["two-aaaa", "one-aaaa"]);
    for (const bad of [["one-aaaa"], ["one-aaaa", "one-aaaa"], ["one-aaaa", "nope"], "one-aaaa", null]) {
      await assert.rejects(reorderLevels(dir, bad), LevelStoreError);
    }
  }));

// ---- pure manifest transforms (shared by the local store and any remote publisher) ----
import { levelFileName, manifestInOrder, manifestWithLevel, manifestWithout, prepareLevel } from "../level-store.js";

const entry = (id, name = id) => ({ id, name, author: "", file: `${id}.json`, publishedAt: "p", updatedAt: "u" });

test("manifestWithLevel appends new levels and updates existing ones in place, without mutating", () => {
  const before = { levels: [entry("a-aaaa"), entry("b-bbbb")] };
  const snapshot = JSON.stringify(before);
  const added = manifestWithLevel(before, level("C", "c-cccc"), () => new Date("2026-01-01T00:00:00Z"));
  assert.deepEqual(added.levels.map((l) => l.id), ["a-aaaa", "b-bbbb", "c-cccc"]);
  assert.equal(added.levels[2].publishedAt, "2026-01-01T00:00:00.000Z");
  const updated = manifestWithLevel(before, level("A renamed", "a-aaaa"), () => new Date("2026-02-01T00:00:00Z"));
  assert.deepEqual(updated.levels.map((l) => l.name), ["A renamed", "b-bbbb"]);
  assert.equal(updated.levels[0].publishedAt, "p"); // keeps its original publish date
  assert.equal(JSON.stringify(before), snapshot);
});

test("manifestWithout returns the removed entry, and rejects bad or unknown ids", () => {
  const before = { levels: [entry("a-aaaa", "Alpha"), entry("b-bbbb")] };
  const { manifest, entry: removed } = manifestWithout(before, "a-aaaa");
  assert.deepEqual(manifest.levels.map((l) => l.id), ["b-bbbb"]);
  assert.equal(removed.name, "Alpha");
  assert.throws(() => manifestWithout(before, "../x"), { status: 400 });
  assert.throws(() => manifestWithout(before, "nope-aaaa"), { status: 404 });
});

test("manifestInOrder needs every id exactly once", () => {
  const before = { levels: [entry("a-aaaa"), entry("b-bbbb")] };
  assert.deepEqual(manifestInOrder(before, ["b-bbbb", "a-aaaa"]).levels.map((l) => l.id), ["b-bbbb", "a-aaaa"]);
  for (const bad of [["a-aaaa"], ["a-aaaa", "a-aaaa"], ["a-aaaa", "z-zzzz"], null]) assert.throws(() => manifestInOrder(before, bad), LevelStoreError);
});

test("prepareLevel validates, strips unknown fields, and names files after the id", () => {
  assert.throws(() => prepareLevel({ ...level("Bad", "bad-aaaa"), objects: [] }), LevelStoreError);
  const clean = prepareLevel({ ...level("Ok", "ok-aaaa"), secret: "x" });
  assert.equal("secret" in clean, false);
  assert.equal(levelFileName(clean.id), "ok-aaaa.json");
});
