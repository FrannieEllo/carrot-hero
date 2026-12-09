# Template Project

View the deployed template [here](http://twigg.gg/webdev-template/).

This template project uses `vite` to run a dev server and build the project. It
uses `gh-pages` to deploy the site to the `gh-pages` branch. The base app
imports the `lit-html` library and uses it to render a template to
`document.body`.

## Using the template

Click **Use this template** In the top right of this page, and click **Create a
new repository**. Give your repository a name, and click **Create repository
from template**. Clone the repository to your computer and open it in your
editor.

Install dependencies with `npm install`.

After dependencies are installed, use the following scripts (listed in
`package.json`) as you work on your site:

- `npm run start` - runs the local development server
- `npm run host` - runs the local development server, but makes it accessible on
  your network (so you could e.g. open the site on your phone)
- `npm run build` - builds your site to the `dist` folder
- `npm run preview` - builds your site and previews the built version locally
- `npm run deploy` - builds your site and then deploys it to Github pages

As you work on your site, install additional packages with
`npm install packagename`. They will automatically be listed in your
`package.json`.

**IMPORTANT:** When you want to deploy your site to your own Github pages
instance, you will need to update the path in the deploy script to reflect the
name of your repository. This is because Github pages projects are automatically
hosted from a subfolder on your base `username.github.io` domain. For example,
this repo is named `webdev-template`, so the deploy script sets the base path
like this:

```json
    "deploy": "vite build --base=/webdev-template/ && gh-pages -d dist"
```

If you named your repo `my-cool-project`, you should edit the deploy script to
be:

```json
    "deploy": "vite build --base=/my-cool-project/ && gh-pages -d dist"
```

# Carrot Hero level editor

A drag-and-drop editor for adding levels to Carrot Hero, built from the game's own
sprites (ground, platforms, falling platforms, spikes, stink bugs, carrots, barn).

```sh
npm start        # then open http://localhost:5173/editor.html
npm test         # unit tests (node:test, no extra dependencies)
```

**Draft** — drag pieces from the left panel onto the canvas (or click a piece, then
click the level). Drag to move, arrow keys nudge, Delete removes, Ctrl/⌘+D
duplicates, Ctrl/⌘+Z undoes, Space-drag or scroll to pan, Ctrl/⌘+scroll to zoom.
Drafts autosave in this browser (`localStorage`); **Levels…** manages them.

**Test** — ▶ Test runs the draft in the real game, skipping the menu. Reaching the
barn marks the level as cleared; any edit to the playable pieces clears that mark.

**Publish** — enabled once the level is valid *and* cleared. Under `npm start` it
writes `levels/<id>.json` and updates `levels/manifest.json`; the game plays the
levels in manifest order, so commit those files to ship them. Levels 1 and 2 are
ordinary level files (`levels/level-1.json`, `levels/level-2.json`): open them
from **Levels…** → Edit like any other level. **Levels…** also lets you reorder, edit, and unpublish. Publishing only works
from the local dev server (loopback only, requires an editor header). On a static
deploy (GitHub Pages) the editor still drafts and tests, but Publish downloads the
level file instead.

Level files are plain JSON, see `level-schema.js` for the format and limits.

## Publishing a new level (no deploy needed)

Levels are data files in `levels/` (`manifest.json` plus one JSON file per level).
The deployed game reads them from `main` on GitHub
(`https://raw.githubusercontent.com/FrannieEllo/carrot-hero/main/levels/`), so a
new level goes live once it is merged to `main` — no `npm run deploy`. GitHub
caches those files for about 5 minutes, so allow a few minutes after merging.

1. Run `npm run start`, open the level editor and click **Publish**. This writes
   the level into `./levels` (local development reads `./levels` directly, so it
   shows up in your local game immediately).
2. Commit the changed files under `levels/` on a branch and open a PR.
3. Merge it. Players get the new level the next time they load the game.

If GitHub can't be reached, the game falls back to the copy of `levels/` bundled
with the last deploy. Changes to game *code* (anything outside `levels/`) still
need `npm run deploy`.
