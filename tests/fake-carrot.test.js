import assert from "node:assert/strict";
import test from "node:test";
import { SHEEN_SWEEP, applySheen, isWithin } from "../fake-carrot.js";

// A 4x4 test sprite: opaque orange everywhere except one transparent corner.
function sprite() {
  const rgba = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i++) rgba.set([240, 120, 20, 255], i * 4);
  rgba.set([0, 0, 0, 0], 0);
  return rgba;
}
const pixel = (rgba, x, y) => [...rgba.slice((y * 4 + x) * 4, (y * 4 + x) * 4 + 4)];

test("applySheen never touches transparent pixels, so the silhouette is unchanged", () => {
  for (const position of [0, 0.5, 1]) {
    assert.deepEqual(pixel(applySheen(sprite(), 4, 4, position), 0, 0), [0, 0, 0, 0]);
  }
});

test("applySheen lightens pixels inside the band and leaves the rest alone", () => {
  const original = sprite();
  const sheened = applySheen(original, 4, 4, 1); // band over the bottom-right corner
  assert.notDeepEqual(pixel(sheened, 3, 3), pixel(original, 3, 3));
  assert.ok(pixel(sheened, 3, 3)[2] > pixel(original, 3, 3)[2], "pulled toward the pale sheen colour");
  assert.equal(pixel(sheened, 3, 3)[3], 255, "alpha is untouched");
  assert.deepEqual(pixel(sheened, 1, 0), pixel(original, 1, 0), "far from the band");
});

test("applySheen returns a copy and keeps the sheen subtle", () => {
  const original = sprite();
  const before = [...original];
  const sheened = applySheen(original, 4, 4, 0.5);
  assert.deepEqual([...original], before);
  for (let i = 0; i < sheened.length; i += 4) {
    if (sheened[i + 3] === 0) continue;
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(sheened[i + c] - original[i + c]) <= 120, "never a full recolour");
  }
});

test("the sweep covers the sprite from corner to corner", () => {
  assert.equal(SHEEN_SWEEP.length, 4);
  assert.deepEqual([...SHEEN_SWEEP].sort((a, b) => a - b), SHEEN_SWEEP);
  assert.ok(SHEEN_SWEEP[0] < 0.2 && SHEEN_SWEEP.at(-1) > 0.8);
});

test("isWithin is a circle, inclusive at the edge", () => {
  const cases = [
    [{ x: 0, y: 0 }, { x: 100, y: 0 }, 100, true],
    [{ x: 0, y: 0 }, { x: 100, y: 1 }, 100, false],
    [{ x: 0, y: 0 }, { x: 60, y: 80 }, 100, true],
    [{ x: 0, y: 0 }, { x: 80, y: 80 }, 100, false],
    [{ x: 5, y: 5 }, { x: 5, y: 5 }, 0, true],
  ];
  for (const [a, b, r, expected] of cases) assert.equal(isWithin(a, b, r), expected, JSON.stringify([a, b, r]));
});
