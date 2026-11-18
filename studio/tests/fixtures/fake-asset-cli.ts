import fs from "node:fs";
import path from "node:path";
import type { AssetDeps, CliResult } from "../../worker/asset-job";

const ok = (stdout = "{}"): CliResult => ({ code: 0, stdout, stderr: "" });

export function characterAsset(spec: { id: string; poses: string[]; expressions: string[] }) {
  const file = { path: `assets/characters/${spec.id}/${spec.poses[0]}-${spec.expressions[0]}.svg`, width: 10, height: 10, format: "svg" };
  return {
    kind: "character", id: spec.id, spec, rig: `assets/characters/${spec.id}/rig.json`,
    variants: [{ pose: spec.poses[0], expression: spec.expressions[0], file, anchors: { feet: { x: 5, y: 10 } } }],
  };
}

/** A CLI stand-in that answers `character` with a CharacterAsset built from the spec on disk. */
export function fakeCli(failFor: string[] = []) {
  const calls: { args: string[]; cwd: string }[] = [];
  const runCli: AssetDeps["runCli"] = async (args, cwd) => {
    calls.push({ args, cwd });
    if (args[0] !== "character") return ok();
    const spec = JSON.parse(fs.readFileSync(path.join(cwd, args[1]), "utf8"));
    if (failFor.includes(spec.id)) return { code: 1, stdout: "", stderr: "kit exploded" };
    return ok(JSON.stringify(characterAsset(spec)));
  };
  return { calls, runCli };
}

