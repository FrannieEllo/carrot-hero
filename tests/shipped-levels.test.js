import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { validateLevel } from "../level-schema.js";

const read = async (file) => JSON.parse(await readFile(new URL(`../levels/${file}`, import.meta.url), "utf8"));

test("every level in the shipped manifest exists, is valid, and has a matching id", async () => {
  const { levels } = await read("manifest.json");
  assert.ok(levels.length >= 2, "the game ships with at least its original two levels");
  for (const entry of levels) {
    const level = await read(entry.file);
    const { ok, errors } = validateLevel(level);
    assert.deepEqual(errors, [], entry.file);
    assert.equal(ok, true);
    assert.equal(level.id, entry.id);
    assert.equal(entry.file, `${entry.id}.json`);
  }
  assert.equal(new Set(levels.map((l) => l.id)).size, levels.length);
});
