// The arcade cabinet frame around the game: a header, the screen bezel, and a base.
// Styling is in arcade.css. The game canvas is parented into #screen by index.js.

function el(tag, className, attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

export function initArcade() {
  // The level editor previews a level in an 800x600 iframe; no cabinet there.
  if (new URLSearchParams(location.search).has("test")) return;

  document.body.classList.add("arcade");

  const room = el("div", "arcade-room");
  const cabinet = el("div", "cabinet");
  const bezel = el("div", "bezel");
  const glass = el("div", "screen-glass");
  glass.append(el("div", "", { id: "screen" }));
  bezel.append(glass);
  cabinet.append(el("div", "header"), bezel, el("div", "base"));
  // Plain text on the page background, underneath the machine (not part of it).
  const credit = el("p", "credit");
  credit.textContent = "fronkinator made this";
  room.append(cabinet, credit);
  document.body.prepend(room);
}
