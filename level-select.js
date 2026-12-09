// Rules for the level-select screen: paging, hit-testing and keyboard shortcuts. Free of p5 so
// it can be unit tested; index.js draws the table using the same LAYOUT these rules click against.

export const PAGE_SIZE = 5;

// Canvas coordinates (the game screen is 800x600).
export const LAYOUT = {
  titleY: 62,
  table: { x: 100, width: 600, headerY: 108, headerH: 36, rowY: 144, rowH: 52 },
  pager: { y: 420, h: 40, buttonW: 150, prevX: 100, nextX: 550 },
  hintY: 500,
};

export const pageCount = (total) => Math.max(1, Math.ceil(total / PAGE_SIZE));

export const clampPage = (page, total) => Math.min(Math.max(0, page), pageCount(total) - 1);

// The levels shown on a page, numbered the way the player sees them (Level 1, Level 2, ...).
export function rowsOnPage(levels, page) {
  const start = clampPage(page, levels.length) * PAGE_SIZE;
  return levels.slice(start, start + PAGE_SIZE).map((level, slot) => ({
    slot,
    index: start + slot,
    number: start + slot + 1,
    name: level.name,
    author: level.author,
  }));
}

// Shortens text to `max` characters, ending in "..." (plain ASCII; the pixel font has no ellipsis).
export function truncate(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 3))}...`;
}

const inside = (x, y, left, top, width, height) => x >= left && x < left + width && y >= top && y < top + height;

// What a click or hover at (x, y) is pointing at, or null.
export function hitTest(x, y, page, total) {
  const current = clampPage(page, total);
  const { table, pager } = LAYOUT;

  const slot = Math.floor((y - table.rowY) / table.rowH);
  const rowsShown = Math.min(PAGE_SIZE, total - current * PAGE_SIZE);
  if (inside(x, y, table.x, table.rowY, table.width, table.rowH * rowsShown) && slot >= 0 && slot < rowsShown) {
    return { kind: "row", slot, index: current * PAGE_SIZE + slot };
  }
  if (current > 0 && inside(x, y, pager.prevX, pager.y, pager.buttonW, pager.h)) return { kind: "prev" };
  if (current < pageCount(total) - 1 && inside(x, y, pager.nextX, pager.y, pager.buttonW, pager.h)) return { kind: "next" };
  return null;
}

// "1".."5" picks that row on the current page. Returns the level index, or null.
export function levelForKey(key, page, total) {
  if (!/^[1-5]$/.test(key)) return null;
  const index = clampPage(page, total) * PAGE_SIZE + (Number(key) - 1);
  return index < total ? index : null;
}

// Left/Right arrows turn the page. Returns the new page (unchanged for other keys or at the ends).
export function pageForKey(key, page, total) {
  const current = clampPage(page, total);
  if (key === "ArrowLeft") return clampPage(current - 1, total);
  if (key === "ArrowRight") return clampPage(current + 1, total);
  return current;
}

// Which page a level (0-based index) is on, so the selector can open where the player left off.
export const pageOfLevel = (index, total) => clampPage(Math.floor(index / PAGE_SIZE), total);
