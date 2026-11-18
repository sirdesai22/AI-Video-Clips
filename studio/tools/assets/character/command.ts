import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CharacterAssetSchema, CharacterSpecSchema, EXPRESSIONS, POSES, type CharacterAsset, type Command, type CommandContext } from "../contract";
import { poseAnchors, renderVariant } from "./render";
import { CANVAS } from "./svg";

const fail = (ctx: CommandContext, error: string): number => {
  ctx.log(JSON.stringify({ error }));
  return 1;
};

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function readSpec(file: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    return { error: `cannot read ${file}: ${(e as Error).message}` };
  }
  const parsed = CharacterSpecSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "spec"}: ${i.message}`);
    return { error: `invalid character spec: ${issues.join("; ")}` };
  }
  return { spec: parsed.data };
}

export const characterCommand: Command = async (args, ctx) => {
  const specArg = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--out");
  if (!specArg) return fail(ctx, "usage: character <spec.json> [--out assets/characters]");
  const read = await readSpec(path.resolve(ctx.cwd, specArg));
  if (!read.spec) return fail(ctx, read.error);
  const spec = read.spec;
  const dir = path.resolve(ctx.cwd, option(args, "--out") ?? "assets/characters", spec.id);
  const rel = (file: string) => path.relative(ctx.cwd, file).split(path.sep).join("/");
  if (!rel(dir).startsWith("assets/")) return fail(ctx, `--out must be inside assets/, got ${rel(dir)}`);

  await mkdir(dir, { recursive: true });
  const poses = POSES.filter((p) => spec.poses.includes(p));
  const expressions = EXPRESSIONS.filter((e) => spec.expressions.includes(e));
  const variants: CharacterAsset["variants"] = [];
  for (const pose of poses) {
    for (const expression of expressions) {
      const { svg, anchors } = renderVariant(spec, pose, expression);
      const file = path.join(dir, `${pose}_${expression}.svg`);
      await writeFile(file, svg);
      variants.push({ pose, expression, anchors, file: { path: rel(file), width: CANVAS.width, height: CANVAS.height, format: "svg" } });
    }
  }
  const rigFile = path.join(dir, "rig.json");
  const rig = { canvas: CANVAS, poses: Object.fromEntries(poses.map((p) => [p, poseAnchors(spec, p)])) };
  await writeFile(rigFile, JSON.stringify(rig, null, 2) + "\n");

  const asset = CharacterAssetSchema.parse({ kind: "character", id: spec.id, spec, rig: rel(rigFile), variants });
  ctx.log(JSON.stringify(asset));
  return 0;
};

export { sheetCommand } from "./sheet";
