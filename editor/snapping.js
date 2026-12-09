import { LIMITS, OBJECT_TYPES, boxOf } from "../level-schema.js";

export const GRID = 25;
const EDGE_SNAP = 24;    // ground pieces click together when their ends are this close
const SURFACE_SNAP = 30; // characters/hazards settle onto a surface this close beneath them
const SURFACES = new Set(["ground", "platform", "falling"]);
const RESTS_ON_SURFACE = new Set(["start", "exit", "bug", "spikes"]);

const clamp = (n) => Math.max(-LIMITS.coordinate, Math.min(LIMITS.coordinate, n));

// Where a piece of `type` dragged to (x, y) should land. `ignore` is the object
// being moved, so it doesn't snap to itself.
export function snapPosition(type, x, y, objects, { grid = true, ignore = null, width, facing } = {}) {
  let nx = grid ? Math.round(x / GRID) * GRID : Math.round(x);
  let ny = grid ? Math.round(y / GRID) * GRID : Math.round(y);
  const defaults = OBJECT_TYPES[type].props ?? {};
  const { w, h } = boxOf({ type, w: width ?? defaults.w, facing: facing ?? defaults.facing });
  const others = objects.filter((o) => o !== ignore);

  if (type === "ground") {
    let best = null;
    for (const g of others.filter((o) => o.type === "ground")) {
      const gw = g.w;
      const candidates = [g.x + gw / 2 + w / 2, g.x - gw / 2 - w / 2]; // butt up against either end
      for (const cx of candidates) {
        const dist = Math.abs(cx - x);
        if (dist <= EDGE_SNAP && (!best || dist < best.dist)) best = { dist, cx, cy: g.y };
      }
    }
    if (best) {
      nx = best.cx;
      if (Math.abs(best.cy - y) <= GRID) ny = best.cy;
    }
  }

  if (RESTS_ON_SURFACE.has(type)) {
    let best = null;
    for (const s of others.filter((o) => SURFACES.has(o.type))) {
      const sb = boxOf(s);
      const overlapsHorizontally = Math.abs(s.x - nx) < sb.w / 2 + w / 2;
      const top = s.y - sb.h / 2;
      const gap = Math.abs(ny + h / 2 - top);
      if (overlapsHorizontally && gap <= SURFACE_SNAP && (!best || gap < best.gap)) best = { gap, y: top - h / 2 };
    }
    if (best) ny = best.y;
  }

  return { x: clamp(nx), y: clamp(ny) };
}

// Where a ground piece's dragged edge should land: on the grid, or flush with the end
// of another ground piece when close.
export function snapEdgeX(x, objects, { grid = true, ignore = null } = {}) {
  for (const g of objects) {
    if (g === ignore || g.type !== "ground") continue;
    for (const edge of [g.x - g.w / 2, g.x + g.w / 2]) if (Math.abs(edge - x) <= EDGE_SNAP) return edge;
  }
  return clamp(grid ? Math.round(x / GRID) * GRID : Math.round(x));
}

// Resizes a ground piece by dragging one edge to `edgeX`; the opposite edge stays put.
export function resizeGround(ground, side, edgeX) {
  const min = LIMITS.minGroundWidth;
  const fixed = side === "right" ? ground.x - ground.w / 2 : ground.x + ground.w / 2;
  const w = Math.max(min, Math.round(side === "right" ? edgeX - fixed : fixed - edgeX));
  return { w, x: side === "right" ? fixed + w / 2 : fixed - w / 2 };
}
