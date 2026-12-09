import assert from "node:assert/strict";
import test from "node:test";
import { LAYOUT, PAGE_SIZE, clampPage, hitTest, levelForKey, pageCount, pageForKey, pageOfLevel, rowsOnPage, truncate } from "../level-select.js";

const levels = (n) => Array.from({ length: n }, (_, i) => ({ name: `Level ${i + 1}`, author: `Author ${i + 1}` }));
const { table, pager } = LAYOUT;
const rowCentre = (slot) => ({ x: table.x + table.width / 2, y: table.rowY + slot * table.rowH + table.rowH / 2 });

test("five levels show at a time", () => {
  assert.equal(PAGE_SIZE, 5);
  assert.equal(rowsOnPage(levels(12), 0).length, 5);
});

test("pageCount rounds up and is never below one page", () => {
  const cases = [
    { total: 0, want: 1 }, { total: 1, want: 1 }, { total: 5, want: 1 },
    { total: 6, want: 2 }, { total: 10, want: 2 }, { total: 11, want: 3 },
  ];
  for (const { total, want } of cases) assert.equal(pageCount(total), want, `${total} levels`);
});

test("clampPage keeps the page inside the available range", () => {
  const cases = [
    { page: -3, total: 12, want: 0 }, { page: 0, total: 12, want: 0 },
    { page: 2, total: 12, want: 2 }, { page: 9, total: 12, want: 2 }, { page: 4, total: 0, want: 0 },
  ];
  for (const { page, total, want } of cases) assert.equal(clampPage(page, total), want, `page ${page} of ${total}`);
});

test("rowsOnPage numbers levels across pages and shows a short last page", () => {
  const all = levels(7);
  assert.deepEqual(rowsOnPage(all, 0).map((r) => r.number), [1, 2, 3, 4, 5]);
  const second = rowsOnPage(all, 1);
  assert.deepEqual(second.map((r) => r.number), [6, 7]);
  assert.deepEqual(second.map((r) => r.index), [5, 6]);
  assert.deepEqual(second.map((r) => r.slot), [0, 1]);
  assert.equal(second[0].name, "Level 6");
  assert.equal(second[1].author, "Author 7");
});

test("truncate shortens long text with a plain-ASCII ellipsis", () => {
  const cases = [
    { text: "Short", max: 10, want: "Short" },
    { text: "Exactly ten", max: 11, want: "Exactly ten" },
    { text: "A much longer level name", max: 10, want: "A much ..." },
    { text: undefined, max: 5, want: "" },
    { text: "abcdef", max: 3, want: "..." },
  ];
  for (const { text, max, want } of cases) assert.equal(truncate(text, max), want, String(text));
  assert.ok(truncate("A much longer level name", 10).length <= 10);
});

test("hitTest finds the row under a click", () => {
  for (let slot = 0; slot < 5; slot++) {
    const { x, y } = rowCentre(slot);
    assert.deepEqual(hitTest(x, y, 0, 12), { kind: "row", slot, index: slot }, `row ${slot}`);
  }
  const { x, y } = rowCentre(2);
  assert.deepEqual(hitTest(x, y, 1, 12), { kind: "row", slot: 2, index: 7 }, "page 2 rows continue the numbering");
});

test("hitTest ignores clicks outside the table and on empty rows", () => {
  const cases = [
    { name: "header", x: 400, y: table.headerY + 10 },
    { name: "left of the table", x: table.x - 5, y: table.rowY + 10 },
    { name: "right of the table", x: table.x + table.width + 5, y: table.rowY + 10 },
    { name: "above the rows", x: 400, y: table.rowY - 1 },
    { name: "below the last row", x: 400, y: table.rowY + 5 * table.rowH + 1 },
  ];
  for (const { name, x, y } of cases) assert.equal(hitTest(x, y, 0, 12), null, name);
  // 7 levels: page 2 has only two rows, so the third slot is empty
  const empty = rowCentre(2);
  assert.equal(hitTest(empty.x, empty.y, 1, 7), null, "empty slot on a short last page");
});

test("hitTest pager buttons only exist when there is a page to go to", () => {
  const prev = { x: pager.prevX + 10, y: pager.y + 10 };
  const next = { x: pager.nextX + 10, y: pager.y + 10 };
  assert.equal(hitTest(prev.x, prev.y, 0, 12), null, "no previous page on the first page");
  assert.deepEqual(hitTest(next.x, next.y, 0, 12), { kind: "next" });
  assert.deepEqual(hitTest(prev.x, prev.y, 1, 12), { kind: "prev" });
  assert.deepEqual(hitTest(next.x, next.y, 1, 12), { kind: "next" });
  assert.equal(hitTest(next.x, next.y, 2, 12), null, "no next page on the last page");
  assert.equal(hitTest(prev.x, prev.y, 0, 4), null, "a single page has no pager");
  assert.equal(hitTest(next.x, next.y, 0, 4), null);
});

test("number keys pick a row on the current page", () => {
  // 12 levels: pages hold indices 0-4, 5-9 and 10-11
  const cases = [
    { key: "1", page: 0, want: 0 },
    { key: "5", page: 0, want: 4 },
    { key: "1", page: 1, want: 5 },
    { key: "1", page: 2, want: 10 },
    { key: "2", page: 2, want: 11 },
    { key: "3", page: 2, want: null }, // no third row on the short last page
    { key: "6", page: 0, want: null },
    { key: "0", page: 0, want: null },
    { key: "a", page: 0, want: null },
    { key: "Enter", page: 0, want: null },
  ];
  for (const { key, page, want } of cases) assert.equal(levelForKey(key, page, 12), want, `key ${key} on page ${page + 1}`);
});

test("arrow keys turn the page and stop at the ends", () => {
  const cases = [
    { key: "ArrowRight", page: 0, total: 12, want: 1 }, { key: "ArrowRight", page: 2, total: 12, want: 2 },
    { key: "ArrowLeft", page: 2, total: 12, want: 1 }, { key: "ArrowLeft", page: 0, total: 12, want: 0 },
    { key: "ArrowUp", page: 1, total: 12, want: 1 }, { key: " ", page: 1, total: 12, want: 1 },
  ];
  for (const { key, page, total, want } of cases) assert.equal(pageForKey(key, page, total), want, `${key} from page ${page + 1}`);
});

test("pageOfLevel opens the selector on the page holding a level", () => {
  const cases = [
    { index: 0, total: 12, want: 0 }, { index: 4, total: 12, want: 0 },
    { index: 5, total: 12, want: 1 }, { index: 11, total: 12, want: 2 }, { index: 99, total: 12, want: 2 },
  ];
  for (const { index, total, want } of cases) assert.equal(pageOfLevel(index, total), want, `level index ${index}`);
});
