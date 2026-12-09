// Node-only: reads/writes published levels in a `levels/` directory.
// Kept separate from the HTTP plugin so it can be tested against a temp directory.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isValidId, sanitizeLevel, validateLevel } from "./level-schema.js";

const MANIFEST = "manifest.json";

export class LevelStoreError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function writeAtomically(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file); // avoids the game ever fetching a half-written file
}

export async function readManifest(dir) {
  try {
    const parsed = JSON.parse(await readFile(path.join(dir, MANIFEST), "utf8"));
    return { levels: Array.isArray(parsed.levels) ? parsed.levels : [] };
  } catch (err) {
    if (err.code === "ENOENT") return { levels: [] };
    throw err;
  }
}

async function writeManifest(dir, manifest) {
  await writeAtomically(path.join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
}

// ---- Pure manifest transforms, shared by the local file store and the GitHub release ----

// Validates an incoming level and strips it down to the known fields.
export function prepareLevel(input) {
  const { ok, errors } = validateLevel(input);
  if (!ok) throw new LevelStoreError(errors.join(" "));
  return sanitizeLevel(input);
}

export function levelFileName(id) {
  return `${id}.json`;
}

// Returns a new manifest with `level` added (at the end) or updated in place.
export function manifestWithLevel(manifest, level, now = () => new Date()) {
  const levels = [...manifest.levels];
  const existing = levels.findIndex((entry) => entry.id === level.id);
  const entry = {
    id: level.id,
    name: level.name,
    author: level.author,
    file: levelFileName(level.id),
    publishedAt: existing >= 0 ? levels[existing].publishedAt : now().toISOString(),
    updatedAt: now().toISOString(),
  };
  if (existing >= 0) levels[existing] = entry;
  else levels.push(entry);
  return { levels };
}

export function manifestWithout(manifest, id) {
  if (!isValidId(id)) throw new LevelStoreError("Invalid level id.");
  const entry = manifest.levels.find((e) => e.id === id);
  if (!entry) throw new LevelStoreError("Level is not published.", 404);
  return { manifest: { levels: manifest.levels.filter((e) => e.id !== id) }, entry };
}

export function manifestInOrder(manifest, ids) {
  const current = manifest.levels.map((entry) => entry.id);
  const sameSet = Array.isArray(ids) && ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => current.includes(id));
  if (!sameSet) throw new LevelStoreError("Order must list every published level exactly once.");
  return { levels: ids.map((id) => manifest.levels.find((entry) => entry.id === id)) };
}

// ---- Local file store (a `levels/` directory) ----

export async function publishLevel(dir, input, now = () => new Date()) {
  const level = prepareLevel(input);
  await mkdir(dir, { recursive: true });
  await writeAtomically(path.join(dir, levelFileName(level.id)), `${JSON.stringify(level, null, 2)}\n`);
  const manifest = manifestWithLevel(await readManifest(dir), level, now);
  await writeManifest(dir, manifest);
  return manifest;
}

export async function unpublishLevel(dir, id) {
  const { manifest } = manifestWithout(await readManifest(dir), id);
  await writeManifest(dir, manifest); // manifest first: the game never points at a deleted file
  await rm(path.join(dir, levelFileName(id)), { force: true });
  return manifest;
}

export async function reorderLevels(dir, ids) {
  const manifest = manifestInOrder(await readManifest(dir), ids);
  await writeManifest(dir, manifest);
  return manifest;
}

// Level files are only ever served by manifest-listed, id-shaped names.
export const LEVEL_FILE_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}\.json$/;

export async function readLevelFile(dir, file) {
  if (!LEVEL_FILE_PATTERN.test(file)) throw new LevelStoreError("Invalid level file.");
  try {
    return JSON.parse(await readFile(path.join(dir, file), "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") throw new LevelStoreError("Level file not found.", 404);
    throw err;
  }
}

// The interface the HTTP API talks to, so it works the same for local files or GitHub.
export function createLocalStore(dir) {
  return {
    describe: () => ({ target: "local" }),
    readManifest: () => readManifest(dir),
    readLevel: (file) => readLevelFile(dir, file),
    publish: (level) => publishLevel(dir, level),
    unpublish: (id) => unpublishLevel(dir, id),
    reorder: (ids) => reorderLevels(dir, ids),
  };
}
