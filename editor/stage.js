// The level canvas: draws the level with the game's own sprites and handles
// pan/zoom, dragging pieces, and dropping new ones from the palette.
import { FACING_DEGREES, OBJECT_TYPES, boxOf, imageSizeOf } from "../level-schema.js";
import { resizeGround, snapEdgeX, snapPosition } from "./snapping.js";

// Back to front. Later entries are drawn on top and win hit-tests.
const DRAW_ORDER = ["exit", "ground", "platform", "falling", "spikes", "carrot", "fakecarrot", "bug", "start"];
const HANDLE_REACH = 14; // screen pixels around a ground edge that count as grabbing its handle
const SCREEN_TOP_Y = 25;        // the game draws its 500px-tall background at y=25 of the world
const SCREEN_HEIGHT = 500;
const FALL_LINE_Y = 775;        // top of the invisible floor that costs a life
const MIN_ZOOM = 0.08; // low enough to fit the 5000px-wide original levels
const MAX_ZOOM = 3;

function tokenColors() {
  const css = getComputedStyle(document.documentElement);
  const read = (name) => css.getPropertyValue(name).trim();
  return {
    workspace: read("--nyt-bg-secondary"),
    sky: read("--color-blue-300"),
    gridMinor: read("--nyt-stroke-tertiary"),
    gridMajor: read("--nyt-stroke-secondary"),
    accent: read("--nyt-content-accent"),
    negative: read("--nyt-content-negative"),
    muted: read("--nyt-content-secondary"),
    void: read("--nyt-bg-tertiary"),
    violet: read("--color-violet-500"),
    onAccent: read("--nyt-bg"),
  };
}

export function createStage(canvas, api) {
  // api: getLevel, getSelected, select(index|null), snapEnabled(), beforeChange(), changed(),
  //      place(type, x, y), readout(text)
  const ctx = canvas.getContext("2d");
  const colors = tokenColors();
  const images = new Map();
  const camera = { x: 0, y: 250, zoom: 0.6 };
  let ghostType = null;   // piece previewed under the pointer
  let armed = false;      // click places the previewed piece
  let pointer = null;     // last pointer position in world coordinates
  let drag = null;
  let resize = null;      // dragging a ground piece's edge handle
  let pan = null;
  let spaceDown = false;
  let frame = 0;

  function image(src) {
    if (!images.has(src)) {
      const img = new Image();
      img.onload = requestRender;
      img.src = `./${src}`;
      images.set(src, img);
    }
    return images.get(src);
  }
  const background = image("assets/game-background.png");
  Object.values(OBJECT_TYPES).forEach((def) => image(def.image.src));

  const cssSize = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const screenToWorld = (sx, sy) => {
    const { width, height } = cssSize();
    return { x: (sx - width / 2) / camera.zoom + camera.x, y: (sy - height / 2) / camera.zoom + camera.y };
  };
  const eventToWorld = (e) => {
    const rect = canvas.getBoundingClientRect();
    return screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  };

  function imageRect(obj) {
    const { w, h } = imageSizeOf(obj);
    return { left: obj.x - w / 2, top: obj.y - h / 2, right: obj.x + w / 2, bottom: obj.y + h / 2 };
  }

  function hitTest(point) {
    const objects = api.getLevel().objects;
    for (const type of [...DRAW_ORDER].reverse()) {
      for (let i = objects.length - 1; i >= 0; i--) {
        if (objects[i].type !== type) continue;
        const r = imageRect(objects[i]);
        if (point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom) return i;
      }
    }
    return -1;
  }

  function drawPiece(obj, alpha = 1) {
    const def = OBJECT_TYPES[obj.type];
    const img = image(def.image.src);
    if (!img.complete || !img.naturalWidth) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(obj.x, obj.y);
    if (obj.type === "spikes") ctx.rotate((FACING_DEGREES[obj.facing] * Math.PI) / 180);
    if (obj.type === "ground") {
      // Tile the strip sideways, like the game does.
      ctx.beginPath();
      ctx.rect(-obj.w / 2, -def.image.h / 2, obj.w, def.image.h);
      ctx.clip();
      for (let x = -obj.w / 2; x < obj.w / 2; x += def.image.w) ctx.drawImage(img, x, -def.image.h / 2, def.image.w, def.image.h);
    } else {
      ctx.drawImage(img, -def.image.w / 2, -def.image.h / 2, def.image.w, def.image.h);
    }
    ctx.restore();
  }

  // The editor can't look identical to the game or authors couldn't find their false
  // carrots, so they get a small violet "?" badge that the game never draws.
  function drawFakeCarrotMarker(obj, isSelected) {
    const badge = 9 / camera.zoom;
    ctx.save();
    ctx.fillStyle = colors.violet;
    ctx.beginPath();
    ctx.arc(obj.x + 22, obj.y - 22, Math.max(badge, 9), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors.onAccent;
    ctx.font = `bold ${Math.max(badge * 1.4, 12)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("?", obj.x + 22, obj.y - 22);
    if (isSelected) {
      ctx.strokeStyle = colors.violet;
      ctx.lineWidth = 2 / camera.zoom;
      ctx.setLineDash([8 / camera.zoom, 6 / camera.zoom]);
      ctx.beginPath();
      ctx.arc(obj.x, obj.y, obj.radius, 0, Math.PI * 2); // how close the farmer must get
      ctx.stroke();
    }
    ctx.restore();
    if (isSelected && obj.patrol > 0) drawPatrol({ ...obj, type: "bug" }); // where the bug will walk
  }

  function groundHandles(obj) {
    const half = obj.w / 2;
    return [{ side: "left", x: obj.x - half, y: obj.y }, { side: "right", x: obj.x + half, y: obj.y }];
  }
  function drawGroundHandles(obj) {
    const w = 8 / camera.zoom;
    const h = 30 / camera.zoom;
    ctx.save();
    ctx.fillStyle = colors.accent;
    for (const handle of groundHandles(obj)) ctx.fillRect(handle.x - w / 2, handle.y - h / 2, w, h);
    ctx.restore();
  }
  function handleAt(point) {
    const selected = api.getLevel().objects[api.getSelected()];
    if (!selected || selected.type !== "ground") return null;
    const reach = HANDLE_REACH / camera.zoom;
    const hit = groundHandles(selected).find((h) => Math.abs(point.x - h.x) <= reach && Math.abs(point.y - h.y) <= OBJECT_TYPES.ground.box.h / 2 + reach);
    return hit ? { obj: selected, side: hit.side } : null;
  }

  function drawPatrol(obj) {
    const y = obj.y + OBJECT_TYPES.bug.box.h / 2 + 8;
    ctx.save();
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2 / camera.zoom;
    ctx.setLineDash([8 / camera.zoom, 6 / camera.zoom]);
    ctx.beginPath();
    ctx.moveTo(obj.x, y);
    ctx.lineTo(obj.x + obj.patrol, y);
    ctx.stroke();
    ctx.restore();
    drawPiece({ ...obj, x: obj.x + obj.patrol }, 0.3); // where it turns around
  }

  function drawGrid(view) {
    const step = api.snapEnabled() ? 25 : 100;
    const show = [{ step: 100, color: colors.gridMajor }];
    if (step === 25 && camera.zoom >= 0.9) show.unshift({ step: 25, color: colors.gridMinor });
    ctx.lineWidth = 1 / camera.zoom;
    for (const { step: s, color } of show) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let x = Math.floor(view.left / s) * s; x <= view.right; x += s) {
        ctx.moveTo(x, view.top);
        ctx.lineTo(x, view.bottom);
      }
      for (let y = Math.floor(view.top / s) * s; y <= view.bottom; y += s) {
        ctx.moveTo(view.left, y);
        ctx.lineTo(view.right, y);
      }
      ctx.stroke();
    }
  }

  function render() {
    frame = 0;
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = cssSize();
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = colors.workspace;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);
    ctx.imageSmoothingEnabled = false;

    const level = api.getLevel();
    const { world } = level;
    const topLeft = screenToWorld(0, 0);
    const bottomRight = screenToWorld(width, height);
    const view = { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };

    // The playable area, dressed like the game's screen.
    ctx.fillStyle = colors.sky;
    ctx.fillRect(world.left, world.ceiling, world.right - world.left, FALL_LINE_Y - world.ceiling);
    if (background.complete && background.naturalWidth) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(world.left, SCREEN_TOP_Y, world.right - world.left, SCREEN_HEIGHT);
      ctx.clip();
      for (let x = Math.floor(world.left / 800) * 800; x < world.right; x += 800) {
        ctx.drawImage(background, x, SCREEN_TOP_Y, 800, SCREEN_HEIGHT);
      }
      ctx.restore();
    }
    ctx.fillStyle = colors.void;
    ctx.fillRect(world.left, SCREEN_TOP_Y + SCREEN_HEIGHT + 25, world.right - world.left, FALL_LINE_Y - (SCREEN_TOP_Y + SCREEN_HEIGHT + 25));

    ctx.globalAlpha = 0.5;
    drawGrid(view);
    ctx.globalAlpha = 1;

    // Level edges: invisible walls and the floor that costs a life.
    ctx.save();
    ctx.strokeStyle = colors.negative;
    ctx.lineWidth = 2 / camera.zoom;
    ctx.setLineDash([10 / camera.zoom, 8 / camera.zoom]);
    ctx.beginPath();
    ctx.moveTo(world.left, world.ceiling);
    ctx.lineTo(world.left, FALL_LINE_Y);
    ctx.lineTo(world.right, FALL_LINE_Y);
    ctx.lineTo(world.right, world.ceiling);
    ctx.lineTo(world.left, world.ceiling);
    ctx.stroke();
    ctx.restore();

    const selectedIndex = api.getSelected();
    for (const type of DRAW_ORDER) {
      level.objects.forEach((obj) => {
        if (obj.type !== type) return;
        drawPiece(obj);
        if (type === "bug" && obj.patrol > 0) drawPatrol(obj);
        if (type === "fakecarrot") drawFakeCarrotMarker(obj, level.objects[selectedIndex] === obj);
      });
    }

    const selected = level.objects[selectedIndex];
    if (selected) {
      const r = imageRect(selected);
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2 / camera.zoom;
      ctx.strokeRect(r.left, r.top, r.right - r.left, r.bottom - r.top);
      const { w, h } = boxOf(selected);
      ctx.setLineDash([4 / camera.zoom, 4 / camera.zoom]);
      ctx.lineWidth = 1 / camera.zoom;
      ctx.strokeRect(selected.x - w / 2, selected.y - h / 2, w, h); // collision box
      ctx.setLineDash([]);
      if (selected.type === "ground") drawGroundHandles(selected);
    }

    if (ghostType && pointer) {
      const spot = snapPosition(ghostType, pointer.x, pointer.y, level.objects, { grid: api.snapEnabled() });
      drawPiece({ type: ghostType, ...OBJECT_TYPES[ghostType].props, ...spot }, 0.55);
    }
    ctx.restore();
  }

  function requestRender() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function setCursor() {
    const overHandle = !drag && !pan && pointer && handleAt(pointer);
    canvas.style.cursor = resize || overHandle ? "ew-resize" : pan ? "grabbing" : armed ? "copy" : drag ? "move" : spaceDown ? "grab" : "default";
  }

  function placeAt(world, type = ghostType) {
    const level = api.getLevel();
    const spot = snapPosition(type, world.x, world.y, level.objects, { grid: api.snapEnabled() });
    api.place(type, spot.x, spot.y);
  }

  canvas.addEventListener("pointerdown", (e) => {
    canvas.focus();
    const world = eventToWorld(e);
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      pan = { x: e.clientX, y: e.clientY };
    } else if (e.button === 0) {
      if (armed && ghostType) {
        placeAt(world);
        return;
      }
      const handle = handleAt(world);
      if (handle) {
        resize = { ...handle, moved: false };
        canvas.setPointerCapture(e.pointerId);
        setCursor();
        return;
      }
      const index = hitTest(world);
      api.select(index >= 0 ? index : null);
      if (index >= 0) {
        const obj = api.getLevel().objects[index];
        drag = { obj, offsetX: obj.x - world.x, offsetY: obj.y - world.y, moved: false };
      } else {
        pan = { x: e.clientX, y: e.clientY };
      }
    } else {
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    setCursor();
    requestRender();
  });

  canvas.addEventListener("pointermove", (e) => {
    pointer = eventToWorld(e);
    setCursor();
    api.readout(`x ${Math.round(pointer.x)}  y ${Math.round(pointer.y)}  ·  ${Math.round(camera.zoom * 100)}%`);
    if (resize) {
      const edge = snapEdgeX(pointer.x, api.getLevel().objects, { grid: api.snapEnabled(), ignore: resize.obj });
      const next = resizeGround(resize.obj, resize.side, edge);
      if (next.w !== resize.obj.w || next.x !== resize.obj.x) {
        if (!resize.moved) api.beforeChange(); // one undo step per resize
        resize.moved = true;
        Object.assign(resize.obj, next);
        api.changed();
      }
    } else if (pan) {
      camera.x -= (e.clientX - pan.x) / camera.zoom;
      camera.y -= (e.clientY - pan.y) / camera.zoom;
      pan = { x: e.clientX, y: e.clientY };
    } else if (drag) {
      const level = api.getLevel();
      const spot = snapPosition(drag.obj.type, pointer.x + drag.offsetX, pointer.y + drag.offsetY, level.objects, {
        grid: api.snapEnabled(),
        ignore: drag.obj,
        width: drag.obj.w,
        facing: drag.obj.facing,
      });
      if (spot.x !== drag.obj.x || spot.y !== drag.obj.y) {
        if (!drag.moved) api.beforeChange(); // one undo step per drag
        drag.moved = true;
        drag.obj.x = spot.x;
        drag.obj.y = spot.y;
        api.changed();
      }
    }
    requestRender();
  });

  const endPointer = () => {
    drag = null;
    resize = null;
    pan = null;
    setCursor();
    requestRender();
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("pointerleave", () => {
    pointer = null;
    requestRender();
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = canvas.getBoundingClientRect();
        const before = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * Math.exp(-e.deltaY * 0.01)));
        const after = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        camera.x += before.x - after.x; // keep the point under the cursor fixed
        camera.y += before.y - after.y;
      } else {
        camera.x += e.deltaX / camera.zoom;
        camera.y += e.deltaY / camera.zoom;
      }
      requestRender();
    },
    { passive: false }
  );

  canvas.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    pointer = eventToWorld(e);
    requestRender();
  });
  canvas.addEventListener("drop", (e) => {
    e.preventDefault();
    const type = e.dataTransfer.getData("text/plain");
    if (OBJECT_TYPES[type]) placeAt(eventToWorld(e), type);
  });

  canvas.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      spaceDown = true;
      setCursor();
    }
  });
  canvas.addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      spaceDown = false;
      setCursor();
    }
  });
  canvas.addEventListener("blur", () => {
    spaceDown = false;
  });

  new ResizeObserver(requestRender).observe(canvas);

  return {
    render: requestRender,
    // `armed` pieces are stamped on each click until disarmed.
    setGhost(type, isArmed = false) {
      ghostType = type;
      armed = Boolean(type) && isArmed;
      setCursor();
      requestRender();
    },
    get armed() {
      return armed;
    },
    fit() {
      const level = api.getLevel();
      const rects = [...level.objects.map(imageRect), { left: level.world.left, right: level.world.right, top: level.world.ceiling, bottom: FALL_LINE_Y }];
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.map((r) => r.right));
      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const { width, height } = cssSize();
      camera.zoom = Math.min(1, Math.max(MIN_ZOOM, Math.min(width / (right - left + 100), height / (bottom - top + 100))));
      camera.x = (left + right) / 2;
      camera.y = (top + bottom) / 2;
      requestRender();
    },
    viewCenter() {
      return { x: camera.x, y: camera.y };
    },
    pointerWorld() {
      return pointer;
    },
  };
}
