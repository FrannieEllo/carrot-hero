import assert from "node:assert/strict";
import test from "node:test";
import { createBlankLevel } from "../level-schema.js";
import { LevelStoreError } from "../level-store.js";
import { createGithubRelease } from "../level-release.js";

// A tiny in-memory GitHub: branches of files, contents API with blob shas, and pull requests.
function fakeGithub({ main = {}, failOn = null } = {}) {
  const branches = { main: { ...main } };
  const pulls = [];
  const calls = [];
  let shaCounter = 0;
  const shaOf = new Map(); // "branch:file" -> sha
  const touch = (branch, file) => shaOf.set(`${branch}:${file}`, `blob-${++shaCounter}`);
  for (const file of Object.keys(main)) touch("main", file);
  const notFound = () => Object.assign(new Error("gh: Not Found (HTTP 404)"), { status: 404 });
  const b64 = (t) => Buffer.from(t).toString("base64");

  async function gh(method, path, body) {
    calls.push({ method, path, body });
    if (/merge/.test(path)) throw new Error(`The editor must never merge: ${method} ${path}`);
    if (failOn && failOn(method, path)) throw Object.assign(new Error("gh: Server Error (HTTP 500)"), { status: 500 });
    const route = path.replace(/^repos\/[^/]+\/[^/]+\//, "");
    let m;
    if (method === "GET" && route === "git/ref/heads/main") return { object: { sha: "main-sha" } };
    if (method === "POST" && route === "git/refs") {
      const branch = body.ref.replace("refs/heads/", "");
      branches[branch] = { ...branches.main };
      for (const file of Object.keys(branches.main)) shaOf.set(`${branch}:${file}`, shaOf.get(`main:${file}`));
      return { ref: body.ref };
    }
    if ((m = route.match(/^contents\/levels\/([^?]+)\?ref=(.+)$/)) && method === "GET") {
      const [, file, ref] = m;
      const branch = decodeURIComponent(ref);
      if (!branches[branch]?.[file]) throw notFound();
      return { content: b64(branches[branch][file]), sha: shaOf.get(`${branch}:${file}`) };
    }
    if ((m = route.match(/^contents\/levels\/(.+)$/))) {
      const [, file] = m;
      const files = branches[body.branch];
      if (method === "PUT") {
        if (files[file] !== undefined && body.sha !== shaOf.get(`${body.branch}:${file}`)) throw Object.assign(new Error("sha mismatch (HTTP 422)"), { status: 422 });
        files[file] = Buffer.from(body.content, "base64").toString("utf8");
        touch(body.branch, file);
        return {};
      }
      if (method === "DELETE") {
        if (body.sha !== shaOf.get(`${body.branch}:${file}`)) throw Object.assign(new Error("sha mismatch (HTTP 422)"), { status: 422 });
        delete files[file];
        return {};
      }
    }
    if (method === "POST" && route === "pulls") {
      const pull = { number: pulls.length + 1, html_url: `https://github.com/o/r/pull/${pulls.length + 1}`, state: "open", merged: false, ...body };
      pulls.push(pull);
      return pull;
    }
    if ((m = route.match(/^pulls\/(\d+)$/)) && method === "GET") {
      const pull = pulls[Number(m[1]) - 1];
      if (!pull) throw notFound();
      return pull;
    }
    if ((m = route.match(/^git\/refs\/heads\/(.+)$/)) && method === "DELETE") {
      delete branches[m[1]];
      return null;
    }
    throw new Error(`fake github: unhandled ${method} ${path}`);
  }
  return { gh, branches, pulls, calls };
}

const entry = (id, name = id) => ({ id, name, author: "", file: `${id}.json`, publishedAt: "p", updatedAt: "u" });
const manifestOf = (...ids) => JSON.stringify({ levels: ids.map((id) => entry(id)) });
const baseMain = () => ({ "manifest.json": manifestOf("level-1", "level-2"), "level-1.json": "{}", "level-2.json": "{}" });
const make = (opts = {}, extra = {}) => {
  const hub = fakeGithub(opts);
  return { hub, release: createGithubRelease({ gh: hub.gh, repo: "o/r", now: () => new Date("2026-03-01T00:00:00Z"), ...extra }) };
};
const newBranch = (hub) => Object.keys(hub.branches).find((b) => b !== "main");

test("publish opens a pull request and leaves main untouched", async () => {
  const { hub, release } = make({ main: baseMain() });
  const before = JSON.stringify(hub.branches.main);
  const result = await release.publish(createBlankLevel("My Level", "my-level-aaaa"));

  assert.equal(JSON.stringify(hub.branches.main), before, "nothing lands on main");
  assert.equal(hub.pulls.length, 1);
  const [pull] = hub.pulls;
  assert.equal(pull.title, "Publish level: My Level");
  assert.equal(pull.base, "main");
  assert.match(pull.head, /^publish\//);
  assert.match(pull.body, /Close this PR to discard/);
  assert.deepEqual(result.release, { url: "https://github.com/o/r/pull/1", number: 1, branch: pull.head });
  assert.equal(hub.calls.some((c) => /merge/.test(c.path)), false, "never merges");
});

test("the branch carries the level file and a manifest built from main's, not a local copy", async () => {
  const { hub, release } = make({ main: baseMain() });
  await release.publish(createBlankLevel("Third", "third-aaaa"));
  const branch = hub.branches[newBranch(hub)];
  assert.deepEqual(JSON.parse(branch["manifest.json"]).levels.map((l) => l.id), ["level-1", "level-2", "third-aaaa"]);
  assert.equal(JSON.parse(branch["third-aaaa.json"]).name, "Third");
  assert.equal(branch["level-1.json"], "{}", "existing levels are left alone");
});

test("republishing updates the level in place using the existing file's sha", async () => {
  const { hub, release } = make({ main: { ...baseMain(), "manifest.json": manifestOf("level-1", "level-2") } });
  await release.publish(createBlankLevel("Level 2 v2", "level-2"));
  const puts = hub.calls.filter((c) => c.method === "PUT" && c.path.includes("contents/levels/level-2.json"));
  assert.equal(puts.length, 1);
  assert.ok(puts[0].body.sha, "an update must carry the blob sha");
  assert.deepEqual(JSON.parse(hub.branches[newBranch(hub)]["manifest.json"]).levels.map((l) => l.name), ["level-1", "Level 2 v2"]);
});

test("a publish that lands on main while this one is being prepared is not overwritten", async () => {
  const hub = fakeGithub({ main: baseMain() });
  const realGh = hub.gh;
  let injected = false;
  const gh = async (method, path, body) => {
    if (method === "POST" && path.endsWith("git/refs") && !injected) {
      injected = true; // someone else's publish merges just before our branch is cut
      hub.branches.main["manifest.json"] = manifestOf("level-1", "level-2", "theirs-aaaa");
      hub.branches.main["theirs-aaaa.json"] = "{}";
    }
    return realGh(method, path, body);
  };
  const release = createGithubRelease({ gh, repo: "o/r" });
  await release.publish(createBlankLevel("Mine", "mine-aaaa"));
  assert.deepEqual(JSON.parse(hub.branches[newBranch(hub)]["manifest.json"]).levels.map((l) => l.id), ["level-1", "level-2", "theirs-aaaa", "mine-aaaa"]);
});

test("unpublish proposes removing the entry and the file; unknown ids fail before touching GitHub", async () => {
  const { hub, release } = make({ main: baseMain() });
  await assert.rejects(release.unpublish("nope-aaaa"), { status: 404 });
  assert.equal(hub.pulls.length, 0);
  assert.equal(Object.keys(hub.branches).length, 1, "no branch was created");

  await release.unpublish("level-2");
  const branch = hub.branches[newBranch(hub)];
  assert.deepEqual(JSON.parse(branch["manifest.json"]).levels.map((l) => l.id), ["level-1"]);
  assert.equal("level-2.json" in branch, false);
  assert.equal(hub.pulls[0].title, "Unpublish level: level-2");
});

test("reorder proposes a new manifest order and rejects incomplete orders", async () => {
  const { hub, release } = make({ main: baseMain() });
  await assert.rejects(release.reorder(["level-1"]), LevelStoreError);
  assert.equal(hub.pulls.length, 0);
  await release.reorder(["level-2", "level-1"]);
  assert.deepEqual(JSON.parse(hub.branches[newBranch(hub)]["manifest.json"]).levels.map((l) => l.id), ["level-2", "level-1"]);
});

test("dry run reads GitHub but writes nothing", async () => {
  const { hub, release } = make({ main: baseMain() }, { dryRun: true });
  const result = await release.publish(createBlankLevel("Dry", "dry-aaaa"));
  assert.equal(result.release.dryRun, true);
  assert.deepEqual(result.release.files, ["levels/dry-aaaa.json", "levels/manifest.json"]);
  assert.deepEqual([...new Set(hub.calls.map((c) => c.method))], ["GET"]);
  assert.equal(hub.pulls.length, 0);
});

test("an invalid level is rejected before GitHub is contacted", async () => {
  const { hub, release } = make({ main: baseMain() });
  await assert.rejects(release.publish({ ...createBlankLevel("Bad", "bad-aaaa"), objects: [] }), LevelStoreError);
  assert.equal(hub.calls.length, 0);
});

test("if writing fails part-way the branch is cleaned up and the error says so", async () => {
  const { hub, release } = make({ main: baseMain(), failOn: (method, path) => method === "PUT" && path.includes("manifest.json") });
  await assert.rejects(release.publish(createBlankLevel("Fails", "fails-aaaa")), (err) => err.status === 502 && /Couldn't open the pull request/.test(err.message));
  assert.equal(Object.keys(hub.branches).length, 1, "the half-built branch was deleted");
  assert.equal(hub.pulls.length, 0);
});

test("if opening the PR fails the branch is cleaned up too", async () => {
  const { hub, release } = make({ main: baseMain(), failOn: (method, path) => method === "POST" && path.endsWith("/pulls") });
  await assert.rejects(release.publish(createBlankLevel("Fails", "fails-bbbb")), { status: 502 });
  assert.equal(Object.keys(hub.branches).length, 1);
});

test("releaseStatus reports open, merged and closed pull requests", async () => {
  const { hub, release } = make({ main: baseMain() });
  await release.publish(createBlankLevel("One", "one-aaaa"));
  assert.equal((await release.releaseStatus(1)).state, "open");
  hub.pulls[0].state = "closed";
  assert.equal((await release.releaseStatus(1)).state, "closed");
  hub.pulls[0].merged = true;
  assert.equal((await release.releaseStatus(1)).state, "merged");
  await assert.rejects(release.releaseStatus(99), { status: 404 });
  for (const bad of [0, -1, 1.5, "1", NaN]) await assert.rejects(release.releaseStatus(bad), LevelStoreError);
});

test("readLevel serves id-shaped files from main only", async () => {
  const { release } = make({ main: { ...baseMain(), "level-1.json": JSON.stringify({ name: "One" }) } });
  assert.deepEqual(await release.readLevel("level-1.json"), { name: "One" });
  await assert.rejects(release.readLevel("../secrets.json"), { status: 400 });
  await assert.rejects(release.readLevel("missing-aaaa.json"), { status: 404 });
});

test("describe says it opens pull requests", () => {
  assert.deepEqual(make().release.describe(), { target: "pull-request", repo: "o/r", dryRun: false });
  assert.throws(() => createGithubRelease({ gh: async () => {}, repo: "not a repo" }));
});
