import assert from "node:assert/strict";
import test from "node:test";
import { createObject } from "../level-schema.js";
import { snapPosition } from "../editor/snapping.js";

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
