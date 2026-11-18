import type { AssetRequest, ImageAsset } from "../contract";
import type { Exec } from "./exec";
import { describeFile, unavailable } from "./image";
import { canServe, KIND_DIR } from "./index";
import { adopt, pathFromOutput, signedIn } from "./media-use";

type Kind = AssetRequest["kind"];

export interface HeygenRequest {
  kind: Kind;
  id: string;
  text: string;
}

const SEARCH_TYPE: Record<Kind, string> = { prop: "image", background: "image", icon: "icon", logo: "logo" };
const ASPECT: Record<Kind, string> = { prop: "1:1", background: "9:16", icon: "1:1", logo: "1:1" };

const NOT_SIGNED_IN = "not signed in to HeyGen";
const AI_OFF = "AI image generation is off";

export async function findAsset(exec: Exec, cwd: string, env: NodeJS.ProcessEnv, req: HeygenRequest): Promise<ImageAsset> {
  const base = { kind: req.kind, id: req.id, description: req.text, provider: "heygen-search" } as const;
  if (!canServe(req.kind, "heygen-search")) throw new Error(`HeyGen search cannot serve kind "${req.kind}"`);
  if (!(await signedIn(exec, cwd, env))) return unavailable(base, NOT_SIGNED_IN);

  const res = await exec(
    "npx",
    ["hyperframes", "media-use", "resolve", "--type", SEARCH_TYPE[req.kind], "--intent", req.text, "--project", ".", "--json"],
    { cwd, env },
  );
  const source = res.code === 0 ? pathFromOutput(res.stdout) : undefined;
  if (!source) return unavailable(base, `no HeyGen match for "${req.text}"`);
  try {
    const rel = adopt(cwd, source, KIND_DIR[req.kind], req.id);
    return { ...base, license: "HeyGen asset library", status: "ready", file: describeFile(cwd, rel) };
  } catch (e) {
    return unavailable(base, (e as Error).message);
  }
}

export async function generateAsset(exec: Exec, cwd: string, env: NodeJS.ProcessEnv, req: HeygenRequest): Promise<ImageAsset> {
  const base = { kind: req.kind, id: req.id, description: req.text, provider: "heygen-generate" } as const;
  if (!canServe(req.kind, "heygen-generate")) throw new Error(`HeyGen generation cannot serve kind "${req.kind}"`);
  if (!(await signedIn(exec, cwd, env))) return unavailable(base, NOT_SIGNED_IN);
  if (env.ASSET_AI !== "1") return unavailable(base, AI_OFF);

  const out = `assets/${KIND_DIR[req.kind]}/${req.id}.png`;
  const res = await exec(
    "npx",
    ["hyperframes", "media-use", "generate", "--type", "image", "--prompt", req.text, "--aspect", ASPECT[req.kind], "--out", out],
    { cwd, env },
  );
  if (res.code !== 0) return unavailable(base, `HeyGen generation failed: ${(res.stderr || res.stdout).trim().slice(0, 200)}`);
  try {
    return { ...base, license: "AI generated (HeyGen)", credit: "HeyGen", status: "ready", file: describeFile(cwd, out) };
  } catch (e) {
    return unavailable(base, `HeyGen generation produced no usable image: ${(e as Error).message}`);
  }
}
