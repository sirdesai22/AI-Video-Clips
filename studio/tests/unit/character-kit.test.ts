import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AGES, BEARDS, BOTTOMS, BUILDS, CharacterAssetSchema, CharacterSpecSchema, EXPRESSIONS, HAIR_STYLES, POSES, PRESENTATIONS, SHOES, TOPS,
  type CharacterSpec, type CommandContext,
} from "../../tools/assets/contract";
import { characterCommand } from "../../tools/assets/character/command";
import { renderVariant } from "../../tools/assets/character/render";

const base: CharacterSpec = {
  id: "sam",
  role: "founder",
  age: "adult",
  build: "average",
  presentation: "masculine",
  skin: "#e0ac8a",
  hair: { style: "short", color: "#3b2a20" },
  beard: "full",
  glasses: true,
  outfit: { top: "hoodie", bottom: "jeans", shoes: "sneakers", topColor: "#3f6e8c", bottomColor: "#2f4a6b", shoeColor: "#e8e4dc" },
  poses: [...POSES],
  expressions: [...EXPRESSIONS],
};

const withoutPresentation = (): Record<string, unknown> => {
  const spec: Record<string, unknown> = { ...base };
  delete spec.presentation;
  return spec;
};

const GROUPS = ["character", "head", "hair", "eyes", "mouth", "torso", "arm-l", "arm-r", "arm-l-upper", "arm-l-lower", "arm-r-upper", "arm-r-lower", "leg-l", "leg-r"];
const ANCHORS = ["neck", "shoulder-l", "shoulder-r", "elbow-l", "elbow-r", "hip-l", "hip-r", "feet", "head-top"];

/** Every opened tag is closed in order, and the document is one <svg> root. */
function wellFormed(svg: string): boolean {
  const stack: string[] = [];
  for (const [, close, name, selfClose] of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
    if (selfClose) continue;
    if (!close) stack.push(name);
    else if (stack.pop() !== name) return false;
  }
  return stack.length === 0 && svg.trimStart().startsWith("<svg") && svg.trimEnd().endsWith("</svg>");
}

const pick = <T>(list: readonly T[], i: number): T => list[i % list.length];

function context(cwd: string) {
  const lines: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
    lines.push(String(chunk).trim());
    return true;
  });
  const ctx: CommandContext = { cwd, env: process.env, log: () => {} };
  return { lines, ctx };
}

describe("character kit", () => {
  afterEach(() => vi.restoreAllMocks());

  it("renders every pose and expression for every age and build as well-formed SVG with the named groups", () => {
    let n = 0;
    for (const age of AGES) {
      for (const build of BUILDS) {
        const spec: CharacterSpec = {
          ...base, age, build,
          hair: { style: pick(HAIR_STYLES, n), color: "#2a1b14" },
          beard: pick(BEARDS, n),
          glasses: n % 2 === 0,
          outfit: { ...base.outfit, top: pick(TOPS, n), bottom: pick(BOTTOMS, n), shoes: pick(SHOES, n) },
        };
        n++;
        for (const pose of POSES) {
          for (const expression of EXPRESSIONS) {
            const { svg } = renderVariant(spec, pose, expression);
            const where = `${age}/${build}/${pose}/${expression}`;
            expect(wellFormed(svg), where).toBe(true);
            expect(svg, where).toContain('viewBox="0 0 600 1000"');
            expect(svg, where).not.toMatch(/NaN|undefined|Infinity/);
            for (const id of GROUPS) expect(svg, `${where} #${id}`).toContain(`id="${id}"`);
          }
        }
      }
    }
  });

  it("puts every rig anchor inside the canvas", () => {
    for (const age of AGES) {
      for (const pose of POSES) {
        const { anchors } = renderVariant({ ...base, age }, pose, "neutral");
        for (const name of ANCHORS) {
          const p = anchors[name];
          expect(p, `${age}/${pose} ${name}`).toBeDefined();
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(600);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeLessThanOrEqual(1000);
        }
      }
    }
  });

  it("stands every pose on the same baseline so variants swap in place", () => {
    for (const pose of POSES) expect(renderVariant(base, pose, "smile").anchors.feet).toEqual({ x: 300, y: 960 });
  });

  it("is deterministic", () => {
    for (const pose of POSES) expect(renderVariant(base, pose, "smile").svg).toBe(renderVariant(base, pose, "smile").svg);
  });

  it("defaults presentation to neutral, so a spec written before the field still validates and renders as before", () => {
    const parsed = CharacterSpecSchema.parse(withoutPresentation());
    expect(parsed.presentation).toBe("neutral");
    expect(renderVariant(parsed, "stand", "smile").svg).toBe(renderVariant({ ...base, presentation: "neutral" }, "stand", "smile").svg);
  });

  it("accepts every presentation and rejects anything else", () => {
    for (const presentation of ["feminine", "masculine", "neutral"]) expect(CharacterSpecSchema.safeParse({ ...base, presentation }).success).toBe(true);
    for (const presentation of ["female", "male", "", 1]) expect(CharacterSpecSchema.safeParse({ ...base, presentation }).success, String(presentation)).toBe(false);
  });

  it("draws each presentation differently on the same canvas and joints, for every age and pose", () => {
    const spec: CharacterSpec = { ...base, beard: "none", glasses: false };
    for (const age of AGES) {
      for (const pose of POSES) {
        const [first, ...rest] = PRESENTATIONS.map((presentation) => renderVariant({ ...spec, age, presentation }, pose, "neutral"));
        const svgs = new Set([first, ...rest].map((r) => r.svg));
        expect(svgs.size, `${age}/${pose}`).toBe(PRESENTATIONS.length);
        for (const r of rest) {
          expect(r.anchors, `${age}/${pose}`).toEqual(first.anchors);
          expect(r.svg.slice(0, r.svg.indexOf(">") + 1)).toBe(first.svg.slice(0, first.svg.indexOf(">") + 1));
        }
      }
    }
  });

  it("rejects an invalid spec with a readable error", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "kit-"));
    await writeFile(path.join(cwd, "bad.json"), JSON.stringify({ ...base, age: "toddler", skin: "pink" }));
    const { lines, ctx } = context(cwd);
    expect(await characterCommand(["bad.json"], ctx)).toBe(1);
    const { error } = JSON.parse(lines.at(-1)!);
    expect(error).toMatch(/age/);
    expect(error).toMatch(/skin/);
  });

  it("renders a spec file that has no presentation field", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "kit-"));
    await writeFile(path.join(cwd, "old.json"), JSON.stringify({ ...withoutPresentation(), poses: ["stand"], expressions: ["neutral"] }));
    const { lines, ctx } = context(cwd);
    expect(await characterCommand(["old.json"], ctx)).toBe(0);
    expect(CharacterAssetSchema.parse(JSON.parse(lines.at(-1)!)).spec.presentation).toBe("neutral");
  });

  it("writes the files it reports and prints a valid CharacterAsset", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "kit-"));
    await writeFile(path.join(cwd, "sam.json"), JSON.stringify({ ...base, poses: ["stand", "sit"], expressions: ["smile", "worried"] }));
    const { lines, ctx } = context(cwd);
    expect(await characterCommand(["sam.json"], ctx)).toBe(0);
    const asset = CharacterAssetSchema.parse(JSON.parse(lines.at(-1)!));
    expect(asset.variants.map((v) => `${v.pose}_${v.expression}`)).toEqual(["stand_smile", "stand_worried", "sit_smile", "sit_worried"]);
    for (const v of asset.variants) {
      expect(v.file.path).toBe(`assets/characters/sam/${v.pose}_${v.expression}.svg`);
      expect(wellFormed(await readFile(path.join(cwd, v.file.path), "utf8"))).toBe(true);
      for (const name of ANCHORS) expect(v.anchors[name]).toBeDefined();
    }
    const rig = JSON.parse(await readFile(path.join(cwd, asset.rig), "utf8"));
    expect(rig.poses.sit.neck).toEqual(asset.variants[2].anchors.neck);
  });
});
