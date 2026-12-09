import assert from "node:assert/strict";
import test from "node:test";
import { createBlankLevel, createObject } from "../level-schema.js";
import { TEST_LEVEL_STORAGE_KEY, buildLevel, loadPublishedLevels, loadTestLevel, messageAt, revealFakeCarrot, stepPatrol } from "../level-loader.js";

const json = (body, ok = true) => ({ ok, json: async () => body });

test("loadPublishedLevels returns valid levels in manifest order and skips broken ones", async () => {
  const good1 = createBlankLevel("One", "one-aaaa");
  const good2 = createBlankLevel("Two", "two-aaaa");
  const files = { "./levels/manifest.json": { levels: [{ file: "two-aaaa.json", id: "two-aaaa" }, { file: "bad.json", id: "bad" }, { file: "gone.json", id: "gone" }, { file: "one-aaaa.json", id: "one-aaaa" }] }, "./levels/two-aaaa.json": good2, "./levels/one-aaaa.json": good1, "./levels/bad.json": { version: 1 } };
  const fetchFn = async (url) => (url in files ? json(files[url]) : json({}, false));
  const warn = console.warn;
  console.warn = () => {};
  try {
    const levels = await loadPublishedLevels("./levels/", fetchFn);
    assert.deepEqual(levels.map((l) => l.id), ["two-aaaa", "one-aaaa"]);
  } finally {
    console.warn = warn;
  }
});

test("loadPublishedLevels returns [] when there is no manifest or the network fails", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await loadPublishedLevels("./levels/", async () => json({}, false)), []);
    assert.deepEqual(await loadPublishedLevels("./levels/", async () => Promise.reject(new Error("offline"))), []);
  } finally {
    console.warn = warn;
  }
});

test("loadTestLevel only activates with ?test and a valid stored level", () => {
  const level = createBlankLevel("T", "t-aaaa");
  const storage = (value) => ({ getItem: (k) => (k === TEST_LEVEL_STORAGE_KEY ? value : null) });
  assert.equal(loadTestLevel(storage(JSON.stringify(level)), ""), null);
  assert.deepEqual(loadTestLevel(storage(JSON.stringify(level)), "?test=1"), level);
  assert.equal(loadTestLevel(storage("{broken"), "?test=1"), null);
  assert.equal(loadTestLevel(storage(JSON.stringify({ ...level, objects: [] })), "?test=1"), null);
  assert.equal(loadTestLevel(storage(null), "?test=1"), null);
});

function fakeGroups() {
  const created = [];
  const groups = {};
  for (const name of ["walls", "ground", "platform", "falling", "spikes", "bugs", "carrots", "fakeCarrots", "exit"]) {
    groups[name] = {
      Sprite: class {
        constructor(x, y, w, h) {
          Object.assign(this, { x, y, w, h, group: name, mirror: { x: false }, removed: false, moves: [] });
          this.remove = () => (this.removed = true);
          created.push(this);
        }
        async move(distance) {
          this.moves.push(distance);

        }
      },
    };
  }
  return { groups, created, in: (name) => created.filter((s) => s.group === name) };
}

test("buildLevel creates a sprite per object plus walls, and returns start and exit", () => {
  const level = createBlankLevel("B", "b-aaaa");
  level.objects.push(createObject("platform", 10, 20), createObject("falling", 30, 40), { ...createObject("spikes", 50, 60), facing: "right" }, createObject("carrot", 70, 80), { ...createObject("bug", 90, 100), patrol: 0 });
  const fake = fakeGroups();
  const { start, exitSprite } = buildLevel(level, fake.groups);
  assert.deepEqual(start, { x: -300, y: 419 });
  assert.equal(exitSprite.group, "exit");
  assert.equal(fake.in("walls").length, 3); // left, right, ceiling
  assert.equal(fake.in("ground").length, 2);
  for (const name of ["platform", "falling", "spikes", "carrots", "bugs"]) assert.equal(fake.in(name).length, 1, name);
  assert.equal(fake.in("spikes")[0].rotation, 180);
  assert.equal(fake.in("walls")[2].rotation, 90);
  assert.equal(fake.in("ground")[0].img, "./assets/Ground.png");
  assert.deepEqual(fake.in("bugs")[0].moves, []); // patrol 0 stands still
});

test("a patrolling bug gets bounds from its placement; patrol 0 stands still", () => {
  const level = createBlankLevel("P", "p-aaaa");
  level.objects.push({ ...createObject("bug", 100, 0), patrol: 150 }, { ...createObject("bug", 500, 0), patrol: 0 });
  const fake = fakeGroups();
  buildLevel(level, fake.groups);
  const [walker, sitter] = fake.in("bugs");
  assert.deepEqual(walker.patrol, { minX: 100, maxX: 250, dir: 1 });
  assert.equal(sitter.patrol, undefined);
});

test("stepPatrol walks to the far end, turns around, and returns", () => {
  const bug = { x: 100, vel: { x: 0 }, mirror: { x: false }, patrol: { minX: 100, maxX: 103, dir: 1 } };
  const seen = [];
  for (let i = 0; i < 8; i++) {
    stepPatrol(bug, 1);
    seen.push([bug.vel.x, bug.mirror.x]);
    bug.x += bug.vel.x;
  }
  assert.deepEqual(seen.map(([v]) => v), [1, 1, 1, -1, -1, -1, 1, 1]);
  assert.equal(seen[0][1], true); // mirrored heading right
  assert.equal(seen[3][1], false);
  stepPatrol({ x: 0, vel: { x: 5 }, mirror: {}, }, 1); // no patrol: untouched, no crash
});

test("buildLevel sizes ground by its width and asks for a matching image", () => {
  const level = createBlankLevel("G", "g-aaaa");
  level.objects = [{ ...createObject("ground", 0, 500), w: 1550 }, createObject("start", 0, 0), createObject("exit", 10, 0)];
  const fake = fakeGroups();
  const requested = [];
  buildLevel(level, fake.groups, { groundImage: (w) => (requested.push(w), `img-${w}`) });
  assert.equal(fake.in("ground")[0].w, 1550);
  assert.equal(fake.in("ground")[0].img, "img-1550");
  assert.deepEqual(requested, [1550]);
});

test("messageAt returns the first matching range, or nothing", () => {
  const level = { messages: [{ from: -800, to: -375, text: "a" }, { from: -400, to: 540, text: "b" }] };
  const cases = [[-500, "a"], [-380, "a"], [-374, "b"], [100, "b"], [600, ""], [-800, ""]];
  for (const [x, expected] of cases) assert.equal(messageAt(level, x), expected, String(x));
  assert.equal(messageAt({}, 0), "");
});

test("each spike direction rotates the sprite a quarter turn further", () => {
  const level = createBlankLevel("S", "s-aaaa");
  for (const facing of ["left", "up", "right", "down"]) level.objects.push({ ...createObject("spikes", 0, 0), facing });
  const fake = fakeGroups();
  buildLevel(level, fake.groups);
  assert.deepEqual(fake.in("spikes").map((s) => s.rotation), [0, 90, 180, 270]);
});

test("old levels with spike flip still load", async () => {
  const old = createBlankLevel("Old", "old-aaaa");
  old.objects.push({ type: "spikes", x: 0, y: 0, flip: true });
  const files = { "./levels/manifest.json": { levels: [{ file: "old-aaaa.json", id: "old-aaaa" }] }, "./levels/old-aaaa.json": old };
  const [loaded] = await loadPublishedLevels("./levels/", async (url) => json(files[url]));
  assert.equal(loaded.objects.at(-1).facing, "right");
});

test("a false carrot is built with its trigger, then revealed as a patrolling stink bug", () => {
  const level = createBlankLevel("Fake", "fake-aaaa");
  level.objects.push({ ...createObject("fakecarrot", 300, 420), radius: 180, patrol: 120 });
  const fake = fakeGroups();
  buildLevel(level, fake.groups);
  const [lookalike] = fake.in("fakeCarrots");
  assert.deepEqual(lookalike.disguise, { radius: 180, patrol: 120 });
  assert.equal(fake.in("carrots").length, 0); // it is not a collectible carrot

  const bug = revealFakeCarrot(lookalike, fake.groups.bugs);
  assert.equal(lookalike.removed, true);
  assert.equal(bug.group, "bugs");
  assert.deepEqual([bug.x, bug.y], [300, 420]);
  assert.deepEqual(bug.patrol, { minX: 300, maxX: 420, dir: 1 });
});

test("a revealed false carrot with patrol 0 stays put", () => {
  const level = createBlankLevel("Fake", "fake-bbbb");
  level.objects.push({ ...createObject("fakecarrot", 0, 0), patrol: 0 });
  const fake = fakeGroups();
  buildLevel(level, fake.groups);
  assert.equal(revealFakeCarrot(fake.in("fakeCarrots")[0], fake.groups.bugs).patrol, undefined);
});
