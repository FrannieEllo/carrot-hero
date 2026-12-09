import assert from "node:assert/strict";
import test from "node:test";
import { createBlankLevel } from "../level-schema.js";
import { createDraftStore } from "../editor/drafts.js";
import { createHistory } from "../editor/history.js";

test("history undo/redo", () => {
  const h = createHistory();
  assert.equal(h.undo("now"), null);
  h.push("a");
  h.push("b");
  assert.equal(h.undo("c"), "b");
  assert.equal(h.undo("b"), "a");
  assert.equal(h.canUndo, false);
  assert.equal(h.redo("a"), "b");
  h.push("x"); // a new edit invalidates redo
  assert.equal(h.canRedo, false);
});

test("history is capped", () => {
  const h = createHistory(3);
  ["a", "b", "c", "d"].forEach((s) => h.push(s));
  assert.equal(h.undo("e"), "d");
  assert.equal(h.undo("d"), "c");
  assert.equal(h.undo("c"), "b");
  assert.equal(h.undo("b"), null);
});

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = String(v)), removeItem: (k) => void delete data[k], data };
}
const record = (name, id) => ({ level: createBlankLevel(name, id), testedFingerprint: null, publishedSnapshot: null });

test("drafts save, list newest-first, get and remove", () => {
  let t = 1;
  const store = createDraftStore(fakeStorage(), () => t++);
  assert.deepEqual(store.list(), []);
  store.save(record("Old", "old-aaaa"));
  store.save(record("New", "new-aaaa"));
  assert.deepEqual(store.list().map((d) => d.level.name), ["New", "Old"]);
  assert.equal(store.get("old-aaaa").level.name, "Old");
  assert.equal(store.get("missing"), null);
  store.remove("old-aaaa");
  assert.equal(store.get("old-aaaa"), null);
});

test("saving a draft does not change which draft is current", () => {
  const store = createDraftStore(fakeStorage());
  store.setCurrentId("open-aaaa");
  store.save(record("Copy", "copy-aaaa"));
  assert.equal(store.currentId(), "open-aaaa");
  store.remove("open-aaaa");
  assert.equal(store.currentId(), null);
});

test("corrupt storage is treated as empty and quota errors are reported", () => {
  const corrupt = createDraftStore(fakeStorage({ "carrot-hero:drafts": "{not json" }));
  assert.deepEqual(corrupt.list(), []);
  const full = fakeStorage();
  full.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.equal(createDraftStore(full).save(record("X", "x-aaaa")), false);
});
