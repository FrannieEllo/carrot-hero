import { FACINGS, LIMITS, OBJECT_TYPES, createBlankLevel, createObject, newLevelId, playableFingerprint, updateWorld, upgradeLevel, validateLevel } from "../level-schema.js";
import { TEST_LEVEL_STORAGE_KEY } from "../level-loader.js";
import { createDraftStore } from "./drafts.js";
import { createHistory } from "./history.js";
import { GRID } from "./snapping.js";
import { createStage } from "./stage.js";
import * as api from "./publish-client.js";

const $ = (id) => document.getElementById(id);

const drafts = createDraftStore();
const history = createHistory();
let record = null;          // { level, testedFingerprint, publishedSnapshot }
let selected = null;        // index into level.objects
let published = [];         // manifest entries
let canPublish = false;     // true when running under the dev server
let publishInfo = null;     // what Publish does here: { target: "pull-request" | "local", repo?, dryRun? }
let pendingOrder = null;    // ids in the order being arranged in the Live tab, before it is sent
const usesPullRequests = () => publishInfo?.target === "pull-request";
let saveTimer = 0;
let toastTimer = 0;
let lastSavedAt = null;

const level = () => record.level;
const snapshot = () => JSON.stringify(level());

// ---------- persistence ----------

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (drafts.save(record)) lastSavedAt = new Date();
  else toast("Couldn't save the draft — browser storage is full or blocked.", "error");
  renderSaveState();
}
function renderSaveState() {
  $("save-state").textContent = saveTimer ? "Saving…" : lastSavedAt ? `Saved ${lastSavedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "";
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
  renderSaveState();
}
window.addEventListener("beforeunload", () => saveTimer && saveNow());

function openRecord(next) {
  record = next;
  upgradeLevel(record.level);
  selected = null;
  history.clear();
  drafts.setCurrentId(level().id);
  refreshReleaseState();
  $("level-name").value = level().name;
  $("level-author").value = level().author;
  refresh();
  stage.fit();
}

function newDraft() {
  const fresh = { level: createBlankLevel(), testedFingerprint: null, publishedSnapshot: null };
  drafts.save(fresh);
  openRecord(fresh);
}

// ---------- editing ----------

// Every edit goes through here so undo, autosave and revalidation stay consistent.
function commit(mutate) {
  history.push(snapshot());
  mutate();
  changed();
}
function changed() {
  updateWorld(level());
  scheduleSave();
  refresh();
}

function addPiece(type, x, y) {
  const def = OBJECT_TYPES[type];
  const existing = level().objects.findIndex((o) => o.type === type);
  if (def.singleton && existing >= 0) {
    commit(() => Object.assign(level().objects[existing], { x, y }));
    selected = existing;
  } else if (level().objects.length >= LIMITS.maxObjects) {
    toast(`A level can have up to ${LIMITS.maxObjects} pieces.`, "error");
    return;
  } else {
    commit(() => level().objects.push(createObject(type, x, y)));
    selected = level().objects.length - 1;
  }
  refresh();
}

function deleteSelected() {
  if (selected === null) return;
  const index = selected;
  selected = null;
  commit(() => level().objects.splice(index, 1));
}

function duplicateSelected() {
  const source = level().objects[selected];
  if (!source || OBJECT_TYPES[source.type].singleton || level().objects.length >= LIMITS.maxObjects) return;
  commit(() => level().objects.push({ ...source, x: source.x + GRID, y: source.y - GRID }));
  selected = level().objects.length - 1;
  refresh();
}

function nudgeSelected(dx, dy) {
  const obj = level().objects[selected];
  if (!obj) return;
  commit(() => {
    obj.x += dx;
    obj.y += dy;
  });
}

function restore(snap) {
  if (!snap) return;
  record.level = JSON.parse(snap);
  selected = null;
  $("level-name").value = level().name;
  $("level-author").value = level().author;
  changed();
}
const undo = () => restore(history.undo(snapshot()));
const redo = () => restore(history.redo(snapshot()));

// ---------- UI ----------

const stage = createStage($("stage"), {
  getLevel: level,
  getSelected: () => selected,
  select(index) {
    selected = index;
    refresh();
  },
  snapEnabled: () => $("snap").checked,
  beforeChange: () => history.push(snapshot()),
  changed,
  place(type, x, y) {
    addPiece(type, x, y);
  },
  readout: (text) => ($("readout").textContent = text),
});

function toast(message, tone = "info", link = null) {
  const el = $("toast");
  el.textContent = message;
  if (link) {
    const a = document.createElement("a");
    a.href = link.href;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = link.label;
    el.append(" ", a);
  }
  el.dataset.tone = tone;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), link ? 12000 : 4000);
}

const isTested = () => record.testedFingerprint === playableFingerprint(level());
const publishedEntry = () => published.find((entry) => entry.id === level().id);

// Grouped by what the piece does in a level, so the list reads as a toolbox rather than a pile.
const PALETTE_GROUPS = [
  ["Start and finish", ["start", "exit"]],
  ["Terrain", ["ground", "platform", "falling"]],
  ["Hazards", ["spikes", "bug", "fakecarrot"]],
  ["Collectibles", ["carrot"]],
];

function buildPalette() {
  const container = $("palette");
  for (const [title, types] of PALETTE_GROUPS) {
    const group = document.createElement("section");
    group.className = "palette-group";
    const heading = document.createElement("h3");
    heading.className = "palette-group-title";
    heading.textContent = title;
    const list = document.createElement("ul");
    list.className = "palette-list";
    for (const type of types) {
      const def = OBJECT_TYPES[type];
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "palette-item";
      button.draggable = true;
      button.dataset.type = type;
      button.setAttribute("aria-pressed", "false");
      button.innerHTML = `<span class="palette-thumb"><img alt="" src="./${def.image.src}"></span><span></span>`;
      button.lastElementChild.textContent = def.label;
      button.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", type);
        e.dataTransfer.effectAllowed = "copy";
        stage.setGhost(type, false);
      });
      button.addEventListener("dragend", () => stage.setGhost(null));
      button.addEventListener("click", () => {
        const wasArmed = stage.armed && button.getAttribute("aria-pressed") === "true";
        armPalette(wasArmed ? null : type);
      });
      item.append(button);
      list.append(item);
    }
    group.append(heading, list);
    container.append(group);
  }
}
function armPalette(type) {
  document.querySelectorAll(".palette-item").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.type === type)));
  stage.setGhost(type, Boolean(type));
}

function refreshInspector() {
  const obj = level().objects[selected];
  $("inspector").hidden = !obj;
  $("inspector-empty").hidden = Boolean(obj);
  if (!obj) return;
  $("inspector-type").textContent = OBJECT_TYPES[obj.type].label;
  const setUnlessFocused = (el, value) => {
    if (document.activeElement !== el) el.value = value;
  };
  setUnlessFocused($("prop-x"), obj.x);
  setUnlessFocused($("prop-y"), obj.y);
  $("prop-width-field").hidden = obj.type !== "ground";
  if (obj.type === "ground") setUnlessFocused($("prop-width"), obj.w);
  const hasPatrol = obj.type === "bug" || obj.type === "fakecarrot";
  $("prop-patrol-field").hidden = !hasPatrol;
  if (hasPatrol) setUnlessFocused($("prop-patrol"), obj.patrol);
  $("prop-radius-field").hidden = obj.type !== "fakecarrot";
  if (obj.type === "fakecarrot") setUnlessFocused($("prop-radius"), obj.radius);
  $("prop-facing-field").hidden = obj.type !== "spikes";
  if (obj.type === "spikes") $("prop-facing").value = obj.facing;
  $("duplicate").disabled = Boolean(OBJECT_TYPES[obj.type].singleton);
}

function refreshChecks() {
  const { errors, warnings } = validateLevel(level());
  const rows = [
    ...errors.map((text) => ({ kind: "error", text })),
    ...warnings.map((text) => ({ kind: "warning", text })),
  ];
  if (!errors.length) rows.push({ kind: isTested() ? "ok" : "warning", text: isTested() ? "Cleared in a test run." : "Not tested yet — press Test and reach the barn." });
  $("checks").replaceChildren(
    ...rows.map(({ kind, text }) => {
      const li = document.createElement("li");
      li.dataset.kind = kind;
      li.textContent = text;
      return li;
    })
  );
  const counts = {};
  level().objects.forEach((o) => (counts[o.type] = (counts[o.type] ?? 0) + 1));
  $("count-summary").textContent = Object.entries(counts)
    .map(([type, n]) => `${n} ${OBJECT_TYPES[type].label.toLowerCase()}`)
    .join(" · ");
  const card = $("check-title").closest(".card");
  card.dataset.tone = errors.length ? "negative" : isTested() ? "positive" : "";
  return errors.length === 0;
}

// Where a draft is in its life: draft -> tested -> live. Used by the Info Bar and the levels list.
function stageOf(rec) {
  if (rec.publishedSnapshot === JSON.stringify(rec.level)) return "live";
  if (rec.pendingRelease?.snapshot === JSON.stringify(rec.level)) return "review";
  if (rec.testedFingerprint === playableFingerprint(rec.level)) return "tested";
  return "draft";
}

// What the little "i" next to Publish says, so nobody has to guess what the button does.
function publishExplanation() {
  if (!canPublish) return "This copy of the editor can't publish. Publish downloads the level file, which you add to the levels/ folder.";
  if (usesPullRequests()) {
    return `${publishInfo.dryRun ? "Dry run: nothing will actually be created. " : ""}Publishing doesn't make the level live straight away. It opens a pull request on GitHub for the repository owner to review and merge. Once it's merged, players get the level within about 5 minutes.`;
  }
  return "Publishing saves the level into this project's levels/ folder. It reaches players once those files are committed and merged to main.";
}

function refreshStatus(valid) {
  const chip = $("status-chip");
  const entry = publishedEntry();
  const stageNow = stageOf(record);
  const unchanged = stageNow === "live";
  const inReview = stageNow === "review";
  const pending = record.pendingRelease;
  if (unchanged) {
    chip.textContent = "Published";
    chip.dataset.tone = "positive";
  } else if (inReview) {
    chip.textContent = `Waiting for the owner to merge #${pending.number}`;
    chip.dataset.tone = "accent";
  } else if (pending) {
    chip.textContent = `Pull request #${pending.number} is open, without your newer edits`;
    chip.dataset.tone = "accent";
  } else if (entry || record.publishedSnapshot) {
    chip.textContent = "Published · unpublished changes";
    chip.dataset.tone = "accent";
  } else {
    chip.textContent = "";
  }

  // Draft -> Tested -> (In review ->) Live. The review step only exists when publishing opens a pull request.
  const steps = usesPullRequests() ? ["draft", "tested", "review", "live"] : ["draft", "tested", "live"];
  document.querySelector('#stepper [data-step="review"]').hidden = !usesPullRequests();
  document.querySelectorAll("#stepper li:not([hidden])").forEach((li) => {
    const at = steps.indexOf(li.dataset.step);
    li.dataset.state = at < steps.indexOf(stageNow) ? "done" : at === steps.indexOf(stageNow) ? "current" : "todo";
    li.toggleAttribute("aria-current", at === steps.indexOf(stageNow));
  });

  $("publish").disabled = !(valid && isTested()) || unchanged || inReview;
  $("publish").textContent = !canPublish ? "Download level file" : inReview ? "Awaiting review" : entry ? "Update published level" : "Publish";
  $("publish").title = !valid
    ? "Fix the problems in Level check first."
    : !isTested()
      ? "Test the level and reach the barn to unlock publishing."
      : inReview
        ? "The pull request is waiting for the owner to merge it."
        : unchanged
          ? "No changes since the last publish."
          : "";
  $("publish-tip").textContent = publishExplanation();
  $("test").disabled = !valid;

  // One primary button at a time: whatever the next step is.
  $("test").dataset.primary = String(valid && !isTested());
  $("publish").dataset.primary = String(valid && isTested() && !unchanged && !inReview);
  const index = published.findIndex((p) => p.id === level().id);
  $("next-step").textContent = !valid
    ? "Fix the problems in Level check to continue"
    : !isTested()
      ? "Next: test the level"
      : inReview
        ? "Waiting for the owner to merge the pull request"
        : unchanged
          ? `Live in the game as level ${index + 1}`
          : !canPublish
            ? "Next: download the level file"
            : usesPullRequests()
              ? "Next: publish (opens a pull request for the owner)"
              : "Next: publish it to the game";
  const link = $("release-link");
  link.hidden = !(pending && usesPullRequests());
  if (!link.hidden) {
    link.href = pending.url;
    link.textContent = `View pull request #${pending.number} ↗`;
  }
  $("crumb-position").textContent = index >= 0 ? `Level ${index + 1}` : "New level";
  $("level-id").textContent = level().id;
}

function refresh() {
  refreshInspector();
  refreshSettings();
  const valid = refreshChecks();
  refreshStatus(valid);
  $("undo").disabled = !history.canUndo;
  $("redo").disabled = !history.canRedo;
  stage.render();
}

// ---------- inspector + toolbar wiring ----------

function numberFrom(input, fallback) {
  const n = Number(input.value);
  return Number.isFinite(n) ? Math.max(-LIMITS.coordinate, Math.min(LIMITS.coordinate, Math.round(n))) : fallback;
}
$("prop-x").addEventListener("change", () => {
  const obj = level().objects[selected];
  commit(() => (obj.x = numberFrom($("prop-x"), obj.x)));
});
$("prop-y").addEventListener("change", () => {
  const obj = level().objects[selected];
  commit(() => (obj.y = numberFrom($("prop-y"), obj.y)));
});
$("prop-width").addEventListener("change", () => {
  const obj = level().objects[selected];
  commit(() => (obj.w = Math.max(LIMITS.minGroundWidth, numberFrom($("prop-width"), obj.w))));
  $("prop-width").value = obj.w;
});
$("prop-patrol").addEventListener("change", () => {
  const obj = level().objects[selected];
  commit(() => (obj.patrol = Math.max(0, Math.min(LIMITS.maxPatrol, numberFrom($("prop-patrol"), obj.patrol)))));
  $("prop-patrol").value = obj.patrol;
});
$("prop-radius").addEventListener("change", () => {
  const obj = level().objects[selected];
  commit(() => (obj.radius = Math.max(LIMITS.minTriggerRadius, Math.min(LIMITS.maxTriggerRadius, numberFrom($("prop-radius"), obj.radius)))));
  $("prop-radius").value = obj.radius;
});
$("prop-facing").addEventListener("change", () => {
  const obj = level().objects[selected];
  commit(() => (obj.facing = $("prop-facing").value));
});
// Quarter turn clockwise: up -> right -> down -> left.
function rotateSelected() {
  const obj = level().objects[selected];
  if (obj?.type !== "spikes") return;
  commit(() => (obj.facing = FACINGS[(FACINGS.indexOf(obj.facing) + 1) % FACINGS.length]));
}
$("rotate").addEventListener("click", rotateSelected);
$("inspector").addEventListener("submit", (e) => e.preventDefault());
$("duplicate").addEventListener("click", duplicateSelected);
$("delete").addEventListener("click", deleteSelected);
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
$("fit").addEventListener("click", () => stage.fit());
$("snap").addEventListener("change", () => stage.render());
$("level-name").addEventListener("input", (e) => {
  level().name = e.target.value;
  scheduleSave();
  refresh();
});
$("level-author").addEventListener("input", (e) => {
  level().author = e.target.value;
  scheduleSave();
  refresh();
});

document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]") || e.target.matches("textarea, select, input:not([type=checkbox])")) return;
  const mod = e.metaKey || e.ctrlKey;
  const step = $("snap").checked ? GRID : 1;
  const big = e.shiftKey ? 4 : 1;
  if (mod && e.key.toLowerCase() === "z") {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
  } else if (mod && e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
  } else if (mod && e.key.toLowerCase() === "d") {
    e.preventDefault();
    duplicateSelected();
  } else if (e.key.toLowerCase() === "r" && !mod) {
    rotateSelected();
  } else if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    deleteSelected();
  } else if (e.key.startsWith("Arrow") && selected !== null) {
    e.preventDefault();
    nudgeSelected(({ ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0) * step * big, ({ ArrowUp: -1, ArrowDown: 1 }[e.key] ?? 0) * step * big);
  } else if (e.key === "Escape") {
    armPalette(null);
    selected = null;
    refresh();
  } else if (e.key.toLowerCase() === "f" && !mod) {
    stage.fit();
  } else if (e.key === "Enter" && stage.armed && document.activeElement === $("stage")) {
    const spot = stage.pointerWorld() ?? stage.viewCenter();
    const type = document.querySelector('.palette-item[aria-pressed="true"]')?.dataset.type;
    if (type) addPiece(type, Math.round(spot.x / GRID) * GRID, Math.round(spot.y / GRID) * GRID);
  }
});

// ---------- level settings: world bounds and messages ----------

function refreshSettings() {
  const { world } = level();
  $("world-auto").checked = !world.manual;
  for (const [key, id] of [["left", "world-left"], ["right", "world-right"], ["ceiling", "world-ceiling"]]) {
    $(id).disabled = !world.manual;
    if (document.activeElement !== $(id)) $(id).value = world[key];
  }
  const list = $("messages");
  // Rebuilding while a message field is focused would steal the caret mid-typing.
  if (list.contains(document.activeElement) && list.children.length === (level().messages ?? []).length) return;
  list.replaceChildren(
    ...(level().messages ?? []).map((message, index) => {
      const li = document.createElement("li");
      const make = (key, label, type) => {
        const input = document.createElement("input");
        input.type = type;
        input.setAttribute("aria-label", label);
        input.placeholder = label;
        input.value = message[key];
        if (type === "text") input.maxLength = LIMITS.maxMessageLength;
        input.addEventListener("change", () => {
          const value = type === "number" ? Number(input.value) : input.value;
          if (type === "number" && !Number.isFinite(value)) return refresh();
          commit(() => (message[key] = value));
        });
        return input;
      };
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn";
      remove.textContent = "✕";
      remove.setAttribute("aria-label", "Remove message");
      remove.addEventListener("click", () => commit(() => level().messages.splice(index, 1)));
      li.append(make("from", "From x", "number"), make("to", "To x", "number"), remove, make("text", "Message", "text"));
      return li;
    })
  );
}
$("world-auto").addEventListener("change", () => {
  commit(() => {
    if ($("world-auto").checked) delete level().world.manual;
    else level().world.manual = true;
  });
});
for (const [key, id] of [["left", "world-left"], ["right", "world-right"], ["ceiling", "world-ceiling"]]) {
  $(id).addEventListener("change", () => commit(() => (level().world[key] = numberFrom($(id), level().world[key]))));
}
$("add-message").addEventListener("click", () => {
  if ((level().messages ?? []).length >= LIMITS.maxMessages) return toast(`A level can have up to ${LIMITS.maxMessages} messages.`, "error");
  const start = level().objects.find((o) => o.type === "start");
  commit(() => {
    level().messages ??= [];
    level().messages.push({ from: (start?.x ?? 0) - 50, to: (start?.x ?? 0) + 400, text: "" });
  });
});

// ---------- test run ----------

const testFrame = $("test-frame");
function startTest() {
  const { ok, errors } = validateLevel(level());
  if (!ok) return toast(errors[0], "error");
  saveNow();
  try {
    localStorage.setItem(TEST_LEVEL_STORAGE_KEY, snapshot());
  } catch {
    return toast("Couldn't hand the level to the game — browser storage is blocked.", "error");
  }
  $("test-title").textContent = level().name || "Untitled level";
  setTestResult("Reach the barn to clear the level. Arrow keys move, Up or Space jumps.");
  testFrame.src = `./index.html?test=1&run=${Date.now()}`;
  if (!$("test-dialog").open) $("test-dialog").showModal();
}
function setTestResult(text, tone = "") {
  $("test-result").textContent = text;
  $("test-result").dataset.tone = tone;
}
testFrame.addEventListener("load", () => testFrame.contentWindow?.focus());
window.addEventListener("message", (e) => {
  if (e.origin !== window.location.origin || e.source !== testFrame.contentWindow || e.data?.type !== "carrot-hero:test-result") return;
  if (e.data.result === "complete") {
    record.testedFingerprint = playableFingerprint(level());
    saveNow();
    refresh();
    setTestResult("Level cleared! You can publish it now.", "positive");
  } else if (e.data.result === "gameover") {
    setTestResult("Out of lives. A level has to be beatable before it can be published — close this and adjust it, or restart.", "negative");
  }
});
$("test").addEventListener("click", startTest);
$("restart-test").addEventListener("click", startTest);
$("close-test").addEventListener("click", () => $("test-dialog").close());
$("test-dialog").addEventListener("close", () => (testFrame.src = "about:blank"));

// ---------- publish ----------

function downloadLevelFile() {
  const blob = new Blob([`${JSON.stringify(level(), null, 2)}\n`], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${level().id}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

$("publish").addEventListener("click", () => {
  const entry = publishedEntry();
  const name = level().name || "Untitled level";
  const steps = $("publish-steps");
  steps.replaceChildren();
  if (usesPullRequests()) {
    const where = entry ? ", replacing the version that's there now" : `, as level ${published.length + 1}`;
    $("publish-title").textContent = `Publish “${name}”`;
    $("publish-body").textContent = "This doesn't make the level live yet. It asks the repository owner to approve it.";
    for (const text of [
      `We open a pull request on ${publishInfo.repo} that adds “${name}”${where}.`,
      "The repository owner reviews it and clicks Merge.",
      "Once it's merged, players get the level within about 5 minutes. No deploy is needed.",
    ]) {
      const li = document.createElement("li");
      li.textContent = text;
      steps.append(li);
    }
    steps.hidden = false;
    $("publish-footnote").textContent = publishInfo.dryRun
      ? "Dry run: nothing will be created on GitHub."
      : "You can keep editing while you wait. To cancel, close the pull request on GitHub.";
    $("confirm-publish").textContent = publishInfo.dryRun ? "Run dry run" : "Open pull request";
  } else {
    steps.hidden = true;
    $("publish-title").textContent = canPublish ? "Save to the game's files" : "Download level file";
    $("publish-body").textContent = canPublish
      ? "This saves the level into this project's levels/ folder."
      : "This copy of the editor isn't connected to the game's files, so it can't publish directly. You'll get a level file: add it to the levels/ folder and list it in levels/manifest.json, or run the editor locally with npm start and publish from there.";
    $("publish-footnote").textContent = canPublish ? "It reaches players only once you commit the changed files and merge them to main." : "";
    $("confirm-publish").textContent = canPublish ? "Save" : "Download";
  }
  $("publish-dialog").showModal();
});
$("cancel-publish").addEventListener("click", () => $("publish-dialog").close());
$("confirm-publish").addEventListener("click", async () => {
  if (!canPublish) {
    $("publish-dialog").close();
    return downloadLevelFile();
  }
  const button = $("confirm-publish");
  const label = button.textContent;
  button.disabled = true;
  button.textContent = usesPullRequests() ? "Opening pull request…" : "Saving…";
  try {
    if (!record.publishedSnapshot && !record.pendingRelease && !publishedEntry()) {
      // The id becomes the filename; use the final name rather than the one the draft started with.
      const oldId = level().id;
      level().id = newLevelId(level().name);
      drafts.remove(oldId);
      drafts.setCurrentId(level().id);
      history.clear(); // old snapshots carry the old id
    }
    const result = await api.publishLevel(level());
    published = result.levels;
    if (usesPullRequests()) {
      const { release } = result;
      if (release.dryRun) {
        toast(`Dry run only: a real publish would open a pull request changing ${release.files.join(" and ")}.`);
      } else {
        record.pendingRelease = { number: release.number, url: release.url, snapshot: snapshot() };
        toast(`Pull request #${release.number} opened. The level goes live once the owner merges it.`, "info", { href: release.url, label: "View on GitHub" });
      }
    } else {
      record.publishedSnapshot = snapshot();
      toast(`Saved as level ${published.findIndex((p) => p.id === level().id) + 1}.`);
    }
    saveNow();
    refresh();
  } catch (err) {
    toast(`Publish failed: ${err.message}`, "error");
  } finally {
    button.disabled = false;
    button.textContent = label;
    $("publish-dialog").close();
  }
});

// A pull request opened earlier may have been merged or closed since: check, and update the stage.
async function refreshReleaseState() {
  const pending = record?.pendingRelease;
  if (!pending || !usesPullRequests() || publishInfo.dryRun) return;
  try {
    const status = await api.releaseStatus(pending.number);
    if (status.state === "open" || record.pendingRelease !== pending) return;
    record.pendingRelease = null;
    if (status.state === "merged") {
      record.publishedSnapshot = pending.snapshot;
      published = await api.fetchPublished(true);
      toast(`Pull request #${pending.number} was merged. Players will get “${level().name}” within about 5 minutes.`);
    } else {
      toast(`Pull request #${pending.number} was closed without merging, so the level isn't live.`, "error");
    }
    saveNow();
    refresh();
  } catch {
    /* offline or rate-limited: try again at the next check */
  }
}
setInterval(refreshReleaseState, 30000);
window.addEventListener("focus", refreshReleaseState);

// ---------- level manager ----------

const STAGE_CHIPS = { draft: { text: "Draft", tone: "" }, tested: { text: "Tested", tone: "accent" }, review: { text: "In review", tone: "accent" }, live: { text: "Live", tone: "positive" } };

function row({ title, meta, buttons, stage }) {
  const li = document.createElement("li");
  const main = document.createElement("div");
  main.className = "row-main";
  const t = document.createElement("div");
  t.className = "row-title";
  t.textContent = title;
  const m = document.createElement("div");
  m.className = "row-meta";
  m.textContent = meta;
  main.append(t, m);
  const actions = document.createElement("div");
  actions.className = "button-row";
  for (const { label, onClick, disabled, danger } of buttons) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = danger ? "btn btn-danger" : "btn";
    b.textContent = label;
    b.disabled = Boolean(disabled);
    b.addEventListener("click", onClick);
    actions.append(b);
  }
  if (stage) {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = STAGE_CHIPS[stage].text;
    chip.dataset.tone = STAGE_CHIPS[stage].tone;
    li.append(main, chip, actions);
  } else {
    li.append(main, actions);
  }
  return li;
}
function emptyRow(text) {
  const li = document.createElement("li");
  li.className = "empty";
  li.textContent = text;
  return li;
}

function renderManager() {
  const all = drafts.list();
  $("draft-list").replaceChildren(
    ...(all.length
      ? all.map((d) =>
          row({
            stage: stageOf(d),
            title: d.level.name || "Untitled level",
            meta: `${d.level.objects.length} pieces · edited ${new Date(d.updatedAt).toLocaleString()}${d.level.id === level().id ? " · open now" : ""}`,
            buttons: [
              { label: "Open", onClick: () => { saveNow(); openRecord(drafts.get(d.level.id)); $("manager").close(); } },
              { label: "Duplicate", onClick: () => duplicateDraft(d) },
              { label: "Delete", danger: true, disabled: d.level.id === level().id, onClick: () => deleteDraft(d) },
            ],
          })
        )
      : [emptyRow("No drafts yet.")])
  );

  $("count-drafts").textContent = all.length;
  $("count-live").textContent = published.length;
  $("published-hint").textContent = !canPublish
    ? "Read-only here — run the editor locally (npm start) to reorder or unpublish."
    : usesPullRequests()
      ? "What players have right now, in play order. Removing a level or changing the order opens a pull request, and takes effect once the owner merges it."
      : "The game plays these in order, top to bottom. Level 1 is the first one listed.";
  const shown = orderedPublished();
  const changed = pendingOrder !== null && pendingOrder.join() !== published.map((p) => p.id).join();
  $("order-bar").hidden = !changed;
  $("order-bar-text").textContent = usesPullRequests() ? "You've rearranged the levels. Sending it opens a pull request for the owner." : "You've rearranged the levels.";
  $("published-list").replaceChildren(
    ...(published.length
      ? shown.map((p, i) =>
          row({
            stage: "live",
            title: `${i + 1}. ${p.name}`,
            meta: p.author ? `by ${p.author}` : "no author",
            buttons: [
              { label: "Edit", onClick: () => editPublished(p) },
              ...(canPublish
                ? [
                    { label: "↑", disabled: i === 0, onClick: () => movePublished(i, -1) },
                    { label: "↓", disabled: i === shown.length - 1, onClick: () => movePublished(i, 1) },
                    { label: "Unpublish", danger: true, onClick: () => unpublish(p) },
                  ]
                : []),
            ],
          })
        )
      : [emptyRow("Nothing published yet — the game has no levels to play.")])
  );
}

function duplicateDraft(source) {
  const copy = JSON.parse(JSON.stringify(source.level));
  copy.name = `${copy.name} copy`.slice(0, 60);
  copy.id = newLevelId(copy.name);
  const next = { level: copy, testedFingerprint: source.testedFingerprint, publishedSnapshot: null, pendingRelease: null };
  drafts.save(next);
  renderManager();
}
function deleteDraft(d) {
  if (!confirm(`Delete the draft “${d.level.name}”? This can't be undone.`)) return;
  drafts.remove(d.level.id);
  renderManager();
}
async function editPublished(entry) {
  try {
    const existing = drafts.get(entry.id);
    saveNow();
    if (existing) {
      openRecord(existing);
    } else {
      const fetched = await api.fetchPublishedLevel(entry.file, canPublish);
      const { ok, errors } = validateLevel(fetched);
      if (!ok) throw new Error(errors[0]);
      const next = { level: fetched, testedFingerprint: playableFingerprint(fetched), publishedSnapshot: JSON.stringify(fetched) };
      drafts.save(next);
      openRecord(next);
    }
    $("manager").close();
  } catch (err) {
    toast(`Couldn't open that level: ${err.message}`, "error");
  }
}
// The Live list as currently arranged (not yet sent): reordering is staged so that moving a level
// two places doesn't open two pull requests, or briefly publish an in-between order.
function orderedPublished() {
  if (!pendingOrder) return published;
  const byId = new Map(published.map((p) => [p.id, p]));
  return pendingOrder.filter((id) => byId.has(id)).map((id) => byId.get(id));
}
function movePublished(index, delta) {
  const order = orderedPublished().map((p) => p.id);
  [order[index], order[index + delta]] = [order[index + delta], order[index]];
  pendingOrder = order;
  renderManager();
}
$("reset-order").addEventListener("click", () => {
  pendingOrder = null;
  renderManager();
});
$("apply-order").addEventListener("click", async () => {
  const button = $("apply-order");
  button.disabled = true;
  try {
    const result = await api.reorderPublished(pendingOrder);
    published = result.levels;
    pendingOrder = null;
    renderManager();
    announceRelease(result.release, "The new order");
  } catch (err) {
    toast(`Couldn't send the new order: ${err.message}`, "error");
  } finally {
    button.disabled = false;
  }
});

// Tell the user what a pull-request-based change did (or, in a dry run, would have done).
function announceRelease(release, what) {
  if (!usesPullRequests() || !release) return;
  if (release.dryRun) return toast(`Dry run only: a real change would open a pull request touching ${release.files.join(" and ")}.`);
  toast(`Pull request #${release.number} opened. ${what} goes live once the owner merges it.`, "info", { href: release.url, label: "View on GitHub" });
}

async function unpublish(entry) {
  const question = usesPullRequests()
    ? `Open a pull request to remove “${entry.name}” from the game? It stays live until the owner merges it, and you can keep editing it as a draft.`
    : `Remove “${entry.name}” from the game? You can keep editing it as a draft.`;
  if (!confirm(question)) return;
  try {
    const result = await api.unpublishLevel(entry.id);
    published = result.levels;
    if (!usesPullRequests()) {
      const local = drafts.get(entry.id);
      if (local) { // so the draft no longer claims to be live
        local.publishedSnapshot = null;
        drafts.save(local);
        if (local.level.id === level().id) record.publishedSnapshot = null;
      }
    }
    renderManager();
    refresh();
    announceRelease(result.release, "Removing it");
  } catch (err) {
    toast(`Couldn't unpublish: ${err.message}`, "error");
  }
}

$("open-manager").addEventListener("click", () => {
  pendingOrder = null;
  refreshReleaseState();
  saveNow();
  renderManager();
  selectTab("drafts");
  $("manager").showModal();
});
$("close-manager").addEventListener("click", () => $("manager").close());
$("new-level").addEventListener("click", () => {
  saveNow();
  newDraft();
  $("manager").close();
});

function selectTab(name) {
  for (const tab of ["drafts", "live"]) {
    $(`tab-${tab}`).setAttribute("aria-selected", String(tab === name));
    $(`panel-${tab}`).hidden = tab !== name;
  }
}
$("tab-drafts").addEventListener("click", () => selectTab("drafts"));
$("tab-live").addEventListener("click", () => selectTab("live"));
document.querySelector(".tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const next = $("tab-drafts").getAttribute("aria-selected") === "true" ? "live" : "drafts";
  selectTab(next);
  $(`tab-${next}`).focus();
});

$("toggle-rail").addEventListener("click", () => {
  const collapsed = $("workspace").dataset.rail !== "collapsed";
  $("workspace").dataset.rail = collapsed ? "collapsed" : "";
  $("toggle-rail").setAttribute("aria-expanded", String(!collapsed));
  $("toggle-rail").textContent = collapsed ? "Show" : "Hide";
  stage.render();
});
$("open-help").addEventListener("click", () => $("help-dialog").showModal());
$("close-help").addEventListener("click", () => $("help-dialog").close());

// ---------- start ----------

buildPalette();
const startingRecord = drafts.get(drafts.currentId()) ?? drafts.list()[0];
if (startingRecord) openRecord(startingRecord);
else newDraft();

(async () => {
  publishInfo = await api.getPublishInfo();
  canPublish = publishInfo !== null;
  published = await api.fetchPublished(canPublish);
  refresh();
  refreshReleaseState();
})();
