import assert from "node:assert/strict";
import test from "node:test";
import { createObject } from "../level-schema.js";
import { resizeGround, snapEdgeX, snapPosition } from "../editor/snapping.js";

test("snapPosition", async (t) => {
  const ground = createObject("ground", 0, 500); // spans x -400..400, top at 475
  const platform = createObject("platform", 1000, 300); // top at 287.5
  const objects = [ground, platform];
  const cases = [
    { name: "rounds to the grid", type: "carrot", x: 513, y: 262, expect: { x: 525, y: 250 } },
    { name: "no grid keeps whole pixels", type: "carrot", x: 513.4, y: 262.6, grid: false, expect: { x: 513, y: 263 } },
    { name: "ground clicks onto the end of other ground", type: "ground", x: 790, y: 510, expect: { x: 800, y: 500 } },
    { name: "ground clicks onto the left end too", type: "ground", x: -790, y: 495, expect: { x: -800, y: 500 } },
    { name: "ground far away stays on the grid", type: "ground", x: 1500, y: 500, expect: { x: 1500, y: 500 } },
    { name: "start settles onto ground", type: "start", x: 100, y: 410, expect: { x: 100, y: 419 } },
    { name: "start in mid-air stays put", type: "start", x: 100, y: 100, expect: { x: 100, y: 100 } },
    { name: "bug settles onto a platform", type: "bug", x: 1000, y: 250, expect: { x: 1000, y: 287.5 - 28 } },
    { name: "surface must be underneath horizontally", type: "start", x: 600, y: 410, expect: { x: 600, y: 400 } },
    { name: "clamps to the world limit", type: "carrot", x: 1e9, y: -1e9, expect: { x: 20000, y: -20000 } },
  ];
  for (const { name, type, x, y, grid, expect } of cases) {
    await t.test(name, () => assert.deepEqual(snapPosition(type, x, y, objects, { grid }), expect));
  }
});

test("a moved piece doesn't snap to itself", () => {
  const ground = createObject("ground", 0, 500);
  assert.deepEqual(snapPosition("ground", 5, 500, [ground], { ignore: ground }), { x: 0, y: 500 });
});

test("snapPosition uses the spike's direction when it rests on a surface", () => {
  const ground = createObject("ground", 0, 500); // top at 475
  // Upward spikes are 26 tall, so they settle with their centre 13 above the ground.
  assert.deepEqual(snapPosition("spikes", 0, 450, [ground], { facing: "up" }), { x: 0, y: 462 });
  // Left-facing spikes are 104 tall.
  assert.deepEqual(snapPosition("spikes", 0, 410, [ground], { facing: "left" }), { x: 0, y: 423 });
});

test("snapEdgeX snaps to the grid, or flush with another ground piece", () => {
  const other = { ...createObject("ground", 1000, 500), w: 400 }; // spans 800..1200
  assert.equal(snapEdgeX(513, [other]), 525);
  assert.equal(snapEdgeX(513.4, [other], { grid: false }), 513);
  assert.equal(snapEdgeX(790, [other]), 800);
  assert.equal(snapEdgeX(1190, [other]), 1200);
  assert.equal(snapEdgeX(805, [other], { ignore: other }), 800); // grid only: it doesn't snap to itself
});

test("resizeGround moves one edge and keeps the other fixed", () => {
  const ground = { ...createObject("ground", 0, 500), w: 800 }; // -400..400
  assert.deepEqual(resizeGround(ground, "right", 800), { w: 1200, x: 200 });
  assert.deepEqual(resizeGround(ground, "left", -800), { w: 1200, x: -200 });
  assert.deepEqual(resizeGround(ground, "right", -300), { w: 100, x: -350 }); // dragged past: minimum width
  assert.deepEqual(resizeGround(ground, "left", 380), { w: 100, x: 350 });
  assert.deepEqual(resizeGround(ground, "right", 0), { w: 400, x: -200 }); // cropping to a shorter piece
});
