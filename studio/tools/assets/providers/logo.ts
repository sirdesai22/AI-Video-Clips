import type { ImageAsset } from "../contract";
import type { Exec } from "./exec";
import { describeFile, unavailable } from "./image";
import { adopt, pathFromOutput } from "./media-use";

export async function makeLogo(
  exec: Exec, cwd: string, env: NodeJS.ProcessEnv, domain: string, id: string,
): Promise<ImageAsset> {
  const base = { kind: "logo", id, description: `${domain} logo`, provider: "logo-cascade" } as const;
  const entity = domain.replace(/^www\./, "");
  const res = await exec(
    "npx",
    ["hyperframes", "media-use", "resolve", "--type", "logo", "--entity", entity, "--intent", `${entity} logo`, "--project", ".", "--json"],
    { cwd, env },
  );
  const source = res.code === 0 ? pathFromOutput(res.stdout) : undefined;
  if (!source) return unavailable(base, `logo lookup failed for ${entity}: ${(res.stderr || res.stdout).trim().slice(0, 200) || "no result"}`);
  try {
    const rel = adopt(cwd, source, "logos", id);
    return {
      ...base, license: "official brand mark, nominative use", credit: "theSVG / GitHub / favicon via media-use",
      status: "ready", file: describeFile(cwd, rel),
    };
  } catch (e) {
    return unavailable(base, `logo for ${entity} is unusable: ${(e as Error).message}`);
  }
}
