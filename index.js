// Shared level format. Imported by the game, the editor and the publish server so
// all three agree on what a valid level is. Must stay free of DOM/Node APIs.

const SCHEMA_VERSION = 1;

// `box` is the collider size used by the game; `image` is the sprite drawn on top
// of it (native size, centered), which is how the original hand-built levels work.
const OBJECT_TYPES = {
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
const FACINGS = ["up", "right", "down", "left"];
const FACING_DEGREES = { left: 0, up: 90, right: 180, down: 270 };

const LIMITS = {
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

function isValidId(id) {
  return typeof id === "string" && ID_PATTERN.test(id);
}

const isFiniteNumber = (n) => typeof n === "number" && Number.isFinite(n);

// Returns { ok, errors, warnings }. Errors block testing/publishing; warnings don't.
function validateLevel(level) {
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

// Fills in fields that older drafts were saved without.
function upgradeLevel(level) {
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

// Game-side support for editor-made levels: fetch published levels and turn level

const TEST_LEVEL_STORAGE_KEY = "carrot-hero:test-level";

// Levels are data, so the deployed site reads them straight from `main` instead of the
// copy baked into the last deploy: merging a new level to main makes it playable without
// redeploying. (raw.githubusercontent.com sends CORS headers and caches for ~5 minutes.)
const REMOTE_LEVELS_URL = "https://raw.githubusercontent.com/FrannieEllo/carrot-hero/main/levels/";
const LOCAL_LEVELS_URL = "./levels/";

// Where to look for levels, best first. Local development reads ./levels directly so a level
// published from the editor shows up immediately and the game works offline. Deployed, the
// remote copy wins and the bundled one is the fallback.
function levelSources(hostname = globalThis.location?.hostname ?? "") {
  const isLocal = hostname === "" || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  return isLocal ? [LOCAL_LEVELS_URL] : [REMOTE_LEVELS_URL, LOCAL_LEVELS_URL];
}

async function loadLevels(sources = levelSources(), fetchFn = fetch) {
  for (const baseUrl of sources) {
    const levels = await loadPublishedLevels(baseUrl, fetchFn);
    if (levels.length > 0) return levels;
  }
  return [];
}

async function loadPublishedLevels(baseUrl = "./levels/", fetchFn = fetch) {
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
function loadTestLevel(storage = globalThis.localStorage, search = globalThis.location?.search ?? "") {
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
function stepPatrol(bug, speed) {
  const p = bug.patrol;
  if (!p) return;
  if (bug.x >= p.maxX) p.dir = -1;
  else if (bug.x <= p.minX) p.dir = 1;
  bug.vel.x = p.dir * speed;
  bug.mirror.x = p.dir === 1; // the art faces left, so mirror while heading right
}

// The tutorial text for wherever the player is standing; first matching range wins.
function messageAt(level, x) {
  return level.messages?.find((m) => x > m.from && x < m.to)?.text ?? "";
}

// A false carrot has been tripped: swap it for a stink bug in the same spot, which
// patrols like any other bug. Returns the new bug.
function revealFakeCarrot(fake, bugsGroup) {
  const { x, y, disguise } = fake;
  fake.remove();
  const bug = new bugsGroup.Sprite(x, y);
  if (disguise.patrol > 0) bug.patrol = { minX: x, maxX: x + disguise.patrol, dir: 1 };
  return bug;
}

// groups: { walls, ground, platform, falling, spikes, bugs, carrots, fakeCarrots, exit }
// groundImage(width) supplies the sprite image for a ground piece of that width.
// Returns the player's start position and the exit sprite.
function buildLevel(level, groups, { groundImage = () => "./assets/Ground.png" } = {}) {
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

// The false carrot: drawn like a carrot with a faint, slightly-off sheen sweeping
// across it, then it turns into a stink bug when the farmer gets close.
// Pure functions so they can be tested without p5.

// The sheen is a pale violet, a colour no real carrot has.
const SHEEN = [240, 225, 255];
const SHEEN_STRENGTH = 0.5;
const BAND_HALF_WIDTH = 0.14;

// Returns a copy of an RGBA pixel buffer with a diagonal highlight band centred at
// `position` (0 = top-left corner, 1 = bottom-right). Transparent pixels are left
// alone so the carrot's silhouette is exactly the real carrot's.
function applySheen(rgba, width, height, position) {
  const out = new Uint8ClampedArray(rgba);
  const span = width + height - 2 || 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (out[i + 3] === 0) continue;
      const distance = Math.abs((x + y) / span - position);
      if (distance >= BAND_HALF_WIDTH) continue;
      const amount = (1 - distance / BAND_HALF_WIDTH) * SHEEN_STRENGTH;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(out[i + c] + (SHEEN[c] - out[i + c]) * amount);
    }
  }
  return out;
}

// The animation holds the carrot as players see it (carrot-1: the game's real carrots
// don't cycle frames) for PLAIN_FRAMES, then sweeps the band across it, and repeats.
const PLAIN_FRAMES = 6;
const SHEEN_SWEEP = [0.1, 0.35, 0.6, 0.85];
const FRAME_DELAY = 24; // game frames per animation frame: a ~1.6s shimmer every ~4s

function isWithin(a, b, radius) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= radius;
}

// Which animation the player shows, decided from game state alone. Kept free of p5play
// so it can be unit tested. Names match the ones registered in setup() in index.js.
function pickPlayerAnimation({ atExit, damaged, grounded }) {
  if (atExit) return "success";
  if (damaged) return "damage";
  if (!grounded) return "jump";
  return "idle";
}

console.log("Game start!");

let player, ground, platform, carrots, falling, g5;
let exit, bugs, spikes;
let playerIdle, playerJump, playerSuccess, playerDamage, bugsDefault;
let tutorialMessage;
let walls;
let carrotsDefault;
let fakeCarrots, fakeCarrotAni; // lookalike carrots that turn into stink bugs
let img, uncollectedimg, collectedimg, barnimg, bgImg, buttonImg, logoImg;
let gameoverImg, menubuttonImg, gameCompleteimg, playAgainImg;
var x1 = 0;
var x2;
var scrollSpeed = 0.25;
var score = 0;
var lives = 3;
var level = 0;
// Screen size. The ground's bottom edge stays pinned to the bottom of the screen,
// so extra height adds headroom above the player rather than empty space below.
const GAME_WIDTH = 800;
const GAME_HEIGHT = 600;
const GROUND_BOTTOM_Y = 525;
const CAMERA_REST_Y = GROUND_BOTTOM_Y - GAME_HEIGHT / 2;
const CAMERA_FOLLOW_BELOW_Y = GROUND_BOTTOM_Y - GAME_HEIGHT + 5; // player nears the top edge
const BUG_SPEED = 1; // px/frame
const REVEAL_FRAMES = 12; // how long a false carrot takes to pop into a stink bug
const REVEAL_START_SCALE = 0.3;
const FALL_DELAY_FRAMES = 30; // ~0.5s at 60fps between landing and the platform dropping
const DAMAGE_FRAMES = 20;     // how long the hurt sprite shows after a hit
let damagedUntil = 0;
// Menu art was laid out for a 500px-tall screen; this re-centers it.
const MENU_OFFSET_Y = (GAME_HEIGHT - 500) / 2;
// Every level is data (levels/*.json, made in the level editor); level N is levelData[N - 1].
let levelData = [];
let groundTile;              // Ground.png, tiled to build ground pieces of any width
let testLevel = null;        // set when the editor opens the game with ?test=1
let testResultSent = false;
let levelStart = { x: -750, y: 450 };
let total = "Carrots: " + score;
let hp = "Lives: " + lives; 

// game setup
window.setup = () => {
	bgImg = loadImage("./assets/game-background.png");
  img = loadImage("./assets/heart.png");
  uncollectedimg = loadImage("./assets/carrot-uncollected.png");
  collectedimg = loadImage("./assets/carrot-small.png");
  barnimg = loadImage("./assets/barn.png");
  buttonImg = loadImage("./assets/button.png");
  logoImg = loadImage("./assets/carrot-hero-logo.png");
  gameoverImg = loadImage("./assets/game-over.png");
  menubuttonImg = loadImage("./assets/menu-button.png");
  gameCompleteimg = loadImage("./assets/game-complete.png");
  loadImage("./assets/level-1.png");
  loadImage("./assets/level-2.png");
  playAgainImg = loadImage("./assets/play-again.png");


  // background & environment main
  createCanvas(GAME_WIDTH, GAME_HEIGHT);
  world.gravity.y = 90;
  score = 0;
  x2 = width;

  // exit barn
  exit = new Group();
  exit.width = 200;
  exit.height = 400;
  exit.collider = "static";
  exit.img = "./assets/barn.png";
  exit.layer = 1;

  // main player
  player = new Sprite(-750, 450);
  player.width = 48;
  player.height = 112;
  player.rotationLock = true;
  player.layer = 2;

  // idle animation
  playerIdle = loadAnimation(
    "./assets/player-idle-1.png",
    "./assets/player-idle-2.png");
  playerIdle.frameDelay = 30;

  // jumping animation
  playerJump = loadAnimation(
    "./assets/player-jump.png"
  );
  playerJump.frameDelay = 200;

  // success ending animation
  playerSuccess = loadAnimation(
    "./assets/player-success.png"
    );

  // damage animation
  playerDamage = loadAnimation(
    "./assets/player-damage-1.png",
  );

  // Register once and switch by name. Assigning an animation *object* every frame makes
  // p5play clone it each time once it's no longer the current one, restarting it at
  // frame 0 forever (the idle animation froze after the first jump).
  player.addAni("idle", playerIdle);
  player.addAni("jump", playerJump);
  player.addAni("success", playerSuccess);
  player.addAni("damage", playerDamage);
  player.ani = "idle";

  // bug animation
  bugsDefault = loadAnimation(
    "./assets/bug-1.png",
    "./assets/bug-2.png"
  );

  bugsDefault.frameDelay = 64;

  // spikes main
  spikes = new Group();
  spikes.width = 26;
  spikes.height = 104;
  spikes.collider = "static";
  spikes.img ="./assets/spikes.png";
  
  // walls main
  walls = new Group();
  walls.width = 30;
  walls.height = 4000;
  walls.collider = "static";
  walls.visible = false;


  // ground platforms main
  ground = new Group();
  ground.collider = "static";
  ground.friction = 0; // used to prevent player rotation


  // ghost flooring main
  g5 = new Sprite(0, 800, 100000, 50);
  g5.collider = "static";

  // standard platform tiles main
  platform = new Group();
  platform.w = 115;
  platform.h = 25;
  platform.tile = '=';
  platform.collider = "static";
  platform.friction = 0;
  platform.img = "./assets/Platform.png";

  // falling floor main
  falling = new Group();
  falling.w = 115;
  falling.h = 20;
  falling.collider = "static";
  falling.friction = 0;
  falling.img = "./assets/falling.png";
  

  // carrots main
  carrots = new Group();
  carrots.w = 50;
  carrots.h = 50;
  carrots.collider = "static";
  carrotsDefault = loadAnimation(
    "./assets/carrot-1.png",
    "./assets/carrot-2.png",
    "./assets/carrot-3.png",
    "./assets/carrot-4.png",
  );
  carrotsDefault.frameDelay = 32;

  // false carrots: the carrot as drawn, with a faint sheen sweeping across it now and then
  fakeCarrots = new Group();
  fakeCarrots.w = 50;
  fakeCarrots.h = 50;
  fakeCarrots.collider = "static";
  buildFakeCarrotAnimation();


  // stink bugs main
  bugs = new Group();
  bugs.w = 56;
  bugs.h = 56;
  //bugs.collider = "static";
  bugs.friction = 0;
  bugs.collider = "kinematic";

  testLevel = loadTestLevel();
  const ready = (start) => loadImage("./assets/Ground.png", (img) => {
    groundTile = img; // levels tile this image, so wait for it before building one
    start();
  });
  if (testLevel) { // editor preview: skip the menu and play only the draft
    levelData = [testLevel];
    ready(() => {
      level = 1;
      levels();
    });
  } else {
    Promise.all([loadLevels(), new Promise((resolve) => ready(resolve))]).then(([loaded]) => { levelData = loaded; });
  }
};

window.draw = () => {
  clear();
  image(bgImg, x1, 0, width, height);
  image(bgImg, x2, 0, width, height);
  
  x1 -= scrollSpeed;
  x2 -= scrollSpeed;
  
  if (x1 < -width){
    x1 = width;
  }
  if (x2 < -width){
    x2 = width;
  }
  if (level == 0) { // game menu
    player.x = 0;
    player.y = 0;
    player.visible = false; // otherwise the sprite draws on top of the play button
    // menu
    image(logoImg, 220, 25 + MENU_OFFSET_Y, logoImg.width, logoImg.height);
    image(barnimg, 245, 150 + MENU_OFFSET_Y, barnimg.width / 2, barnimg.height / 2);
    image(buttonImg, 265, 390 + MENU_OFFSET_Y, buttonImg.width, buttonImg.height);

  } else if (level == -1) { // game over menu
    player.x = 0;
    player.y = 0;
    player.visible = false;
    image(gameoverImg, 60, 150 + MENU_OFFSET_Y, gameoverImg.width, gameoverImg.height);
    image(menubuttonImg, 265, 325 + MENU_OFFSET_Y, menubuttonImg.width, menubuttonImg.height);
  } else if (level == -2) { // game complete -> you win!
    player.x = 0;
    player.y = 0;
    player.visible = false;
    image(gameCompleteimg, 125, 130 + MENU_OFFSET_Y, gameCompleteimg.width / 1.25, gameCompleteimg.height / 1.25);
    image(playAgainImg, 265, 325 + MENU_OFFSET_Y, menubuttonImg.width, menubuttonImg.height);

    
  }

  if (level != 0 && level != -1 && level != -2) {
    if (lives == 3) {
      image(img, 150, 50);
      image(img, 100, 50);
      image(img, 50, 50);
    } else if (lives == 2) {
      image(img, 100, 50);
      image(img, 50, 50);
    } else if (lives == 1) {
      image(img, 50, 50);
    }
    // hud - carrot score
    for (let i = 1; i < 6; i++) {
      image(uncollectedimg, 450 + i * 50, 40);
    }
    for (let x = 0; x < score; x++) {
      image(collectedimg, 500 + x * 50, 40);
    }

    // hud text health, score
    total = "Carrots: " + score;
    text(total, 400, 60);

    hp = "Lives: " + lives;
    text(hp, 300, 60);

    gameOver();

  }




  tutorialMessage = levelData[level - 1] ? messageAt(levelData[level - 1], player.x) : "";

  // tutorial message display
  text(tutorialMessage, width / 2, 150);
  textAlign(CENTER);


  // following lines are uncommented for debugging purposes
  // text("(" + mouseX + ", " + mouseY + ")", mouseX, mouseY);
  // allSprites.debug = mouse.pressing();
  
  carrots.ani = carrotsDefault;
  // Give each false carrot its animation once. Re-assigning it every frame restarts it,
  // which is why the real carrots (which do that) never leave their first frame.
  if (fakeCarrotAni) {
    for (const fake of fakeCarrots) {
      if (!fake.shimmering) {
        fake.ani = fakeCarrotAni;
        fake.shimmering = true;
      }
    }
  }

  bugs.ani = bugsDefault;

  // bugs that define a patrol walk back and forth between its ends
  for (const bug of bugs) stepPatrol(bug, BUG_SPEED);

  // a false carrot gives itself away when the farmer gets close
  if (level > 0) {
    for (const fake of [...fakeCarrots]) {
      if (isWithin(player, fake, fake.disguise.radius)) {
        const bug = revealFakeCarrot(fake, bugs);
        bug.revealedAt = frameCount;
        bug.scale = REVEAL_START_SCALE;
      }
    }
  }
  // the revealed bug pops up to full size over a few frames
  for (const bug of bugs) {
    if (bug.revealedAt !== undefined && bug.scale.x < 1) {
      bug.scale = Math.min(1, REVEAL_START_SCALE + ((frameCount - bug.revealedAt) / REVEAL_FRAMES) * (1 - REVEAL_START_SCALE));
    }
  }

  camera.x = player.x;
 //camera.y = player.y - 150;
  if (player.y < CAMERA_FOLLOW_BELOW_Y) {
    camera.y = player.y - 50;
  } else {
    camera.y = CAMERA_REST_Y;
  }
  // player x movement
  if (kb.pressing("right")) {
    player.vel.x = 5;
    player.mirror.x = false;
  } else if (kb.pressing("left")) {
    player.vel.x = -5;
    player.mirror.x = true;
  } else {
    player.vel.x = 0;
  }

  // player y movement
  if ((kb.presses("up") || kb.presses("space")) && isGrounded()) {
    player.vel.y = -27;
  } else if (kb.pressing("down")) {
    player.vel.y = 50;
  }

  // falling platforms: landing starts a short countdown, then the platform drops
  for (const plat of falling) {
    if (plat.fallAt === undefined && player.collides(plat)) {
      plat.fallAt = frameCount + FALL_DELAY_FRAMES;
    }
    if (plat.fallAt !== undefined && frameCount >= plat.fallAt) {
      plat.collider = "dynamic";
    }
  }

  // collision events
  if (player.overlapping(exit)) {
    let msg = "Woohoo! You made it to the end with " + score + " carrots!!";
    text(msg, width / 2, 90);
    textAlign(CENTER);
  } else if (player.collides(g5)) {
    lives -= 1;
    resetPlayer();
    console.log("Uh oh, you fell!");
  } else if (player.overlapped(exit)) {
    level+=1;
    console.log(level);
    levels();
  }

  // damage to health bar
  if (player.collides(bugs)) {
    lives -=1;
    damagedUntil = frameCount + DAMAGE_FRAMES;
  } else if (player.collides(spikes)) {
    lives -=1;
    damagedUntil = frameCount + DAMAGE_FRAMES;
  }

  // One place decides the animation, after this frame's collisions are known.
  // Assigning the name it already has is a no-op, so idle keeps cycling.
  player.ani = pickPlayerAnimation({
    atExit: player.overlapping(exit),
    damaged: frameCount < damagedUntil,
    grounded: isGrounded(),
  });

};

window.mouseClicked = () => {
  if (level == 0) {
    if (mouseX > 265 && mouseX < 493) { // menu to level 1
      if (mouseY > 390 + MENU_OFFSET_Y && mouseY < 470 + MENU_OFFSET_Y) {
        if (levelData.length) { // still loading, or nothing published
          level = 1;
          levels();
          console.log("You are now on the level " + level);
        }
      }
    }
  } else if (level == -1 || level == -2) {
      if (mouseX > 265 && mouseX < 493) { // back to menu from game over or game complete
        if (mouseY > 325 + MENU_OFFSET_Y && mouseY < 400 + MENU_OFFSET_Y) {
          level = 0;
          console.log("You are now on game menu.");
          console.log(level);
        }
      }
  }
};

function levels() {
  clearPrevLevel();
  const data = levelData[level - 1];
  if (!data) { // ran out of levels: you win
    level = -2;
    reportTestResult("complete");
    return;
  }
  if (level == 1) { // a fresh run
    lives = 3;
  }
  score = 0;
  const built = buildLevel(data, { walls, ground, platform, falling, spikes, bugs, carrots, fakeCarrots, exit }, { groundImage });
  levelStart = built.start;
  player.x = levelStart.x;
  player.y = levelStart.y;
  player.visible = true;
  player.overlaps(carrots, collect);
  player.overlaps(fakeCarrots); // walk through them; they never get collected
  player.overlaps(built.exitSprite);
}

// Builds the false carrot's animation once carrot-1 (the frame real carrots show) has loaded.
function buildFakeCarrotAnimation() {
  loadImage("./assets/carrot-1.png", (base) => {
    const plain = Array.from({ length: PLAIN_FRAMES }, () => base);
    const sheened = SHEEN_SWEEP.map((position) => {
      const copy = base.get();
      copy.loadPixels();
      copy.pixels.set(applySheen(copy.pixels, copy.width, copy.height, position));
      copy.updatePixels();
      return copy;
    });
    fakeCarrotAni = loadAnimation(...plain, ...sheened);
    fakeCarrotAni.frameDelay = FRAME_DELAY;
  });
}

// Ground pieces come in any width, so tile the 800px strip across a p5 image.
function groundImage(width) {
  const strip = createGraphics(width, groundTile.height);
  strip.noSmooth();
  for (let x = 0; x < width; x += groundTile.width) strip.image(groundTile, x, 0);
  const image = strip.get();
  strip.remove();
  return image;
}

// Lets the editor know how a preview run ended so it can unlock publishing.
function reportTestResult(result) {
  if (!testLevel || testResultSent || window.parent === window) return;
  testResultSent = true;
  window.parent.postMessage({ type: "carrot-hero:test-result", result }, window.location.origin);
}

// True when the player is standing on something, so jumps can't be chained mid-air.
function isGrounded() {
  return player.colliding(ground) || player.colliding(platform) ||
    player.colliding(falling) || player.colliding(g5);
}

function resetPlayer() {
  player.vel.x = 0;
  player.vel.y = 0;
  player.x = levelStart.x;
  player.y = levelStart.y;
  
}

// Scoring lives here (not in draw) so each carrot counts exactly once.
function collect(player, carrot) {
  score += 1;
  carrot.remove();
}

function gameOver() {
  if (lives == 0) {
    clearPrevLevel();
    level = -1;
    player.visible = false;
    reportTestResult("gameover");
    console.log("Game Over. You ran out of lives! Refresh to restart.");
  }
}

function clearPrevLevel() { // removes all previous sprites and tiles to reset for new level
  // removeAll() empties the group; remove() deletes the group itself in p5play 3.35+
  platform.removeAll();     // without this function, previous tiles/sprites will overlap other levels
  bugs.removeAll();
  walls.removeAll();
  spikes.removeAll();
  carrots.removeAll();
  fakeCarrots.removeAll();
  falling.removeAll();
  ground.removeAll();
  exit.removeAll();
}
