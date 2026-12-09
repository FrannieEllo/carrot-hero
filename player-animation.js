// Which animation the player shows, decided from game state alone. Kept free of p5play
// so it can be unit tested. Names match the ones registered in setup() in index.js.
export function pickPlayerAnimation({ atExit, damaged, grounded }) {
  if (atExit) return "success";
  if (damaged) return "damage";
  if (!grounded) return "jump";
  return "idle";
}
