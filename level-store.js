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

export async function publishLevel(dir, input, now = () => new Date()) {
  const { ok, errors } = validateLevel(input);
  if (!ok) throw new LevelStoreError(errors.join(" "));
  const level = sanitizeLevel(input);

  await mkdir(dir, { recursive: true });
  const file = `${level.id}.json`;
  await writeAtomically(path.join(dir, file), `${JSON.stringify(level, null, 2)}\n`);

  const manifest = await readManifest(dir);
  const existing = manifest.levels.findIndex((entry) => entry.id === level.id);
  const entry = {
    id: level.id,
    name: level.name,
    author: level.author,
    file,
    publishedAt: existing >= 0 ? manifest.levels[existing].publishedAt : now().toISOString(),
    updatedAt: now().toISOString(),
  };
  if (existing >= 0) manifest.levels[existing] = entry;
  else manifest.levels.push(entry);
  await writeManifest(dir, manifest);
  return manifest;
}

export async function unpublishLevel(dir, id) {
  if (!isValidId(id)) throw new LevelStoreError("Invalid level id.");
  const manifest = await readManifest(dir);
  if (!manifest.levels.some((entry) => entry.id === id)) throw new LevelStoreError("Level is not published.", 404);
  manifest.levels = manifest.levels.filter((entry) => entry.id !== id);
  await writeManifest(dir, manifest); // manifest first: the game never points at a deleted file
  await rm(path.join(dir, `${id}.json`), { force: true });
  return manifest;
}

export async function reorderLevels(dir, ids) {
  const manifest = await readManifest(dir);
  const current = manifest.levels.map((entry) => entry.id);
  const sameSet = Array.isArray(ids) && ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => current.includes(id));
  if (!sameSet) throw new LevelStoreError("Order must list every published level exactly once.");
  manifest.levels = ids.map((id) => manifest.levels.find((entry) => entry.id === id));
  await writeManifest(dir, manifest);
  return manifest;
}
