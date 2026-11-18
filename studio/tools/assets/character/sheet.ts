import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { EXPRESSIONS, POSES, type Command, type CommandContext } from "../contract";
import { CANVAS, num, type Pt } from "./svg";

type Pose = (typeof POSES)[number];
type Expression = (typeof EXPRESSIONS)[number];
type Anchors = Record<string, Pt>;

interface Variant { pose: Pose; expression: Expression; svg: string; anchors: Anchors }
interface Box { x: number; y: number; w: number; h: number }
interface Cell { label: string; svg: string; box: Box }

export const ZOOMS = ["full", "head", "hands"] as const;
type Zoom = (typeof ZOOMS)[number];

const headSize = (a: Anchors) => a.neck.y - a["head-top"].y;

/** One crop for every pose of a character, so the figure keeps its place and scale from cell to cell. */
function figureBox(variants: Variant[]): Box {
  const pts = variants.flatMap((v) => Object.values(v.anchors));
  const head = headSize(variants[0].anchors);
  const x0 = Math.min(...pts.map((p) => p.x)) - head * 0.9;
  const x1 = Math.max(...pts.map((p) => p.x)) + head * 0.9;
  const y0 = Math.min(...pts.map((p) => p.y)) - head * 0.5;
  return { x: x0, y: y0, w: x1 - x0, h: CANVAS.baseline + 12 - y0 };
}

function square(c: Pt, size: number): Box {
  return { x: c.x - size / 2, y: c.y - size / 2, w: size, h: size };
}

/** A hand extends past the wrist along the forearm, so the crop centre moves that way. */
function handBox(a: Anchors, side: "l" | "r"): Box {
  const wrist = a[`wrist-${side}`];
  const elbow = a[`elbow-${side}`];
  const len = Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y) || 1;
  const head = headSize(a);
  const reach = head * 0.32;
  return square({ x: wrist.x + ((wrist.x - elbow.x) / len) * reach, y: wrist.y + ((wrist.y - elbow.y) / len) * reach }, head * 1.25);
}

const label = (v: Variant) => `${v.pose} · ${v.expression}`;

const ZOOM_TABLE: Record<Zoom, { px: number; cells: (variants: Variant[]) => Cell[] }> = {
  full: {
    px: 360,
    cells: (vs) => {
      const box = figureBox(vs);
      return vs.map((v) => ({ label: label(v), svg: v.svg, box }));
    },
  },
  head: {
    px: 300,
    cells: (vs) => vs.map((v) => {
      const top = v.anchors["head-top"];
      const head = headSize(v.anchors);
      return { label: label(v), svg: v.svg, box: square({ x: (top.x + v.anchors.neck.x) / 2, y: top.y + head * 0.5 }, head * 1.75) };
    }),
  },
  hands: {
    px: 220,
    cells: (vs) => vs.flatMap((v) => (["l", "r"] as const).map((side) =>
      ({ label: `${label(v)} · ${side === "l" ? "left" : "right"}`, svg: v.svg, box: handBox(v.anchors, side) }))),
  },
};

const fail = (ctx: CommandContext, error: string): number => {
  ctx.log(JSON.stringify({ error }));
  return 1;
};

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const list = <T extends string>(value: string | undefined, all: readonly T[]): T[] =>
  value ? all.filter((x) => value.split(",").includes(x)) : [...all];

async function loadVariants(dir: string, poses: Pose[], expressions: Expression[]): Promise<Variant[]> {
  const rig = JSON.parse(await readFile(path.join(dir, "rig.json"), "utf8")) as { poses: Record<string, Anchors> };
  const names = new Set(await readdir(dir));
  const wanted = poses.flatMap((pose) => expressions.map((expression) => ({ pose, expression })))
    .filter((v) => names.has(`${v.pose}_${v.expression}.svg`) && rig.poses[v.pose]);
  return Promise.all(wanted.map(async (v) => ({
    ...v,
    anchors: rig.poses[v.pose],
    svg: await readFile(path.join(dir, `${v.pose}_${v.expression}.svg`), "utf8"),
  })));
}

function cellHtml(c: Cell, px: number): string {
  const scale = px / Math.max(c.box.w, c.box.h);
  const [w, h] = [c.box.w * scale, c.box.h * scale];
  const svg = c.svg.replace(/viewBox="[^"]*" width="[^"]*" height="[^"]*"/,
    `viewBox="${num(c.box.x)} ${num(c.box.y)} ${num(c.box.w)} ${num(c.box.h)}" width="${num(w)}" height="${num(h)}"`);
  return `<figure><img style="width:${num(w)}px;height:${num(h)}px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}"><figcaption>${c.label}</figcaption></figure>`;
}

function sheetHtml(sections: { id: string; cells: Cell[] }[], zoom: Zoom): string {
  const { px } = ZOOM_TABLE[zoom];
  const body = sections.map((s) => `<section><h2>${s.id}</h2><div class="grid">${s.cells.map((c) => cellHtml(c, px)).join("")}</div></section>`).join("");
  const columns = zoom === "full" ? POSES.length : zoom === "head" ? EXPRESSIONS.length : 6;
  return `<!doctype html><html><head><style>
body{margin:0;padding:16px;background:#f3efe8;font:14px system-ui,sans-serif;color:#2b2533;width:max-content}
h2{margin:8px 0;font-size:18px}
.grid{display:grid;grid-template-columns:repeat(${columns},auto);gap:8px;align-items:end}
figure{margin:0;background:#fffdf9;border-radius:6px;overflow:hidden}
img{display:block}
figcaption{text-align:center;padding:4px 0 6px}
</style></head><body>${body}</body></html>`;
}

const USAGE = "usage: sheet <character-id> | --all [--zoom full|head|hands] [--pose a,b] [--expression a,b]";

export const sheetCommand: Command = async (args, ctx) => {
  const values = new Set(["--zoom", "--pose", "--expression"].map((o) => option(args, o)));
  const all = args.includes("--all");
  const id = args.find((a) => !a.startsWith("--") && !values.has(a));
  const zoom = (option(args, "--zoom") ?? "full") as Zoom;
  if ((!all && !id) || !ZOOMS.includes(zoom)) return fail(ctx, USAGE);
  const poses = list(option(args, "--pose"), POSES);
  const expressions = list(option(args, "--expression"), EXPRESSIONS);

  const root = path.resolve(ctx.cwd, "assets/characters");
  let ids: string[];
  let sections: { id: string; cells: Cell[] }[];
  try {
    ids = all ? (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [id!];
    sections = await Promise.all(ids.map(async (cid) => {
      const variants = await loadVariants(path.join(root, cid), poses, expressions);
      return { id: cid, cells: variants.length ? ZOOM_TABLE[zoom].cells(variants) : [] };
    }));
  } catch (e) {
    return fail(ctx, `no rendered characters found: ${(e as Error).message}`);
  }
  if (sections.every((s) => s.cells.length === 0)) return fail(ctx, "no SVG variants found; run the character command first");

  const name = `${all ? "characters" : id}${zoom === "full" ? "" : `-${zoom}`}.png`;
  const out = path.resolve(ctx.cwd, "assets/_qa", name);
  await mkdir(path.dirname(out), { recursive: true });
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.setContent(sheetHtml(sections, zoom), { waitUntil: "load" });
    await page.screenshot({ path: out, fullPage: true });
  } finally {
    await browser.close();
  }
  const rel = path.relative(ctx.cwd, out).split(path.sep).join("/");
  ctx.log(JSON.stringify({ sheet: rel, characters: ids, zoom, cells: sections.reduce((n, s) => n + s.cells.length, 0) }));
  return 0;
};
