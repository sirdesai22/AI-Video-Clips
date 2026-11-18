import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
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

const CELL = { width: 180, height: 300 };

async function svgsOf(dir: string): Promise<{ label: string; svg: string }[]> {
  const order = (name: string) => {
    const [pose, expression] = name.replace(/\.svg$/, "").split("_");
    return POSES.indexOf(pose as (typeof POSES)[number]) * 10 + EXPRESSIONS.indexOf(expression as (typeof EXPRESSIONS)[number]);
  };
  const names = (await readdir(dir)).filter((n) => n.endsWith(".svg")).sort((a, b) => order(a) - order(b));
  return Promise.all(names.map(async (n) => ({ label: n.replace(/\.svg$/, "").replace("_", " · "), svg: await readFile(path.join(dir, n), "utf8") })));
}

function sheetHtml(sections: { id: string; cells: { label: string; svg: string }[] }[]): string {
  const cell = (c: { label: string; svg: string }) =>
    `<figure><img src="data:image/svg+xml;base64,${Buffer.from(c.svg).toString("base64")}"><figcaption>${c.label}</figcaption></figure>`;
  const body = sections.map((s) => `<section><h2>${s.id}</h2><div class="grid">${s.cells.map(cell).join("")}</div></section>`).join("");
  return `<!doctype html><html><head><style>
body{margin:0;padding:16px;background:#f3efe8;font:13px system-ui,sans-serif;color:#2b2533;width:max-content}
h2{margin:8px 0;font-size:16px}
.grid{display:grid;grid-template-columns:repeat(8,${CELL.width}px);gap:8px}
figure{margin:0;background:#fffdf9;border-radius:6px}
img{display:block;width:${CELL.width}px;height:${CELL.height}px}
figcaption{text-align:center;padding:4px 0 6px}
</style></head><body>${body}</body></html>`;
}

export const sheetCommand: Command = async (args, ctx) => {
  const root = path.resolve(ctx.cwd, "assets/characters");
  const all = args.includes("--all");
  const id = args.find((a) => !a.startsWith("--"));
  if (!all && !id) return fail(ctx, "usage: sheet <character-id> | --all");
  let ids: string[];
  let sections: { id: string; cells: { label: string; svg: string }[] }[];
  try {
    ids = all ? (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [id!];
    sections = await Promise.all(ids.map(async (cid) => ({ id: cid, cells: await svgsOf(path.join(root, cid)) })));
  } catch (e) {
    return fail(ctx, `no rendered characters found: ${(e as Error).message}`);
  }
  if (sections.every((s) => s.cells.length === 0)) return fail(ctx, "no SVG variants found; run the character command first");

  const out = path.resolve(ctx.cwd, "assets/_qa", all ? "characters.png" : `${id}.png`);
  await mkdir(path.dirname(out), { recursive: true });
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 800 } });
    await page.setContent(sheetHtml(sections), { waitUntil: "load" });
    await page.screenshot({ path: out, fullPage: true });
  } finally {
    await browser.close();
  }
  const rel = path.relative(ctx.cwd, out).split(path.sep).join("/");
  ctx.log(JSON.stringify({ sheet: rel, characters: ids, cells: sections.reduce((n, s) => n + s.cells.length, 0) }));
  return 0;
};
