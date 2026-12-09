// Publishing to the live game. The deployed game reads its levels from `main` on GitHub, so
// "going live" means landing the level files on main. Following the team's workflow, that is
// always a branch and a pull request which the repository owner reviews and merges: this
// module opens the PR and never merges it, so a person always looks at a change first.
//
// The manifest is read from main (never the local copy), and recomputed on the new branch,
// so a publish can't wipe out levels someone else published since this checkout was updated.
import { LEVEL_FILE_PATTERN, LevelStoreError, levelFileName, manifestInOrder, manifestWithLevel, manifestWithout, prepareLevel } from "./level-store.js";

const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
const LEVELS_DIR = "levels";

const encode = (text) => Buffer.from(text, "utf8").toString("base64");
const decode = (base64) => Buffer.from(base64, "base64").toString("utf8");
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();

// gh(method, path, body?) -> parsed JSON; throws with `.status` on HTTP errors.
export function createGithubRelease({ gh, repo, base = "main", dryRun = false, now = () => new Date() }) {
  if (!REPO_PATTERN.test(repo)) throw new Error(`Not a GitHub repo: ${repo}`);
  const api = (path) => `repos/${repo}/${path}`;

  async function readFileOn(ref, file) {
    try {
      const res = await gh("GET", `${api(`contents/${LEVELS_DIR}/${file}`)}?ref=${encodeURIComponent(ref)}`);
      return { text: decode(res.content), sha: res.sha };
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  const parseManifest = (text) => {
    const { levels } = JSON.parse(text);
    return { levels: Array.isArray(levels) ? levels : [] };
  };

  async function readManifest(ref = base) {
    const file = await readFileOn(ref, "manifest.json");
    return file ? parseManifest(file.text) : { levels: [] };
  }

  // plan(manifest) -> [{ file, content }] (content === null deletes the file). It runs twice:
  // first on main's manifest, to reject bad requests and report a dry run; then again on the
  // new branch's own copy, so a publish that landed in between isn't overwritten.
  // Opens a pull request and returns it. It is deliberately NOT merged here.
  async function openPullRequest({ title, body, plan }) {
    const preview = plan(await readManifest());
    if (dryRun) return { dryRun: true, title, files: preview.map((c) => `${LEVELS_DIR}/${c.file}`) };

    const head = await gh("GET", api(`git/ref/heads/${base}`));
    const branch = `publish/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await gh("POST", api("git/refs"), { ref: `refs/heads/${branch}`, sha: head.object.sha });

    try {
      const changes = plan(await readManifest(branch));
      for (const { file, content } of changes) {
        const existing = await readFileOn(branch, file);
        const path = api(`contents/${LEVELS_DIR}/${file}`);
        if (content === null) {
          if (existing) await gh("DELETE", path, { message: title, sha: existing.sha, branch });
        } else {
          await gh("PUT", path, { message: title, content: encode(content), branch, ...(existing ? { sha: existing.sha } : {}) });
        }
      }
      const pull = await gh("POST", api("pulls"), { title, head: branch, base, body });
      return { url: pull.html_url, number: pull.number, branch };
    } catch (err) {
      await gh("DELETE", api(`git/refs/heads/${branch}`)).catch(() => {}); // no PR was opened, so drop the branch
      if (err instanceof LevelStoreError) throw err;
      throw new LevelStoreError(`Couldn't open the pull request on GitHub: ${err.message}`, 502);
    }
  }

  const note = (what) =>
    `${what}\n\nOpened by the Carrot Hero level editor. This changes level data only: once it is merged, players get it as soon as GitHub's cache refreshes (about 5 minutes), with no deploy needed. Close this PR to discard the change.`;

  return {
    describe: () => ({ target: "pull-request", repo, dryRun }),
    readManifest: () => readManifest(),

    async readLevel(file) {
      if (!LEVEL_FILE_PATTERN.test(file)) throw new LevelStoreError("Invalid level file.");
      const found = await readFileOn(base, file);
      if (!found) throw new LevelStoreError("Level file not found.", 404);
      return JSON.parse(found.text);
    },

    // Where a previously opened PR stands, so the editor can show "waiting for the owner".
    async releaseStatus(number) {
      if (!Number.isInteger(number) || number <= 0) throw new LevelStoreError("Invalid pull request number.");
      if (dryRun) return { number, state: "open", dryRun: true };
      try {
        const pull = await gh("GET", api(`pulls/${number}`));
        return { number, url: pull.html_url, state: pull.merged ? "merged" : pull.state === "open" ? "open" : "closed" };
      } catch (err) {
        if (err.status === 404) throw new LevelStoreError("Pull request not found.", 404);
        throw new LevelStoreError(`Couldn't check the pull request: ${err.message}`, 502);
      }
    },

    async publish(input) {
      const level = prepareLevel(input);
      let proposed;
      const release = await openPullRequest({
        title: `Publish level: ${oneLine(level.name)}`,
        body: note(`Publishes “${oneLine(level.name)}” (\`${level.id}\`)${level.author ? ` by ${oneLine(level.author)}` : ""}.`),
        plan(current) {
          proposed = manifestWithLevel(current, level, now);
          return [
            { file: levelFileName(level.id), content: json(level) },
            { file: "manifest.json", content: json(proposed) },
          ];
        },
      });
      return { ...(await readManifest()), release }; // main's list is unchanged until the PR is merged
    },

    async unpublish(id) {
      const entry = manifestWithout(await readManifest(), id).entry; // for the title; also rejects unknown ids early
      const release = await openPullRequest({
        title: `Unpublish level: ${oneLine(entry.name)}`,
        body: note(`Removes “${oneLine(entry.name)}” (\`${entry.id}\`) from the game.`),
        plan(current) {
          const { manifest, entry: found } = manifestWithout(current, id);
          return [
            { file: "manifest.json", content: json(manifest) }, // manifest first, like the local store
            { file: found.file, content: null },
          ];
        },
      });
      return { ...(await readManifest()), release };
    },

    async reorder(ids) {
      const release = await openPullRequest({
        title: "Reorder levels",
        body: note("Changes the order the game plays its levels in."),
        plan: (current) => [{ file: "manifest.json", content: json(manifestInOrder(current, ids)) }],
      });
      return { ...(await readManifest()), release };
    },
  };
}
