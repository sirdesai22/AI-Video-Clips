import fs from "node:fs";
import path from "node:path";
import type { Exec } from "./exec";
import { formatOf } from "./image";

/** `media-use resolve` prints either JSON or `resolved <id> → <path> (...)`. */
export function pathFromOutput(stdout: string): string | undefined {
  try {
    const parsed = JSON.parse(stdout);
    if (typeof parsed?.path === "string") return parsed.path;
  } catch {
    // not JSON, fall through to the one-line form
  }
  return /(?:→|->)\s*(\S+)/.exec(stdout)?.[1];
}

export async function signedIn(exec: Exec, cwd: string, env: NodeJS.ProcessEnv) {
  return (await exec("npx", ["hyperframes", "auth", "status"], { cwd, env })).code === 0;
}

/** Copies a media-use result into `assets/<dir>/<id>.<ext>` and returns the project-relative path. */
export function adopt(cwd: string, source: string, dir: string, id: string): string {
  const abs = path.resolve(cwd, source);
  if (!abs.startsWith(path.resolve(cwd, ".media") + path.sep)) {
    throw new Error(`media-use matched an existing project file (${source}) instead of fetching one`);
  }
  if (!fs.existsSync(abs) || fs.statSync(abs).size === 0) throw new Error(`media-use returned no file at ${source}`);
  const ext = path.extname(abs).toLowerCase();
  if (!formatOf(abs)) throw new Error(`unsupported image format: ${source}`);
  const rel = `assets/${dir}/${id}${ext === ".jpeg" ? ".jpg" : ext}`;
  fs.mkdirSync(path.join(cwd, "assets", dir), { recursive: true });
  fs.copyFileSync(abs, path.join(cwd, rel));
  return rel;
}
