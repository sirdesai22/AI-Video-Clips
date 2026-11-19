import { mix, type Tones } from "./color";
import { clipped, type Ctx } from "./ctx";
import type { Skeleton } from "./skeleton";
import { add, circle, ellipse, fill, line, num, pt, rotate, type Pt } from "./svg";
import type { GownStyle } from "./tops";

/** A hem corner remembers the direction of the leg it hangs from, so trim and slits follow the leg when it swings or sits. */
interface Corner extends Pt { dir: Pt; outer: boolean; across: Pt }

type ToWorld = (x: number, y: number) => Pt;

const sub = (a: Pt, b: Pt): Pt => pt(a.x - b.x, a.y - b.y);
const scale = (a: Pt, k: number): Pt => pt(a.x * k, a.y * k);
const lerp = (a: Pt, b: Pt, t: number): Pt => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
const unit = (a: Pt): Pt => scale(a, 1 / (Math.hypot(a.x, a.y) || 1));

const poly = (pts: Pt[], close = true): string =>
  pts.map((p, i) => `${i ? "L" : "M"}${num(p.x)} ${num(p.y)}`).join("") + (close ? "Z" : "");

/** Convex hull in screen order, so one cloth shape wraps both legs whether they stand, stride or sit. */
function hull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const chain = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...chain(pts), ...chain([...pts].reverse())];
}

function ring(c: Pt, r: number, n = 18): Pt[] {
  return Array.from({ length: n }, (_, i) => pt(c.x + r * Math.cos((i / n) * Math.PI * 2), c.y + r * Math.sin((i / n) * Math.PI * 2)));
}

/** The point `t` of the way down a leg, where 0 is the hip, 1 the knee and 2 the ankle, and the direction of the bone there. */
function along(leg: { hip: Pt; knee: Pt; ankle: Pt }, t: number): { p: Pt; dir: Pt } {
  return t <= 1
    ? { p: lerp(leg.hip, leg.knee, t), dir: unit(sub(leg.knee, leg.hip)) }
    : { p: lerp(leg.knee, leg.ankle, t - 1), dir: unit(sub(leg.ankle, leg.knee)) };
}

export function gown(ctx: Ctx, k: Skeleton, g: GownStyle, t: Tones): string {
  const { P } = ctx;
  const H = P.H;
  const T: ToWorld = (x, y) => add(k.pelvis, rotate(pt(x, y), k.lean));
  const topY = g.top * H;
  const u = Math.min(1, Math.max(0, (topY + P.waistUp) / P.waistUp));
  const wTop = P.waistHalf + (P.hipHalf + P.rHip - P.waistHalf) * u + g.pad * H * 0.4;
  const r0 = P.rHip + g.pad * H;
  const rh = g.hem * H;
  const rAt = (at: number) => r0 + (rh - r0) * (at / g.reach);
  const midline = (k.legs.l.hip.x + k.legs.r.hip.x) / 2;

  const points: Pt[] = [T(-wTop, topY), T(wTop, topY)];
  const corners: Corner[] = [];
  for (const side of ["l", "r"] as const) {
    const leg = k.legs[side];
    points.push(...ring(leg.hip, r0));
    if (g.reach > 1) points.push(...ring(leg.knee, rAt(1)));
    const { p, dir } = along(leg, g.reach);
    const n = pt(-dir.y, dir.x);
    const pair = [-1, 1].map((s) => add(p, scale(n, s * rh)));
    const outerFirst = Math.abs(pair[0].x - midline) >= Math.abs(pair[1].x - midline);
    pair.forEach((c, i) => corners.push({ ...c, dir, outer: (i === 0) === outerFirst, across: unit(sub(pair[1 - i], c)) }));
  }
  points.push(...corners);
  const outline = hull(points);
  const shape = poly(outline);
  const hem = corners.filter((c) => outline.includes(c)).sort((a, b) => a.x - b.x);

  const left = corners.reduce((a, b) => (b.x < a.x ? b : a));
  const right = corners.reduce((a, b) => (b.x > a.x ? b : a));
  const midHem = lerp(left, right, 0.62);
  const centerHem = lerp(left, right, 0.5);
  const far = T(H * 8, topY);
  const parts = [
    fill(shape, t.base),
    clipped(ctx.uid, shape, [
      fill(poly([T(P.waistHalf * 0.4, topY), far, add(right, pt(H * 2, H * 0.5)), add(midHem, pt(0, H * 0.5)), midHem]), t.shade),
      ...folds(ctx, g, T, topY, left, right, t),
      ...front(ctx, g, k, T, topY, centerHem, corners, left, right, t),
      ...(g.trim ? trim(hem, H, t) : []),
      ...(g.slits ? slits(corners, H, t) : []),
    ]),
  ];
  return parts.join("") + sash(ctx, g, T, topY, wTop, t);
}

function folds(ctx: Ctx, g: GownStyle, T: ToWorld, topY: number, left: Pt, right: Pt, t: Tones): string[] {
  const { P } = ctx;
  return Array.from({ length: g.pleats }, (_, i) => {
    const f = (i + 1) / (g.pleats + 1);
    const from = T(-P.waistHalf * 0.8 + P.waistHalf * 1.6 * f, topY);
    return line(`M${num(from.x)} ${num(from.y)}L${num(left.x + (right.x - left.x) * f)} ${num(left.y + (right.y - left.y) * f)}`, t.seam, P.H * 0.012, { opacity: "0.5" });
  });
}

function trim(hem: Corner[], H: number, t: Tones): string[] {
  if (hem.length < 2) return [];
  const at = (back: number) => poly(hem.map((c) => add(c, scale(c.dir, -H * back))), false);
  return [line(at(0.05), t.light, H * 0.035, { opacity: "0.9" }), line(at(0.095), t.seam, H * 0.01, { opacity: "0.7" })];
}

/** Side vents: a short seam up from the hem at the outer edge of each leg. */
function slits(corners: Corner[], H: number, t: Tones): string[] {
  return corners.filter((c) => c.outer).map((c) => {
    const from = add(c, scale(c.across, H * 0.09));
    return line(poly([from, add(from, scale(c.dir, -H * 0.34))], false), t.seam, H * 0.012);
  });
}

function front(ctx: Ctx, g: GownStyle, k: Skeleton, T: ToWorld, topY: number, centerHem: Pt, corners: Corner[], left: Pt, right: Pt, t: Tones): string[] {
  const { P } = ctx;
  const H = P.H;
  if (g.front === "none") return [];
  const across = unit(sub(right, left));
  if (g.front === "open") {
    const a = (p: Pt, w: number) => [add(p, scale(across, -w)), add(p, scale(across, w))];
    const bottom = add(centerHem, pt(0, H * 0.3));
    const [tl, tr] = [T(-H * 0.06, topY), T(H * 0.06, topY)];
    const [bl, br] = a(bottom, H * 0.19);
    const inner = mix(t.base, "#f4efe6", 0.82);
    const edge = (p: Pt, q: Pt) => line(poly([p, q], false), t.light, H * 0.022);
    return [fill(poly([tl, tr, br, bl]), inner), fill(poly([tl, T(0, topY), bottom, bl]), mix(inner, "#2b1d4f", 0.12), { opacity: "0.5" }), edge(tl, bl), edge(tr, br)];
  }
  // fan: the pleats gathered at the waist and falling in front, shorter when seated
  const len = k.seated ? H * 0.5 : Math.max(H * 0.9, (corners.reduce((s, c) => s + c.y, 0) / corners.length - k.pelvis.y) * 0.88);
  const n = 6;
  const wTop = H * 0.05;
  const wBot = H * 0.3;
  const x = (i: number, w: number) => -w + (2 * w * i) / n;
  const strips = Array.from({ length: n }, (_, i) => {
    const sag = (j: number) => len + Math.sin((j / n) * Math.PI) * H * 0.04;
    return fill(poly([T(x(i, wTop), topY + H * 0.03), T(x(i + 1, wTop), topY + H * 0.03), T(x(i + 1, wBot), sag(i + 1)), T(x(i, wBot), sag(i))]), i % 2 ? t.shade : mix(t.base, "#fff4e0", 0.18));
  });
  const creases = Array.from({ length: n - 1 }, (_, i) => line(poly([T(x(i + 1, wTop), topY + H * 0.03), T(x(i + 1, wBot), len)], false), t.seam, H * 0.009, { opacity: "0.7" }));
  return [...strips, ...creases];
}

/** The belt, sash or waist wrap that finishes the top edge of the cloth. */
function sash(ctx: Ctx, g: GownStyle, T: ToWorld, topY: number, w: number, t: Tones): string {
  const { P } = ctx;
  const H = P.H;
  if (g.sash === "none") return "";
  const band = (y0: number, y1: number, ww = w) => poly([T(-ww, y0), T(ww, y0), T(ww * 1.02, y1), T(-ww * 1.02, y1)]);
  const dark = mix(t.deep, "#1d1626", 0.5);
  if (g.sash === "belt") {
    return fill(band(topY - H * 0.015, topY + H * 0.065), dark)
      + fill(poly([T(-H * 0.05, topY - H * 0.01), T(H * 0.05, topY - H * 0.01), T(H * 0.05, topY + H * 0.06), T(-H * 0.05, topY + H * 0.06)]), "#c9b37a")
      + fill(poly([T(-H * 0.027, topY + H * 0.005), T(H * 0.027, topY + H * 0.005), T(H * 0.027, topY + H * 0.05), T(-H * 0.027, topY + H * 0.05)]), dark);
  }
  if (g.sash === "band") {
    return fill(band(topY - H * 0.02, topY + H * 0.05), t.shade) + line(poly([T(-w, topY - H * 0.005), T(w, topY - H * 0.005)], false), t.light, H * 0.012, { opacity: "0.8" });
  }
  const cloth = g.sash === "cloth" ? mix(t.base, "#f1e6cf", 0.55) : mix(t.base, "#fff4e0", 0.28);
  const shade = mix(cloth, "#2b1d4f", 0.2);
  const y0 = g.sash === "cloth" ? topY - H * 0.03 : topY - H * 0.04;
  const y1 = g.sash === "cloth" ? topY + H * 0.09 : topY + H * 0.1;
  const kx = g.sash === "cloth" ? -w * 0.28 : w * 0.34;
  const tails = [-1, 1].map((s) => fill(poly([T(kx, y1 - H * 0.03), T(kx + s * H * 0.06, y1 - H * 0.03), T(kx + s * H * 0.12, y1 + H * 0.34), T(kx + s * H * 0.04, y1 + H * 0.32)]), s < 0 ? cloth : shade));
  const k1 = T(kx, (y0 + y1) / 2);
  return fill(band(y0, y1), cloth)
    + fill(poly([T(w * 0.1, y0), T(w, y0), T(w * 1.02, y1), T(w * 0.1, y1)]), shade, { opacity: "0.6" })
    + line(poly([T(-w, y0 + H * 0.025), T(w, y0 + H * 0.025)], false), t.light, H * 0.01, { opacity: "0.7" })
    + tails.join("")
    + circle(k1, H * 0.045, cloth) + ellipse(pt(k1.x + 1, k1.y + 1), H * 0.025, H * 0.02, shade, { opacity: "0.8" });
}
