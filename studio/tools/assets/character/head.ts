import { mix, type Tones } from "./color";
import type { Ctx } from "./ctx";
import type { Expression } from "./poses";
import { circle, clipped, d, ellipse, fill, group, line, pt, spline, type Pt } from "./svg";

const INK = "#1d1626";
const WHITE = "#ffffff";

const mirror = (pts: Pt[]): Pt[] => pts.map((p) => pt(-p.x, p.y)).reverse();

/** Half-width of the cranium ellipse and its centre, shared by the skull, the hair and the glasses. */
export function cranium(ctx: Ctx) {
  const { H, headHalf: w } = ctx.P;
  return { w, H, cy: H * 0.46, ry: H * 0.46 };
}

/** Points on the cranium ellipse grown by `vol`, from the right side at height `yEnd`, over the top, to the left side. */
export function crownArc(ctx: Ctx, vol: number, yEnd: number, n = 14, wobble?: (a: number) => number): Pt[] {
  const { w, cy, ry } = cranium(ctx);
  const rx = w + vol;
  const ryv = ry + vol;
  const end = Math.acos(Math.max(-1, Math.min(1, (cy - yEnd) / ryv)));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = end - (2 * end * i) / n;
    const grow = wobble ? wobble(a) : 0;
    out.push(pt((rx + grow) * Math.sin(a), cy - (ryv + grow) * Math.cos(a)));
  }
  return out;
}

export function skullPath(ctx: Ctx): string {
  const { H, headHalf: w, face } = ctx.P;
  const [j0, j1, j2] = face.jaw;
  const right = [...crownArc(ctx, 0, H * 0.46, 8).slice(0, 4).reverse(), pt(w * j0, H * 0.72), pt(w * j1, H * 0.87), pt(w * j2, H * 0.97)];
  const sideToChin = right.filter((p) => p.x > 0.5);
  return spline([pt(0, 0), ...sideToChin, pt(0, H), ...mirror(sideToChin)]);
}

/** Fills a shape in its shade tone, then covers all but the edge away from the light with the base tone. */
export function twoTone(ctx: Ctx, shape: string, t: Tones, dx: number, dy: number): string {
  return clipped(ctx.uid, shape, [fill(shape, t.shade), fill(shape, t.base, { transform: `translate(${dx} ${dy})` })]);
}

function ear(ctx: Ctx, s: 1 | -1): string {
  const { H, headHalf: w } = ctx.P;
  const x0 = s * w * 0.9;
  const outer = spline([
    pt(x0, H * 0.42), pt(x0 + s * w * 0.2, H * 0.4), pt(x0 + s * w * 0.27, H * 0.5),
    pt(x0 + s * w * 0.18, H * 0.64), pt(x0 + s * w * 0.04, H * 0.7), pt(x0 - s * w * 0.05, H * 0.6),
  ]);
  const inner = d`M${x0 + s * w * 0.08} ${H * 0.46}Q${x0 + s * w * 0.2} ${H * 0.45} ${x0 + s * w * 0.17} ${H * 0.55}Q${x0 + s * w * 0.13} ${H * 0.62} ${x0 + s * w * 0.06} ${H * 0.62}`;
  return fill(outer, s > 0 ? ctx.skin.shade : ctx.skin.base) + line(inner, ctx.skin.deep, H * 0.014, { opacity: "0.55" });
}

function eye(ctx: Ctx, s: 1 | -1, ex: Expression["eye"]): string {
  const { H, headHalf: w, face } = ctx.P;
  const k = face.eyeScale;
  const cx = s * w * 0.43;
  const cy = H * face.eyeY;
  const hw = H * 0.062 * k;
  const eh = H * 0.032 * k * ex.open;
  const lo = H * 0.032 * k * ex.lower;
  const X = (x: number) => cx + s * x;
  const white = d`M${X(-hw)} ${cy}C${X(-hw * 0.45)} ${cy - eh * 1.35} ${X(hw * 0.5)} ${cy - eh * 1.4} ${X(hw)} ${cy - eh * 0.25}C${X(hw * 0.5)} ${cy + lo * 0.95} ${X(-hw * 0.45)} ${cy + lo * 0.95} ${X(-hw)} ${cy}Z`;
  const ir = H * 0.036 * k * ex.iris;
  const ic = pt(cx - s * hw * 0.06, cy - eh * 0.05);
  const irisColor = mix(ctx.hair.deep, "#3b2a22", 0.6);
  const lid = d`M${X(-hw * 1.02)} ${cy + H * 0.002}C${X(-hw * 0.45)} ${cy - eh * 1.38} ${X(hw * 0.5)} ${cy - eh * 1.43} ${X(hw * 1.12)} ${cy - eh * 0.4}`;
  const crease = d`M${X(-hw * 0.6)} ${cy - eh * 1.25 - H * 0.02}Q${X(hw * 0.2)} ${cy - eh * 1.75 - H * 0.02} ${X(hw * 0.95)} ${cy - eh * 0.9 - H * 0.012}`;
  const lower = d`M${X(-hw * 0.5)} ${cy + lo * 0.8}Q${X(hw * 0.1)} ${cy + lo * 1.05} ${X(hw * 0.7)} ${cy + lo * 0.55}`;
  return [
    fill(white, mix(WHITE, ctx.skin.base, 0.1)),
    clipped(ctx.uid, white, [
      fill(d`M${X(-hw * 1.2)} ${cy - eh * 2}L${X(hw * 1.2)} ${cy - eh * 2}L${X(hw * 1.2)} ${cy - eh * 0.6}Q${cx} ${cy - eh * 0.2} ${X(-hw * 1.2)} ${cy - eh * 0.6}Z`, mix(WHITE, ctx.skin.shade, 0.35)),
      circle(ic, ir, irisColor),
      circle(ic, ir * 0.62, mix(irisColor, INK, 0.45)),
      circle(ic, ir * 0.42, INK),
      circle(pt(ic.x - ir * 0.35, ic.y - ir * 0.38), ir * 0.24, WHITE),
    ]),
    line(lid, mix(ctx.skin.deep, INK, 0.7), H * 0.016 * (1 + face.lashes * 0.4)),
    lashes(ctx, X, cy, hw, eh),
    line(crease, ctx.skin.shade, H * 0.008),
    line(lower, ctx.skin.shade, H * 0.007, { opacity: "0.8" }),
  ].join("");
}

/** A tapered wing off the outer end of the upper lid, the flat-illustration shorthand for lashes. */
function lashes(ctx: Ctx, X: (x: number) => number, cy: number, hw: number, eh: number): string {
  const { H, face } = ctx.P;
  if (face.lashes <= 0) return "";
  const len = H * 0.032 * face.lashes;
  const wing = d`M${X(hw * 0.55)} ${cy - eh * 1.25}Q${X(hw * 1.0)} ${cy - eh * 0.85} ${X(hw + len)} ${cy - eh * 0.5 - len * 0.6}Q${X(hw * 1.08)} ${cy - eh * 0.1} ${X(hw * 0.9)} ${cy - eh * 0.2}Z`;
  return fill(wing, mix(ctx.skin.deep, INK, 0.8));
}

function brow(ctx: Ctx, s: 1 | -1, b: Expression["brow"]): string {
  const { H, headHalf: w, face } = ctx.P;
  const k = face.eyeScale;
  const cx = s * w * 0.43;
  const base = H * face.eyeY - H * 0.085 * k + H * face.browDrop;
  const X = (x: number) => cx + s * x;
  const hw = H * 0.062 * k;
  const inner = pt(X(-hw * 1.05), base + b.inner * H);
  const peak = pt(X(hw * 0.25), base - (b.arch + face.browArch) * H + ((b.inner + b.outer) / 2) * H * 0.6);
  const outer = pt(X(hw * 1.25), base + b.outer * H + H * 0.018);
  const th = H * 0.024 * (ctx.spec.age === "child" ? 0.8 : 1) * face.browWeight;
  const shape = spline([
    inner, pt(inner.x, inner.y - th), pt(peak.x, peak.y - th * 0.65), pt(outer.x, outer.y - th * 0.15),
    outer, pt(peak.x, peak.y + th * 0.3), pt(inner.x + s * hw * 0.2, inner.y + th * 0.05),
  ]);
  return fill(shape, ctx.spec.hair.style === "bald" ? ctx.hair.shade : ctx.hair.deep);
}

function nose(ctx: Ctx): string {
  const { H, face } = ctx.P;
  const k = face.noseScale * H;
  const y = H * face.noseY;
  const side = fill(d`M${0.012 * k} ${y - 0.14 * k}Q${0.04 * k} ${y - 0.06 * k} ${0.05 * k} ${y - 0.004 * k}Q${0.03 * k} ${y + 0.016 * k} ${0.01 * k} ${y + 0.008 * k}Q${0.03 * k} ${y - 0.04 * k} ${0.012 * k} ${y - 0.14 * k}Z`, ctx.skin.shade);
  const under = fill(d`M${-0.05 * k} ${y + 0.004 * k}Q${0} ${y + 0.035 * k} ${0.055 * k} ${y + 0.002 * k}Q${0} ${y + 0.022 * k} ${-0.05 * k} ${y + 0.004 * k}Z`, ctx.skin.deep, { opacity: "0.7" });
  const tip = ellipse(pt(-0.012 * k, y - 0.012 * k), 0.016 * k, 0.011 * k, ctx.skin.light, { opacity: "0.8" });
  return side + under + tip;
}

function mouth(ctx: Ctx, m: Expression["mouth"]): string {
  const { H, face } = ctx.P;
  const y = H * face.mouthY;
  const mw = H * m.width * (ctx.spec.age === "child" ? 0.85 : 1);
  const c = H * m.curve;
  const o = m.open * H;
  const lip = mix(ctx.skin.deep, "#8c2f45", 0.35);
  const lipFill = mix(ctx.skin.shade, "#b9536a", face.lipTint);
  const corner = y + H * 0.012 + Math.max(0, o * 0.6);
  const lowerLip = fill(d`M${-mw * 0.55} ${corner}Q0 ${corner + H * 0.028 * face.lowerLip + o * 0.2} ${mw * 0.55} ${corner}Q0 ${corner + H * 0.012 + o * 0.1} ${-mw * 0.55} ${corner}Z`, lipFill);
  const seam = m.open <= 0 ? y + c * 0.9 : y - o * 0.45 + c * 0.3;
  const top = (y - c + seam) / 2;
  const bow = H * 0.022 * face.upperLip;
  const upperLip = face.upperLip <= 0 ? "" : fill(d`M${-mw} ${y - c}Q${-mw * 0.55} ${top - bow} ${-mw * 0.22} ${top - bow}Q${-mw * 0.08} ${top - bow} 0 ${top - bow * 0.6}Q${mw * 0.08} ${top - bow} ${mw * 0.22} ${top - bow}Q${mw * 0.55} ${top - bow} ${mw} ${y - c}Q0 ${seam} ${-mw} ${y - c}Z`, mix(lipFill, lip, 0.35));
  if (m.open <= 0) {
    return lowerLip + upperLip + line(d`M${-mw} ${y - c}Q0 ${seam} ${mw} ${y - c}`, lip, H * 0.016);
  }
  const shape = d`M${-mw} ${y - c}Q0 ${seam} ${mw} ${y - c}Q${mw * 0.15} ${y + o + c * 0.4} 0 ${y + o + c * 0.4}Q${-mw * 0.15} ${y + o + c * 0.4} ${-mw} ${y - c}Z`;
  const dark = mix(ctx.skin.deep, "#3a0f1f", 0.7);
  const inside = [ellipse(pt(0, y + o * 0.95), mw * 0.6, o * 0.45, mix("#d9606f", ctx.skin.base, 0.2))];
  if (m.teeth) inside.unshift(fill(d`M${-mw} ${y - o}L${mw} ${y - o}L${mw} ${y + o * 0.32 - c * 0.2}Q0 ${y + o * 0.42} ${-mw} ${y + o * 0.32 - c * 0.2}Z`, "#fbf7f2"));
  return lowerLip + upperLip + fill(shape, dark) + clipped(ctx.uid, shape, inside);
}

function wrinkles(ctx: Ctx, m: Expression["mouth"]): string {
  const { H, headHalf: w, face } = ctx.P;
  const out: string[] = [];
  const y = H * face.mouthY;
  for (const s of [-1, 1] as const) {
    const mx = s * (H * m.width + H * 0.02);
    out.push(line(d`M${s * w * 0.33} ${H * face.noseY - H * 0.01}Q${s * w * 0.48} ${y - H * 0.03} ${mx} ${y + H * 0.02}`, ctx.skin.shade, H * 0.009));
    out.push(line(d`M${s * w * 0.78} ${H * face.eyeY - H * 0.01}L${s * w * 0.9} ${H * face.eyeY - H * 0.025}M${s * w * 0.78} ${H * face.eyeY + H * 0.012}L${s * w * 0.9} ${H * face.eyeY + H * 0.02}`, ctx.skin.shade, H * 0.007));
  }
  out.push(line(d`M${-w * 0.35} ${H * 0.25}Q0 ${H * 0.23} ${w * 0.35} ${H * 0.25}M${-w * 0.25} ${H * 0.3}Q0 ${H * 0.285} ${w * 0.25} ${H * 0.3}`, ctx.skin.shade, H * 0.007, { opacity: "0.7" }));
  return out.join("");
}

export interface FaceLayers { ears: string; skull: string; eyes: string; mouth: string; features: string }

export function face(ctx: Ctx, ex: Expression): FaceLayers {
  const { H, headHalf: w, face: f } = ctx.P;
  const skull = skullPath(ctx);
  const cheekColor = mix(ctx.skin.base, "#ff6f7d", 0.3);
  const cheeks = ([-1, 1] as const).map((s) => ellipse(pt(s * w * 0.6, H * (f.eyeY + 0.15)), w * 0.2, H * 0.045, cheekColor, { opacity: f.blush })).join("");
  return {
    ears: ear(ctx, -1) + ear(ctx, 1),
    skull: twoTone(ctx, skull, ctx.skin, -w * 0.16, -H * 0.04),
    eyes: group("eyes", [eye(ctx, -1, ex.eye), eye(ctx, 1, ex.eye), brow(ctx, -1, ex.brow), brow(ctx, 1, ex.brow)]),
    mouth: group("mouth", [mouth(ctx, ex.mouth)]),
    features: cheeks + nose(ctx) + (f.wrinkles ? wrinkles(ctx, ex.mouth) : ""),
  };
}

export function glasses(ctx: Ctx): string {
  const { H, headHalf: w, face: f } = ctx.P;
  const cy = H * f.eyeY;
  const hw = H * 0.088 * f.eyeScale;
  const hh = H * 0.056 * f.eyeScale;
  const frame = mix(INK, ctx.hair.deep, 0.25);
  const sw = H * 0.015;
  const parts: string[] = [];
  for (const s of [-1, 1] as const) {
    const cx = s * w * 0.43;
    const lens = d`M${cx - hw} ${cy - hh}L${cx + hw} ${cy - hh}Q${cx + hw} ${cy + hh} ${cx} ${cy + hh}Q${cx - hw} ${cy + hh} ${cx - hw} ${cy - hh}Z`;
    parts.push(fill(lens, WHITE, { opacity: "0.16" }));
    parts.push(line(d`M${cx - hw * 0.5} ${cy - hh * 0.5}L${cx - hw * 0.05} ${cy - hh * 0.85}`, WHITE, H * 0.012, { opacity: "0.6" }));
    parts.push(line(lens, frame, sw));
    parts.push(line(d`M${cx + s * hw} ${cy - hh * 0.9}L${s * w * 1.0} ${cy - hh * 0.6}`, frame, sw));
  }
  parts.push(line(d`M${-w * 0.43 + hw} ${cy - hh * 0.55}Q0 ${cy - hh * 1.05} ${w * 0.43 - hw} ${cy - hh * 0.55}`, frame, sw));
  return group("glasses", parts);
}

type Beard = Exclude<Ctx["spec"]["beard"], "none">;

const BEARD_TABLE: Record<Beard, { vol: number; chin: number; opacity: number }> = {
  stubble: { vol: 0, chin: 0, opacity: 0.3 },
  short: { vol: 0.015, chin: 0.03, opacity: 1 },
  full: { vol: 0.02, chin: 0.05, opacity: 1 },
};

export function beard(ctx: Ctx): string {
  if (ctx.spec.beard === "none") return "";
  const b = BEARD_TABLE[ctx.spec.beard];
  const { H, headHalf: w, face: f } = ctx.P;
  const [j0, j1, j2] = f.jaw;
  const v = b.vol * H;
  const my = H * f.mouthY;
  const outerR = [pt(w * 0.97 + v * 0.3, H * 0.5), pt(w * j0 + v, H * 0.72), pt(w * j1 + v, H * 0.87 + b.chin * H * 0.4), pt(w * j2 * 0.85 + v, H * 0.98 + b.chin * H * 0.85)];
  const innerR = [pt(w * 0.74, H * 0.7), pt(w * 0.44, my - H * 0.005), pt(w * 0.2, my + H * 0.035)];
  const leftOuter = outerR.slice(1).map((p) => pt(-p.x, p.y));
  const path = spline([
    pt(w * 0.9, H * 0.52), ...innerR, pt(0, my + H * 0.05), ...mirror(innerR), pt(-w * 0.9, H * 0.52),
    pt(-(w * 0.97 + v * 0.3), H * 0.5), ...leftOuter, pt(0, H + v + b.chin * H), ...[...outerR.slice(1)].reverse(), pt(w * 0.97 + v * 0.3, H * 0.5),
  ]);
  const stache = d`M${-H * 0.12} ${my + H * 0.01}Q${-H * 0.1} ${H * f.noseY + H * 0.035} 0 ${H * f.noseY + H * 0.05}Q${H * 0.1} ${H * f.noseY + H * 0.035} ${H * 0.12} ${my + H * 0.01}Q${H * 0.07} ${my - H * 0.022} 0 ${my - H * 0.018}Q${-H * 0.07} ${my - H * 0.022} ${-H * 0.12} ${my + H * 0.01}Z`;
  const t = ctx.hair;
  const body = b.opacity < 1
    ? fill(path, t.base, { opacity: b.opacity }) + fill(stache, t.base, { opacity: b.opacity })
    : twoTone(ctx, path, t, -w * 0.12, -H * 0.03) + fill(stache, t.shade) + line(d`M${-w * 0.2} ${H + b.chin * H * 0.5}Q0 ${H + b.chin * H * 0.8} ${w * 0.2} ${H + b.chin * H * 0.5}`, t.light, H * 0.012, { opacity: "0.5" });
  return group("beard", [body]);
}

export { INK };
