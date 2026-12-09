import { buildLevel, loadLevels, loadTestLevel, messageAt, revealFakeCarrot, stepPatrol } from "./level-loader.js";
import { FRAME_DELAY, PLAIN_FRAMES, SHEEN_SWEEP, applySheen, isWithin } from "./fake-carrot.js";
import { pickPlayerAnimation } from "./player-animation.js";
import { initArcade } from "./arcade.js";
import { LAYOUT, PAGE_SIZE, clampPage, hitTest, levelForKey, pageCount, pageForKey, pageOfLevel, rowsOnPage, truncate } from "./level-select.js";

console.log("Game start!")

let player, ground, platform, carrots, falling, g5;
let exit, bugs, spikes;
let playerIdle, playerJump, playerSuccess, playerDamage, bugsDefault;
let tutorialMessage
let walls, bgm, pickup;
let carrotsDefault;
let fakeCarrots, fakeCarrotAni; // lookalike carrots that turn into stink bugs
let img, uncollectedimg, collectedimg, barnimg, bgImg, buttonImg, logoImg;
let gameoverImg, menubuttonImg, gameCompleteimg, lvl1img, lvl2img, playAgainImg;
var bgScroll = 0; // how far the sky has scrolled left, wraps at the image width
var scrollSpeed = 0.25;
var score = 0;
var lives = 3;
var timer = 0;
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
// x that centers something `width` px wide on the screen.
const centeredX = (width) => (GAME_WIDTH - width) / 2;
// Every level is data (levels/*.json, made in the level editor); level N is levelData[N - 1].
let levelData = [];
// Level select (level == -3): shown after clearing a level that isn't the last one.
let selectPage = 0;
const clearedLevels = new Set(); // 0-based indices cleared this run
let groundTile;              // Ground.png, tiled to build ground pieces of any width
let testLevel = null;        // set when the editor opens the game with ?test=1
let testResultSent = false;
let levelStart = { x: -750, y: 450 };
// Frames the game in an arcade cabinet (does nothing in the editor's ?test=1 preview).
initArcade();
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
  lvl1img = loadImage("./assets/level-1.png");
  lvl2img = loadImage("./assets/level-2.png");
  playAgainImg = loadImage("./assets/play-again.png")


  // background & environment main
  const gameCanvas = createCanvas(GAME_WIDTH, GAME_HEIGHT);
  if (document.getElementById("screen")) gameCanvas.parent("screen"); // inside the cabinet
  world.gravity.y = 90;
  score = 0;

  // exit barn
  exit = new Group();
  exit.width = 200;
  exit.height = 400;
  exit.collider = "static";
  exit.img = "./assets/barn.png"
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
  )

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
  )

  bugsDefault.frameDelay = 64;

  // spikes main
  spikes = new Group();
  spikes.width = 26;
  spikes.height = 104;
  spikes.collider = "static";
  spikes.img ="./assets/spikes.png"
  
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
  platform.img = "./assets/Platform.png"

  // falling floor main
  falling = new Group();
  falling.w = 115;
  falling.h = 20;
  falling.collider = "static";
  falling.friction = 0;
  falling.img = "./assets/falling.png"
  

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
}

window.draw = () => {
  clear();
  // Two copies side by side give a seamless loop. One scroll position drives both, snapped to
  // whole pixels: fractional positions anti-alias the edges and let a gap open between the copies,
  // and resetting each copy on its own used to make them drift apart.
  const bgX = -Math.floor(bgScroll);
  image(bgImg, bgX, 0, width, height);
  image(bgImg, bgX + width, 0, width, height);
  bgScroll = (bgScroll + scrollSpeed) % width;

  if (level == 0) { // game menu
    player.x = 0;
    player.y = 0;
    player.visible = false; // otherwise the sprite draws on top of the play button
    // menu
    image(logoImg, centeredX(logoImg.width), 25 + MENU_OFFSET_Y, logoImg.width, logoImg.height);
    image(barnimg, centeredX(barnimg.width / 2), 150 + MENU_OFFSET_Y, barnimg.width / 2, barnimg.height / 2)
    image(buttonImg, centeredX(buttonImg.width), 390 + MENU_OFFSET_Y, buttonImg.width, buttonImg.height);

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
  } else if (level == -3) { // level select
    player.x = 0;
    player.y = 0;
    player.visible = false;
    drawLevelSelect();
  }
  cursor(level == -3 && hitTest(mouseX, mouseY, selectPage, levelData.length) ? HAND : ARROW);

  if (level > 0) { // HUD while playing a level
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
    let msg = "Woohoo! You made it to the end with " + score + " carrots!!"
    text(msg, width / 2, 90);
    textAlign(CENTER);
  } else if (player.collides(g5)) {
    lives -= 1;
    resetPlayer();
    console.log("Uh oh, you fell!")
  } else if (player.overlapped(exit)) {
    completeLevel();
  }

  // damage to health bar
  if (player.collides(bugs)) {
    lives -=1;
    damagedUntil = frameCount + DAMAGE_FRAMES;
  } else if (player.collides(spikes)) {
    lives -=1
    damagedUntil = frameCount + DAMAGE_FRAMES;
  }

  // One place decides the animation, after this frame's collisions are known.
  // Assigning the name it already has is a no-op, so idle keeps cycling.
  player.ani = pickPlayerAnimation({
    atExit: player.overlapping(exit),
    damaged: frameCount < damagedUntil,
    grounded: isGrounded(),
  });

}

window.mouseClicked = () => {
  if (level == 0) {
    const playLeft = centeredX(buttonImg.width); // the click area follows the button
    if (mouseX > playLeft && mouseX < playLeft + buttonImg.width) { // menu to level 1
      if (mouseY > 390 + MENU_OFFSET_Y && mouseY < 470 + MENU_OFFSET_Y) {
        if (levelData.length) { // still loading, or nothing published
          clearedLevels.clear();
          selectPage = 0;
          level = 1;
          levels();
          console.log("You are now on the level " + level);
        }
      }
    }
  } else if (level == -3) {
    const hit = hitTest(mouseX, mouseY, selectPage, levelData.length);
    if (hit?.kind === "row") startLevel(hit.index + 1);
    else if (hit?.kind === "prev") selectPage = clampPage(selectPage - 1, levelData.length);
    else if (hit?.kind === "next") selectPage = clampPage(selectPage + 1, levelData.length);
  } else if (level == -1 || level == -2) {
      if (mouseX > 265 && mouseX < 493) { // back to menu from game over or game complete
        if (mouseY > 325 + MENU_OFFSET_Y && mouseY < 400 + MENU_OFFSET_Y) {
          level = 0;
          console.log("You are now on game menu.");
          console.log(level);
        }
      }
  }
}

// Level select keys: 1-5 pick a row, Left/Right turn the page.
window.keyPressed = () => {
  if (level != -3) return;
  const pick = levelForKey(key, selectPage, levelData.length);
  if (pick !== null) {
    startLevel(pick + 1);
    return false;
  }
  const page = pageForKey(key, selectPage, levelData.length);
  if (page !== selectPage) {
    selectPage = page;
    return false;
  }
};

function startLevel(number) {
  level = number;
  levels();
  console.log("You are now on the level " + level);
}

// Reached the barn. The last level ends the game; any other opens the level select.
function completeLevel() {
  clearedLevels.add(level - 1);
  if (level >= levelData.length) {
    level += 1; // past the last level: levels() shows the win screen
    levels();
    return;
  }
  clearPrevLevel();
  selectPage = pageOfLevel(level, levelData.length); // the page holding the next level
  level = -3;
}

// The level-select table: one row per level, five per page.
function drawLevelSelect() {
  const { table, pager } = LAYOUT;
  const hit = hitTest(mouseX, mouseY, selectPage, levelData.length);
  const page = clampPage(selectPage, levelData.length);
  const pages = pageCount(levelData.length);
  const rows = rowsOnPage(levelData, page);

  push();
  textFont("Press Start 2P"); // vendored and loaded by the page; canvas falls back if not ready
  textAlign(LEFT, CENTER);
  strokeJoin(ROUND);

  // title, lettered like the logo
  textAlign(CENTER, CENTER);
  stroke("#2b1d0c");
  strokeWeight(8);
  fill("#ffe9a8");
  textSize(24);
  text("SELECT A LEVEL", GAME_WIDTH / 2, LAYOUT.titleY);

  // panel + header
  const tableHeight = table.headerH + PAGE_SIZE * table.rowH;
  stroke("#2b1d0c");
  strokeWeight(4);
  fill(24, 32, 46, 225);
  rect(table.x, table.headerY, table.width, tableHeight);
  noStroke();
  fill("#2b1d0c");
  rect(table.x + 2, table.headerY + 2, table.width - 4, table.headerH - 2);
  fill("#ffd23f");
  textAlign(LEFT, CENTER);
  textSize(10);
  const headY = table.headerY + table.headerH / 2 + 1;
  text("#", table.x + 20, headY);
  text("LEVEL", table.x + 70, headY);
  text("BY", table.x + 330, headY);
  text("STATUS", table.x + 480, headY);

  // rows
  textSize(12);
  for (const row of rows) {
    const top = table.rowY + row.slot * table.rowH;
    const midY = top + table.rowH / 2 + 1;
    const hovered = hit?.kind === "row" && hit.slot === row.slot;
    noStroke();
    fill(hovered ? color(255, 210, 63, 90) : row.slot % 2 ? color(255, 255, 255, 14) : color(255, 255, 255, 0));
    rect(table.x + 2, top, table.width - 4, table.rowH);
    fill(hovered ? "#ffffff" : "#ffe9a8");
    text(row.number, table.x + 20, midY);
    text(truncate(row.name, 20), table.x + 70, midY);
    fill(hovered ? "#ffffff" : "#b9c3d1");
    text(truncate(row.author || "-", 12), table.x + 330, midY);
    if (clearedLevels.has(row.index)) {
      fill("#6bff8a");
      text("CLEARED", table.x + 480, midY);
    } else {
      fill("#6f7b8d");
      text("-", table.x + 480, midY);
    }
  }

  // pager
  const button = (label, x, enabled, hovered) => {
    stroke("#2b1d0c");
    strokeWeight(4);
    fill(enabled ? (hovered ? "#ffd23f" : "#ffe9a8") : color(60, 70, 85, 200));
    rect(x, pager.y, pager.buttonW, pager.h);
    noStroke();
    fill(enabled ? "#2b1d0c" : "#8793a6");
    textAlign(CENTER, CENTER);
    textSize(12);
    text(label, x + pager.buttonW / 2, pager.y + pager.h / 2 + 1);
  };
  button("< PREV", pager.prevX, page > 0, hit?.kind === "prev");
  button("NEXT >", pager.nextX, page < pages - 1, hit?.kind === "next");
  fill("#ffffff");
  stroke("#2b1d0c");
  strokeWeight(4);
  textSize(12);
  textAlign(CENTER, CENTER);
  text(`PAGE ${page + 1}/${pages}`, GAME_WIDTH / 2, pager.y + pager.h / 2 + 1);

  // hint
  textSize(8);
  strokeWeight(3);
  text(pages > 1 ? "CLICK A LEVEL, OR PRESS 1-5.  LEFT/RIGHT TURNS THE PAGE." : "CLICK A LEVEL, OR PRESS 1-5.", GAME_WIDTH / 2, LAYOUT.hintY);
  pop();
}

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
    clearPrevLevel()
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
