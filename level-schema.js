// Shared level format. Imported by the game, the editor and the publish server so
// all three agree on what a valid level is. Must stay free of DOM/Node APIs.

export const SCHEMA_VERSION = 1;

// `box` is the collider size used by the game; `image` is the sprite drawn on top
// of it (native size, centered), which is how the original hand-built levels work.
export const OBJECT_TYPES = {
  start: {
    label: "Player start",
    box: { w: 48, h: 112 },
    image: { src: "assets/player-idle-1.png", w: 48, h: 112 },
    singleton: true,
  },
  exit: {
    label: "Barn (exit)",
    box: { w: 200, h: 400 },
    image: { src: "assets/barn.png", w: 516, h: 408 },
    singleton: true,
  },
  ground: {
    label: "Ground",
    box: { w: 800, h: 50 },
    image: { src: "assets/Ground.png", w: 800, h: 60 }, // tiled sideways to the piece's width
    props: { w: 800 },
  },
  platform: {
    label: "Platform",
    box: { w: 115, h: 25 },
    image: { src: "assets/Platform.png", w: 115, h: 25 },
  },
  falling: {
    label: "Falling platform",
    box: { w: 115, h: 20 },
    image: { src: "assets/falling.png", w: 115, h: 25 },
  },
  spikes: {
    label: "Spikes",
    box: { w: 26, h: 104 }, // as drawn: tips pointing left. Up/down swap width and height.
    image: { src: "assets/spikes.png", w: 26, h: 104 },
    props: { facing: "up" },
  },
  bug: {
    label: "Stink bug",
    box: { w: 56, h: 56 },
    image: { src: "assets/bug-1.png", w: 56, h: 56 },
    props: { patrol: 200 },
  },
  carrot: {
    label: "Carrot",
    box: { w: 50, h: 50 },
    image: { src: "assets/carrot-1.png", w: 56, h: 56 },
  },
  // Looks like a carrot (with a faint sheen) until the farmer gets within `radius`,
  // then turns into a stink bug that patrols `patrol` pixels to its right and back.
  fakecarrot: {
    label: "False carrot",
    box: { w: 50, h: 50 },
    image: { src: "assets/carrot-1.png", w: 56, h: 56 },
    props: { radius: 150, patrol: 150 },
  },
};

// Which way the spikes' tips point. The sprite is drawn pointing left, so each
// direction is that many degrees clockwise from it.
export const FACINGS = ["up", "right", "down", "left"];
export const FACING_DEGREES = { left: 0, up: 90, right: 180, down: 270 };

export const LIMITS = {
  maxObjects: 800,
  coordinate: 20000,
  maxPatrol: 2000,
  minGroundWidth: 100,
  minTriggerRadius: 40,
  maxTriggerRadius: 600,
  maxMessages: 12,
  maxMessageLength: 120,
  maxCarrotsInHud: 5, // the game HUD only has five carrot slots
};

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;

export function isValidId(id) {
  return typeof id === "string" && ID_PATTERN.test(id);
}

export function slugify(text) {
  const slug = String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
    .replace(/-+$/g, "");
  return slug || "level";
}

export function newLevelId(name, random = Math.random) {
  return `${slugify(name)}-${random().toString(36).slice(2, 6).padEnd(4, "0")}`;
}

// Collider and sprite sizes for one placed object. Ground is the only piece whose
// width is per-object.
const sidewaysSpikes = (obj) => obj.type === "spikes" && (obj.facing === "up" || obj.facing === "down");
export function boxOf(obj) {
  const { box } = OBJECT_TYPES[obj.type];
  if (sidewaysSpikes(obj)) return { w: box.h, h: box.w };
  return obj.type === "ground" ? { w: obj.w, h: box.h } : box;
}
export function imageSizeOf(obj) {
  const { image } = OBJECT_TYPES[obj.type];
  if (sidewaysSpikes(obj)) return { w: image.h, h: image.w };
  return obj.type === "ground" ? { w: obj.w, h: image.h } : image;
}

export function createObject(type, x, y) {
  const def = OBJECT_TYPES[type];
  return { type, x, y, ...(def.props ?? {}) };
}

// A level that is already winnable: flat ground, a start and a barn.
export function createBlankLevel(name = "Untitled level", id = newLevelId(name)) {
  const level = {
    version: SCHEMA_VERSION,
    id,
    name,
    author: "",
    messages: [],
    world: { left: 0, right: 0, ceiling: 0 },
    objects: [
      createObject("ground", 0, 500),
      createObject("ground", 800, 500),
      createObject("start", -300, 419),
      createObject("exit", 1000, 275),
    ],
  };
  level.world = computeWorld(level.objects);
  return level;
}

export function objectBounds(obj) {
  const { w, h } = boxOf(obj);
  return { left: obj.x - w / 2, right: obj.x + w / 2, top: obj.y - h / 2, bottom: obj.y + h / 2 };
}

// Invisible walls at the left/right of the ground, plus a ceiling. Ground defines
// the playable width; with no ground, fall back to every object.
export function computeWorld(objects) {
  const ground = objects.filter((o) => o.type === "ground");
  const basis = ground.length ? ground : objects;
  if (!basis.length) return { left: -800, right: 800, ceiling: -300 };
  const boxes = basis.map(objectBounds);
  const left = Math.min(...boxes.map((b) => b.left));
  const right = Math.max(...boxes.map((b) => b.right));
  const topmost = Math.min(...objects.map((o) => objectBounds(o).top));
  return { left: Math.round(left), right: Math.round(right), ceiling: Math.round(Math.min(topmost, 0) - 300) };
}

const isFiniteNumber = (n) => typeof n === "number" && Number.isFinite(n);

// Returns { ok, errors, warnings }. Errors block testing/publishing; warnings don't.
export function validateLevel(level) {
  const errors = [];
  const warnings = [];
  const fail = (msg) => errors.push(msg);

  if (!level || typeof level !== "object" || Array.isArray(level)) {
    return { ok: false, errors: ["Level is not an object."], warnings };
  }
  if (level.version !== SCHEMA_VERSION) fail(`Unsupported version (expected ${SCHEMA_VERSION}).`);
  if (!isValidId(level.id)) fail("Level id must be lowercase letters, numbers and dashes.");
  if (typeof level.name !== "string" || !level.name.trim() || level.name.length > 60) {
    fail("Give the level a name (up to 60 characters).");
  }
  if (typeof level.author !== "string" || level.author.length > 60) fail("Author must be 60 characters or fewer.");

  const w = level.world;
  if (
    !w ||
    ![w.left, w.right, w.ceiling].every(isFiniteNumber) ||
    Math.abs(w.left) > LIMITS.coordinate ||
    Math.abs(w.right) > LIMITS.coordinate ||
    Math.abs(w.ceiling) > LIMITS.coordinate ||
    w.right - w.left < 400
  ) {
    fail("World bounds are missing or too small.");
  }

  if (!Array.isArray(level.objects)) {
    fail("Level has no object list.");
    return { ok: false, errors, warnings };
  }
  if (level.objects.length > LIMITS.maxObjects) fail(`Too many objects (max ${LIMITS.maxObjects}).`);

  if (level.world && level.world.manual !== undefined && typeof level.world.manual !== "boolean") fail("World bounds setting is invalid.");

  const messages = level.messages ?? [];
  if (!Array.isArray(messages) || messages.length > LIMITS.maxMessages) {
    fail(`A level can have up to ${LIMITS.maxMessages} messages.`);
  } else {
    messages.forEach((m, i) => {
      if (!m || !isFiniteNumber(m.from) || !isFiniteNumber(m.to) || m.from > m.to || typeof m.text !== "string" || m.text.length > LIMITS.maxMessageLength) {
        fail(`Message ${i + 1} needs a from/to range and text up to ${LIMITS.maxMessageLength} characters.`);
      }
    });
  }

  const counts = {};
  level.objects.slice(0, LIMITS.maxObjects).forEach((obj, i) => {
    const def = obj && OBJECT_TYPES[obj.type];
    if (!def) return fail(`Object ${i + 1} has an unknown type.`);
    counts[obj.type] = (counts[obj.type] ?? 0) + 1;
    if (![obj.x, obj.y].every(isFiniteNumber) || Math.abs(obj.x) > LIMITS.coordinate || Math.abs(obj.y) > LIMITS.coordinate) {
      fail(`${def.label} ${i + 1} is out of bounds.`);
    }
    if (obj.type === "ground" && !(Number.isInteger(obj.w) && obj.w >= LIMITS.minGroundWidth && obj.w <= LIMITS.coordinate)) {
      fail(`Ground width must be a whole number from ${LIMITS.minGroundWidth} to ${LIMITS.coordinate}.`);
    }
    if ((obj.type === "bug" || obj.type === "fakecarrot") && !(Number.isInteger(obj.patrol) && obj.patrol >= 0 && obj.patrol <= LIMITS.maxPatrol)) {
      fail(`${def.label} patrol must be a whole number from 0 to ${LIMITS.maxPatrol}.`);
    }
    if (obj.type === "fakecarrot" && !(Number.isInteger(obj.radius) && obj.radius >= LIMITS.minTriggerRadius && obj.radius <= LIMITS.maxTriggerRadius)) {
      fail(`False carrot trigger distance must be a whole number from ${LIMITS.minTriggerRadius} to ${LIMITS.maxTriggerRadius}.`);
    }
    if (obj.type === "spikes" && !FACINGS.includes(obj.facing)) fail("Spikes need a direction: up, right, down or left.");
  });

  if (counts.start !== 1) fail("Place exactly one player start.");
  if (counts.exit !== 1) fail("Place exactly one barn (exit).");
  if (!counts.ground) warnings.push("There is no ground — the player will fall immediately.");
  if (!counts.carrot) warnings.push("No carrots yet.");
  if ((counts.carrot ?? 0) > LIMITS.maxCarrotsInHud) {
    warnings.push(`The HUD only shows ${LIMITS.maxCarrotsInHud} carrots; extra ones still count but won't be displayed.`);
  }

  const start = level.objects.find((o) => o.type === "start");
  if (start) {
    const tooClose = level.objects.some((o) => (o.type === "bug" || o.type === "spikes") && Math.abs(o.x - start.x) < 150 && Math.abs(o.y - start.y) < 150);
    if (tooClose) warnings.push("A hazard sits right next to the player start.");
  }

  return { ok: errors.length === 0, errors, warnings };
}

// Keeps only known fields so hand-edited or old files can't smuggle extra data in.
export function sanitizeLevel(level) {
  const clean = {
    version: level.version,
    id: level.id,
    name: String(level.name ?? "").trim(),
    author: String(level.author ?? "").trim(),
    messages: (Array.isArray(level.messages) ? level.messages : []).map((m) => ({ from: m?.from, to: m?.to, text: m?.text })),
    world: { left: level.world?.left, right: level.world?.right, ceiling: level.world?.ceiling, ...(level.world?.manual ? { manual: true } : {}) },
    objects: (Array.isArray(level.objects) ? level.objects : []).map((o) => {
      const out = { type: o?.type, x: o?.x, y: o?.y };
      if (o?.type === "bug" || o?.type === "fakecarrot") out.patrol = o.patrol;
      if (o?.type === "fakecarrot") out.radius = o.radius;
      if (o?.type === "ground") out.w = o.w;
      if (o?.type === "spikes") {
        out.facing = o.facing;
        // The deployed game reads levels straight from main, and code from before `facing`
        // rejects spikes without a boolean `flip`. Keep it (derived) so such a level still
        // loads there; only left/right can be expressed. Safe to drop once nothing old is deployed.
        out.flip = o.facing === "right";
      }
      return out;
    }),
  };
  return clean;
}

// Fingerprint of everything the game sees, so "tested" status is dropped when the
// level changes. Name/author don't affect play and are excluded.
export function playableFingerprint(level) {
  const text = JSON.stringify([level.world, level.objects, level.messages ?? []]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

// Fills in fields that older drafts were saved without.
export function upgradeLevel(level) {
  level.messages ??= [];
  for (const obj of level.objects ?? []) {
    if (obj.type === "ground") obj.w ??= OBJECT_TYPES.ground.props.w;
    if (obj.type === "spikes" && "flip" in obj) { // the first editor version only mirrored left-pointing spikes
      obj.facing ??= obj.flip ? "right" : "left";
      delete obj.flip;
    }
  }
  return level;
}

// Recomputes the world bounds unless the author pinned them by hand.
export function updateWorld(level) {
  if (!level.world.manual) level.world = computeWorld(level.objects);
}
