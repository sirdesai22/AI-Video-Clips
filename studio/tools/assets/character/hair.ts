import type { CharacterSpec } from "../contract";
import { mix } from "./color";
import type { Ctx } from "./ctx";
import { cranium, crownArc, twoTone } from "./head";
import { clipped, d, fill, group, line, pt, spline, type Pt } from "./svg";

type HairStyle = CharacterSpec["hair"]["style"];

/** Fractions of the head half-width (x) and head height (y), listed from the viewer's left temple to the right. */
type Line = [number, number][];

interface HairShape {
  /** Volume above the skull and the height where the cap meets the hairline at the sides, in heads. */
  vol: number;
  side: number;
  hairline: Line;
  wobble?: { amp: number; lobes: number };
  /** Hair behind the head and shoulders, as a closed outline in the same units. */
  back?: Line;
  /** Strand or curl lines drawn in the shade tone, as open polylines. */
  strands?: Line[];
  part?: [number, number];
  /** Buzzed hair shows the scalp through it. */
  sparse?: boolean;
}

const HAIR_TABLE: Record<HairStyle, HairShape | null> = {
  bald: null,
  buzz: {
    vol: 0.012, side: 0.47, sparse: true,
    hairline: [[-0.98, 0.47], [-0.9, 0.3], [-0.6, 0.24], [0, 0.22], [0.6, 0.24], [0.9, 0.3], [0.98, 0.47]],
  },
  short: {
    vol: 0.05, side: 0.5,
    hairline: [[-1, 0.5], [-0.93, 0.36], [-0.8, 0.28], [-0.4, 0.24], [0.15, 0.25], [0.6, 0.21], [0.88, 0.27], [0.95, 0.36], [1, 0.5]],
    strands: [[[-0.3, 0.08], [0.1, 0.12], [0.45, 0.2]], [[0.2, 0.05], [0.55, 0.11], [0.75, 0.19]]],
  },
  "side-part": {
    vol: 0.08, side: 0.48,
    hairline: [[-1, 0.48], [-0.93, 0.34], [-0.62, 0.24], [-0.42, 0.17], [-0.1, 0.27], [0.4, 0.29], [0.82, 0.26], [0.96, 0.35], [1, 0.48]],
    strands: [[[-0.38, 0.05], [0, 0.12], [0.5, 0.2], [0.8, 0.24]], [[-0.2, 0.17], [0.3, 0.22], [0.7, 0.2]]],
    part: [-0.42, 0.17],
  },
  curly: {
    vol: 0.11, side: 0.58, wobble: { amp: 0.045, lobes: 11 },
    hairline: [[-1.02, 0.58], [-0.96, 0.4], [-0.82, 0.3], [-0.6, 0.27], [-0.42, 0.3], [-0.2, 0.26], [0, 0.29], [0.2, 0.25], [0.42, 0.3], [0.6, 0.26], [0.82, 0.3], [0.96, 0.4], [1.02, 0.58]],
    back: [[-1.25, 0.45], [-1.2, 0.72], [-0.95, 0.8], [0.95, 0.8], [1.2, 0.72], [1.25, 0.45]],
    strands: [[[-0.6, 0.1], [-0.45, 0.06], [-0.35, 0.13]], [[0.05, 0.02], [0.2, -0.02], [0.3, 0.06]], [[0.55, 0.14], [0.72, 0.12], [0.78, 0.21]], [[-0.9, 0.35], [-1.02, 0.3], [-1.08, 0.4]]],
  },
  afro: {
    vol: 0.3, side: 0.68, wobble: { amp: 0.018, lobes: 17 },
    hairline: [[-1.12, 0.68], [-1.02, 0.5], [-0.92, 0.33], [-0.55, 0.25], [0, 0.24], [0.55, 0.25], [0.92, 0.33], [1.02, 0.5], [1.12, 0.68]],
    strands: [[[-1.1, 0.0], [-0.9, -0.15], [-0.7, -0.18]], [[0.3, -0.24], [0.55, -0.2], [0.75, -0.12]], [[1.2, 0.2], [1.3, 0.35], [1.28, 0.5]]],
  },
  long: {
    vol: 0.06, side: 0.82,
    hairline: [[-1.02, 0.82], [-0.97, 0.55], [-0.82, 0.3], [-0.45, 0.2], [-0.04, 0.12], [0.45, 0.2], [0.82, 0.3], [0.97, 0.55], [1.02, 0.82]],
    back: [[-1.16, 0.45], [-1.28, 1.1], [-1.36, 1.6], [-1.12, 1.88], [-0.6, 1.8], [0.6, 1.8], [1.12, 1.88], [1.36, 1.6], [1.28, 1.1], [1.16, 0.45]],
    strands: [[[-0.05, 0.13], [-0.4, 0.08], [-0.85, 0.2]], [[0.05, 0.13], [0.45, 0.1], [0.88, 0.25]], [[-1.0, 0.6], [-1.08, 0.95], [-1.15, 1.35]], [[1.0, 0.6], [1.1, 0.95], [1.18, 1.4]]],
  },
  ponytail: {
    vol: 0.035, side: 0.5,
    hairline: [[-1, 0.5], [-0.94, 0.35], [-0.72, 0.24], [-0.3, 0.2], [0, 0.22], [0.3, 0.2], [0.72, 0.24], [0.94, 0.35], [1, 0.5]],
    back: [[-0.85, 0.1], [-1.2, 0.12], [-1.42, 0.3], [-1.5, 0.62], [-1.42, 0.98], [-1.26, 1.22], [-1.24, 0.95], [-1.22, 0.62], [-1.08, 0.36], [-0.88, 0.3]],
    strands: [[[-0.1, 0.0], [-0.4, 0.06], [-0.75, 0.15]], [[0.15, 0.02], [0.4, 0.08], [0.7, 0.2]]],
  },
};

const at = (ctx: Ctx, l: Line): Pt[] => {
  const { w, H } = cranium(ctx);
  return l.map(([x, y]) => pt(x * w, y * H));
};

const open = (pts: Pt[]): string =>
  pts.map((p, i) => (i === 0 ? d`M${p.x} ${p.y}` : d`Q${(pts[i - 1].x + p.x) / 2} ${(pts[i - 1].y + p.y) / 2} ${p.x} ${p.y}`)).join("");

function capPath(ctx: Ctx, h: HairShape): string {
  const { H } = cranium(ctx);
  const wob = h.wobble;
  const arc = crownArc(ctx, h.vol * H, h.side * H, wob ? wob.lobes * 3 : 16, wob ? (a) => wob.amp * H * Math.abs(Math.sin((a * wob.lobes) / 2)) : undefined);
  return spline([...arc, ...at(ctx, h.hairline).slice(1, -1)]);
}

/** The bald style still keeps the hair low at the sides and back, which reads older and less like a bare egg. */
function baldSides(ctx: Ctx): string {
  const { w, H } = cranium(ctx);
  return ([-1, 1] as const).map((s) => fill(spline([
    pt(s * w * 0.98, H * 0.3), pt(s * w * 1.05, H * 0.42), pt(s * w * 1.0, H * 0.56), pt(s * w * 0.9, H * 0.5), pt(s * w * 0.92, H * 0.36),
  ]), ctx.hair.shade)).join("");
}

export interface HairLayers { back: string; front: string }

export function hair(ctx: Ctx): HairLayers {
  const h = HAIR_TABLE[ctx.spec.hair.style];
  const { w, H } = cranium(ctx);
  const t = ctx.hair;
  if (!h) {
    const shine = fill(d`M${-w * 0.55} ${H * 0.2}Q${-w * 0.4} ${H * 0.05} ${-w * 0.05} ${H * 0.04}Q${-w * 0.35} ${H * 0.1} ${-w * 0.55} ${H * 0.2}Z`, ctx.skin.light, { opacity: "0.8" });
    return { back: "", front: group("hair", [baldSides(ctx), shine]) };
  }
  const cap = capPath(ctx, h);
  const back = h.back ? twoTone(ctx, spline(at(ctx, h.back)), { ...t, base: t.shade, shade: t.deep }, -w * 0.25, 0) : "";
  const tie = ctx.spec.hair.style === "ponytail"
    ? fill(spline(at(ctx, [[-1.0, 0.1], [-1.12, 0.1], [-1.16, 0.32], [-1.04, 0.33]])), mix(ctx.top.base, "#d94f5c", 0.5))
    : "";
  const strands = (h.strands ?? []).map((s) => line(open(at(ctx, s)), t.shade, H * 0.014, { opacity: "0.9" }));
  const highlight = line(open(crownArc(ctx, h.vol * H - H * 0.035, H * 0.3, 10).slice(6, 10)), t.light, H * 0.03, { opacity: "0.75" });
  const part = h.part ? line(d`M${h.part[0] * w} ${h.part[1] * H}Q${h.part[0] * w * 1.05} ${H * 0.06} ${h.part[0] * w * 0.8} ${-h.vol * H * 0.6}`, t.deep, H * 0.012) : "";
  const body = h.sparse
    ? [fill(cap, mix(t.base, ctx.skin.base, 0.25)), clipped(ctx.uid, cap, [fill(d`M${w * 0.35} ${-H}L${w * 2} ${-H}L${w * 2} ${H}L${w * 0.55} ${H}Z`, mix(t.shade, ctx.skin.shade, 0.25))])]
    : [twoTone(ctx, cap, t, -w * 0.18, -H * 0.04), clipped(ctx.uid, cap, [...strands, highlight]), part];
  return { back: back + tie, front: group("hair", body) };
}
