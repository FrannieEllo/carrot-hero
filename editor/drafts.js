// Drafts live in localStorage. A record is
// { level, testedFingerprint, publishedSnapshot, updatedAt }.
const DRAFTS_KEY = "carrot-hero:drafts";
const CURRENT_KEY = "carrot-hero:current-draft";

export function createDraftStore(storage = globalThis.localStorage, now = () => Date.now()) {
  function readAll() {
    try {
      const parsed = JSON.parse(storage.getItem(DRAFTS_KEY));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {
    list() {
      return Object.values(readAll()).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    get(id) {
      return readAll()[id] ?? null;
    },
    // Returns false when the browser refuses (e.g. storage full) so the UI can say so.
    save(record) {
      try {
        const all = readAll();
        all[record.level.id] = { ...record, updatedAt: now() };
        storage.setItem(DRAFTS_KEY, JSON.stringify(all));
        return true;
      } catch {
        return false;
      }
    },
    remove(id) {
      const all = readAll();
      delete all[id];
      storage.setItem(DRAFTS_KEY, JSON.stringify(all));
      if (storage.getItem(CURRENT_KEY) === id) storage.removeItem(CURRENT_KEY);
    },
    currentId() {
      return storage.getItem(CURRENT_KEY);
    },
    setCurrentId(id) {
      storage.setItem(CURRENT_KEY, id);
    },
  };
}
