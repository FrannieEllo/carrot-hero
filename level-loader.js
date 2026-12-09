// Game-side support for editor-made levels: fetch published levels and turn level
// data into p5play sprites. index.js owns the groups; they're passed in.
import { FACING_DEGREES, OBJECT_TYPES, upgradeLevel, validateLevel } from "./level-schema.js";

export const TEST_LEVEL_STORAGE_KEY = "carrot-hero:test-level";

// Levels are data, so the deployed site reads them straight from `main` instead of the
// copy baked into the last deploy: merging a new level to main makes it playable without
// redeploying. (raw.githubusercontent.com sends CORS headers and caches for ~5 minutes.)
export const REMOTE_LEVELS_URL = "https://raw.githubusercontent.com/FrannieEllo/carrot-hero/main/levels/";
export const LOCAL_LEVELS_URL = "./levels/";

// Where to look for levels, best first. Local development reads ./levels directly so a level
// published from the editor shows up immediately and the game works offline. Deployed, the
// remote copy wins and the bundled one is the fallback.
export function levelSources(hostname = globalThis.location?.hostname ?? "") {
  const isLocal = hostname === "" || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  return isLocal ? [LOCAL_LEVELS_URL] : [REMOTE_LEVELS_URL, LOCAL_LEVELS_URL];
}

export async function loadLevels(sources = levelSources(), fetchFn = fetch) {
  for (const baseUrl of sources) {
    const levels = await loadPublishedLevels(baseUrl, fetchFn);
    if (levels.length > 0) return levels;
  }
  return [];
}

export async function loadPublishedLevels(baseUrl = "./levels/", fetchFn = fetch) {
  try {
    const res = await fetchFn(`${baseUrl}manifest.json`, { cache: "no-cache" });
    if (!res.ok) return [];
    const { levels: entries } = await res.json();
    const loaded = await Promise.all(
      entries.map(async (entry) => {
        try {
          const levelRes = await fetchFn(`${baseUrl}${entry.file}`, { cache: "no-cache" });
          const level = upgradeLevel(await levelRes.json());
          const { ok, errors } = validateLevel(level);
          if (!ok) throw new Error(errors.join(" "));
          return level;
        } catch (err) {
          // One broken file shouldn't take the whole game down.
          console.warn(`Skipping level "${entry.id}":`, err.message);
          return null;
        }
      })
    );
    return loaded.filter(Boolean);
  } catch (err) {
    console.warn("Could not load published levels:", err.message);
    return [];
  }
}

// The editor's Test button stores the draft here and opens the game with ?test=1.
export function loadTestLevel(storage = globalThis.localStorage, search = globalThis.location?.search ?? "") {
  if (!new URLSearchParams(search).has("test")) return null;
  try {
    const level = upgradeLevel(JSON.parse(storage.getItem(TEST_LEVEL_STORAGE_KEY)));
    return validateLevel(level).ok ? level : null;
  } catch {
    return null;
  }
}

// A patrolling bug walks from its placed x out to x + patrol and back. Called every
// frame, so a bug that gets nudged still turns around at the ends.
export function stepPatrol(bug, speed) {
  const p = bug.patrol;
  if (!p) return;
  if (bug.x >= p.maxX) p.dir = -1;
  else if (bug.x <= p.minX) p.dir = 1;
  bug.vel.x = p.dir * speed;
  bug.mirror.x = p.dir === 1; // the art faces left, so mirror while heading right
}

// The tutorial text for wherever the player is standing; first matching range wins.
export function messageAt(level, x) {
  return level.messages?.find((m) => x > m.from && x < m.to)?.text ?? "";
}

// A false carrot has been tripped: swap it for a stink bug in the same spot, which
// patrols like any other bug. Returns the new bug.
export function revealFakeCarrot(fake, bugsGroup) {
  const { x, y, disguise } = fake;
  fake.remove();
  const bug = new bugsGroup.Sprite(x, y);
  if (disguise.patrol > 0) bug.patrol = { minX: x, maxX: x + disguise.patrol, dir: 1 };
  return bug;
}

// groups: { walls, ground, platform, falling, spikes, bugs, carrots, fakeCarrots, exit }
// groundImage(width) supplies the sprite image for a ground piece of that width.
// Returns the player's start position and the exit sprite.
export function buildLevel(level, groups, { groundImage = () => "./assets/Ground.png" } = {}) {
  const { world } = level;

  new groups.walls.Sprite(world.left, 250);
  new groups.walls.Sprite(world.right, 250);
  const span = world.right - world.left;
  const ceiling = new groups.walls.Sprite((world.left + world.right) / 2, world.ceiling, 30, span + 2000);
  ceiling.rotation = 90;

  let start = { x: 0, y: 0 };
  let exitSprite = null;
  for (const obj of level.objects) {
    const { box } = OBJECT_TYPES[obj.type];
    switch (obj.type) {
      case "start":
        start = { x: obj.x, y: obj.y };
        break;
      case "ground": {
        const sprite = new groups.ground.Sprite(obj.x, obj.y, obj.w, box.h);
        sprite.img = groundImage(obj.w);
        break;
      }
      case "platform":
        new groups.platform.Sprite(obj.x, obj.y);
        break;
      case "falling":
        new groups.falling.Sprite(obj.x, obj.y);
        break;
      case "spikes": {
        const sprite = new groups.spikes.Sprite(obj.x, obj.y);
        sprite.rotation = FACING_DEGREES[obj.facing]; // the collider turns with the art
        break;
      }
      case "bug": {
        const bug = new groups.bugs.Sprite(obj.x, obj.y);
        if (obj.patrol > 0) bug.patrol = { minX: obj.x, maxX: obj.x + obj.patrol, dir: 1 };
        break;
      }
      case "carrot":
        new groups.carrots.Sprite(obj.x, obj.y);
        break;
      case "fakecarrot": {
        const fake = new groups.fakeCarrots.Sprite(obj.x, obj.y);
        fake.disguise = { radius: obj.radius, patrol: obj.patrol };
        break;
      }
      case "exit":
        exitSprite = new groups.exit.Sprite(obj.x, obj.y);
        break;
    }
  }
  return { start, exitSprite };
}
