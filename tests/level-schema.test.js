import assert from "node:assert/strict";
import test from "node:test";
import { boxOf, computeWorld, createBlankLevel, createObject, imageSizeOf, newLevelId, playableFingerprint, sanitizeLevel, slugify, updateWorld, upgradeLevel, validateLevel } from "../level-schema.js";

const valid = () => createBlankLevel("Test level", "test-level-aaaa");

test("a blank level is valid", () => {
  const { ok, errors } = validateLevel(valid());
  assert.deepEqual(errors, []);
  assert.equal(ok, true);
});

test("validateLevel", async (t) => {
  const cases = [
    ["rejects non-objects", () => null, /not an object/],
    ["rejects a bad id", (l) => ((l.id = "Has Spaces"), l), /id must be/],
    ["rejects an empty name", (l) => ((l.name = "  "), l), /name/],
    ["rejects a long author", (l) => ((l.author = "x".repeat(61)), l), /Author/],
    ["rejects missing start", (l) => ((l.objects = l.objects.filter((o) => o.type !== "start")), l), /exactly one player start/],
    ["rejects two exits", (l) => (l.objects.push(createObject("exit", 0, 0)), l), /exactly one barn/],
    ["rejects unknown types", (l) => (l.objects.push({ type: "dragon", x: 0, y: 0 }), l), /unknown type/],
    ["rejects NaN coordinates", (l) => (l.objects.push({ type: "carrot", x: NaN, y: 0 }), l), /out of bounds/],
    ["rejects huge coordinates", (l) => (l.objects.push({ type: "carrot", x: 1e9, y: 0 }), l), /out of bounds/],
    ["rejects fractional patrol", (l) => (l.objects.push({ type: "bug", x: 0, y: 0, patrol: 1.5 }), l), /patrol/],
    ["rejects negative patrol", (l) => (l.objects.push({ type: "bug", x: 0, y: 0, patrol: -1 }), l), /patrol/],
    ["rejects spikes without a direction", (l) => (l.objects.push({ type: "spikes", x: 0, y: 0 }), l), /direction/],
    ["rejects an unknown spike direction", (l) => (l.objects.push({ type: "spikes", x: 0, y: 0, facing: "sideways" }), l), /direction/],
    ["rejects a false carrot with no trigger distance", (l) => (l.objects.push({ type: "fakecarrot", x: 0, y: 0, patrol: 100 }), l), /trigger distance/],
    ["rejects a too-small trigger distance", (l) => (l.objects.push({ ...createObject("fakecarrot", 0, 0), radius: 10 }), l), /trigger distance/],
    ["rejects a fractional false-carrot patrol", (l) => (l.objects.push({ ...createObject("fakecarrot", 0, 0), patrol: 1.5 }), l), /patrol/],
    ["rejects a wrong version", (l) => ((l.version = 2), l), /version/],
    ["rejects a tiny world", (l) => ((l.world = { left: 0, right: 10, ceiling: 0 }), l), /World bounds/],
    ["rejects ground that is too narrow", (l) => ((l.objects[0].w = 50), l), /Ground width/],
    ["rejects fractional ground width", (l) => ((l.objects[0].w = 800.5), l), /Ground width/],
    ["rejects a backwards message range", (l) => ((l.messages = [{ from: 10, to: 0, text: "hi" }]), l), /Message 1/],
    ["rejects an overlong message", (l) => ((l.messages = [{ from: 0, to: 10, text: "x".repeat(121) }]), l), /Message 1/],
    ["rejects too many messages", (l) => ((l.messages = Array.from({ length: 13 }, () => ({ from: 0, to: 1, text: "" }))), l), /up to 12 messages/],
    ["rejects too many objects", (l) => ((l.objects = Array.from({ length: 801 }, () => createObject("carrot", 0, 0))), l), /Too many/],
  ];
  for (const [name, mutate, pattern] of cases) {
    await t.test(name, () => {
      const result = validateLevel(mutate(valid()));
      assert.equal(result.ok, false);
      assert.match(result.errors.join(" "), pattern);
    });
  }
});

test("validateLevel warnings don't block", async (t) => {
  const cases = [
    ["no carrots", (l) => l, /No carrots/],
    ["too many carrots for the HUD", (l) => (l.objects.push(...Array.from({ length: 6 }, (_, i) => createObject("carrot", i * 50, 400))), l), /HUD/],
    ["hazard next to start", (l) => (l.objects.push({ ...createObject("bug", -250, 419) }), l), /next to the player start/],
    ["no ground", (l) => ((l.objects = l.objects.filter((o) => o.type !== "ground")), l), /no ground/],
  ];
  for (const [name, mutate, pattern] of cases) {
    await t.test(name, () => {
      const result = validateLevel(mutate(valid()));
      assert.equal(result.ok, true);
      assert.match(result.warnings.join(" "), pattern);
    });
  }
});

test("computeWorld spans the ground and puts the ceiling above the highest piece", () => {
  const world = computeWorld([createObject("ground", 0, 500), createObject("ground", 800, 500), createObject("platform", 100, 100)]);
  assert.equal(world.left, -400);
  assert.equal(world.right, 1200);
  assert.equal(world.ceiling, -300 + Math.min(100 - 12.5, 0)); // top of highest piece is positive, capped to 0
});

test("computeWorld handles an empty level", () => {
  assert.deepEqual(computeWorld([]), { left: -800, right: 800, ceiling: -300 });
});

test("sanitizeLevel drops unknown fields", () => {
  const dirty = { ...valid(), secret: "x", objects: [{ type: "bug", x: 1, y: 2, patrol: 3, evil: true }, { type: "carrot", x: 1, y: 2, patrol: 9 }] };
  const clean = sanitizeLevel(dirty);
  assert.equal("secret" in clean, false);
  assert.deepEqual(clean.objects, [
    { type: "bug", x: 1, y: 2, patrol: 3 },
    { type: "carrot", x: 1, y: 2 },
  ]);
});

test("playableFingerprint ignores name/author but notices moved pieces", () => {
  const a = valid();
  const b = { ...valid(), name: "Renamed", author: "Someone" };
  const c = valid();
  c.objects[0].x += 25;
  assert.equal(playableFingerprint(a), playableFingerprint(b));
  assert.notEqual(playableFingerprint(a), playableFingerprint(c));
});

test("slugify and newLevelId produce valid ids", () => {
  assert.equal(slugify("  Carrot  Hero!! Level #3 "), "carrot-hero-level-3");
  assert.equal(slugify("🥕🥕"), "level");
  const id = newLevelId("My Level", () => 0.123456);
  assert.match(id, /^my-level-[a-z0-9]{4}$/);
  assert.equal(validateLevel({ ...valid(), id }).ok, true);
});

test("ground width drives its collider and sprite size", () => {
  const ground = { ...createObject("ground", 0, 500), w: 1550 };
  assert.deepEqual(boxOf(ground), { w: 1550, h: 50 });
  assert.deepEqual(imageSizeOf(ground), { w: 1550, h: 60 });
  assert.deepEqual(boxOf(createObject("platform", 0, 0)), { w: 115, h: 25 });
});

test("manual world bounds survive edits; auto bounds follow the ground", () => {
  const level = createBlankLevel("W", "w-aaaa");
  level.world = { left: -10, right: 2000, ceiling: -50, manual: true };
  level.objects.push({ ...createObject("ground", 5000, 500), w: 800 });
  updateWorld(level);
  assert.deepEqual(level.world, { left: -10, right: 2000, ceiling: -50, manual: true });
  delete level.world.manual;
  updateWorld(level);
  assert.equal(level.world.right, 5400);
});

test("manual world flag is kept by sanitizeLevel, messages and ground width too", () => {
  const level = createBlankLevel("S", "s-aaaa");
  level.world.manual = true;
  level.messages = [{ from: 0, to: 5, text: "hi", extra: 1 }];
  const clean = sanitizeLevel(level);
  assert.equal(clean.world.manual, true);
  assert.deepEqual(clean.messages, [{ from: 0, to: 5, text: "hi" }]);
  assert.equal(clean.objects[0].w, 800);
});

test("upgradeLevel makes old drafts valid", () => {
  const old = createBlankLevel("Old", "old-aaaa");
  delete old.messages;
  old.objects.forEach((o) => o.type === "ground" && delete o.w);
  assert.equal(validateLevel(old).ok, false);
  assert.equal(validateLevel(upgradeLevel(old)).ok, true);
});

test("messages count in the playable fingerprint", () => {
  const a = createBlankLevel("M", "m-aaaa");
  const b = createBlankLevel("M", "m-aaaa");
  b.messages = [{ from: 0, to: 1, text: "x" }];
  assert.notEqual(playableFingerprint(a), playableFingerprint(b));
});

test("spikes swap their collider and sprite size when they face up or down", () => {
  const cases = [["left", 26, 104], ["right", 26, 104], ["up", 104, 26], ["down", 104, 26]];
  for (const [facing, w, h] of cases) {
    const spikes = { ...createObject("spikes", 0, 0), facing };
    assert.deepEqual(boxOf(spikes), { w, h }, facing);
    const { w: imageW, h: imageH } = imageSizeOf(spikes);
    assert.deepEqual({ w: imageW, h: imageH }, { w, h }, facing);
  }
  assert.equal(createObject("spikes", 0, 0).facing, "up"); // new spikes sit on the floor
});

test("upgradeLevel converts the old spike flip flag, keeping each spike's look", () => {
  const level = createBlankLevel("F", "f-aaaa");
  level.objects.push({ type: "spikes", x: 0, y: 0, flip: false }, { type: "spikes", x: 0, y: 0, flip: true }, { type: "spikes", x: 0, y: 0, flip: true, facing: "down" });
  upgradeLevel(level);
  assert.deepEqual(level.objects.slice(-3).map((o) => [o.facing, "flip" in o]), [["left", false], ["right", false], ["down", false]]);
  assert.equal(validateLevel(level).ok, true);
});

test("false carrots validate, sanitize and are not counted as carrots", () => {
  const level = createBlankLevel("Fake", "fake-aaaa");
  level.objects.push({ ...createObject("fakecarrot", 100, 400), radius: 200, patrol: 80, extra: 1 });
  const result = validateLevel(level);
  assert.equal(result.ok, true);
  assert.match(result.warnings.join(" "), /No carrots/); // a false carrot isn't a real one
  assert.deepEqual(sanitizeLevel(level).objects.at(-1), { type: "fakecarrot", x: 100, y: 400, patrol: 80, radius: 200 });
});

test("published spikes keep a derived flip so levels still load in older deployed code", () => {
  const level = createBlankLevel("Compat", "compat-aaaa");
  for (const facing of ["left", "right", "up", "down"]) level.objects.push({ ...createObject("spikes", 0, 0), facing });
  const spikes = sanitizeLevel(level).objects.filter((o) => o.type === "spikes");
  assert.deepEqual(spikes.map((o) => [o.facing, o.flip]), [["left", false], ["right", true], ["up", false], ["down", false]]);
  // and the file is still valid for the new code, which ignores flip
  level.objects = level.objects.map((o) => o);
  assert.equal(validateLevel(sanitizeLevel(level)).ok, true);
});
