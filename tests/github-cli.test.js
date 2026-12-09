import assert from "node:assert/strict";
import test from "node:test";
import { parseRepo } from "../github-cli.js";

test("parseRepo understands the usual GitHub remote URL shapes", () => {
  const cases = [
    ["https://github.com/FrannieEllo/carrot-hero", "FrannieEllo/carrot-hero"],
    ["https://github.com/FrannieEllo/carrot-hero.git", "FrannieEllo/carrot-hero"],
    ["https://github.com/FrannieEllo/carrot-hero.git\n", "FrannieEllo/carrot-hero"],
    ["git@github.com:FrannieEllo/carrot-hero.git", "FrannieEllo/carrot-hero"],
    ["https://github.com/some.org/my-repo.js/", "some.org/my-repo.js"],
    ["https://gitlab.com/FrannieEllo/carrot-hero.git", null],
    ["", null],
  ];
  for (const [url, expected] of cases) assert.equal(parseRepo(url), expected, url);
});
