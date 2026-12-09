import assert from "node:assert/strict";
import test from "node:test";
import { pickPlayerAnimation } from "../player-animation.js";

test("pickPlayerAnimation chooses an animation from the player's state", () => {
  const cases = [
    { name: "standing on the ground", state: { atExit: false, damaged: false, grounded: true }, want: "idle" },
    { name: "in the air", state: { atExit: false, damaged: false, grounded: false }, want: "jump" },
    { name: "landed after a jump goes back to idle", state: { atExit: false, damaged: false, grounded: true }, want: "idle" },
    { name: "just hit, on the ground", state: { atExit: false, damaged: true, grounded: true }, want: "damage" },
    { name: "just hit, in the air", state: { atExit: false, damaged: true, grounded: false }, want: "damage" },
    { name: "in the barn", state: { atExit: true, damaged: false, grounded: true }, want: "success" },
    { name: "in the barn beats damage and jumping", state: { atExit: true, damaged: true, grounded: false }, want: "success" },
  ];
  for (const { name, state, want } of cases) {
    assert.equal(pickPlayerAnimation(state), want, name);
  }
});
