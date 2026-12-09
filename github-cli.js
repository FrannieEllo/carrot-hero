// Node-only: talks to GitHub through the `gh` CLI the developer is already logged in with,
// so no token is ever stored in this project. Arguments go straight to the process (no shell).
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export class GithubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// Returns gh(method, path, body?) -> parsed JSON (or null when the response is empty).
export function createGhRunner(spawnFn = spawn) {
  return function gh(method, path, body) {
    return new Promise((resolve, reject) => {
      const args = ["api", "-X", method, path, ...(body === undefined ? [] : ["--input", "-"])];
      const child = spawnFn("gh", args, { stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      let err = "";
      child.stdout.on("data", (chunk) => (out += chunk));
      child.stderr.on("data", (chunk) => (err += chunk));
      child.on("error", (e) => reject(new GithubError(`Couldn't run the gh CLI: ${e.message}`)));
      child.on("close", (code) => {
        if (code !== 0) {
          const status = Number(/HTTP (\d{3})/.exec(err + out)?.[1]) || undefined;
          return reject(new GithubError((err || out).trim() || `gh exited with ${code}`, status));
        }
        try {
          resolve(out.trim() ? JSON.parse(out) : null);
        } catch {
          reject(new GithubError("GitHub returned something that isn't JSON."));
        }
      });
      if (body !== undefined) child.stdin.end(JSON.stringify(body));
      else child.stdin.end();
    });
  };
}

// "https://github.com/Owner/repo.git" or "git@github.com:Owner/repo.git" -> "Owner/repo"
export function parseRepo(remoteUrl) {
  const match = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(String(remoteUrl).trim());
  return match ? match[1] : null;
}

export async function detectRepo(cwd, exec = run) {
  try {
    const { stdout } = await exec("git", ["remote", "get-url", "origin"], { cwd });
    return parseRepo(stdout);
  } catch {
    return null;
  }
}

export async function isGhLoggedIn(exec = run) {
  try {
    await exec("gh", ["auth", "status"]);
    return true;
  } catch {
    return false;
  }
}
