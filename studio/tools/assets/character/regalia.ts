import { mix, tones } from "./color";
import type { Ctx } from "./ctx";
import { cranium, twoTone } from "./head";
import { add, circle, clipped, d, el, ellipse, fill, line, pt, spline, type Pt } from "./svg";

/** Jewellery is always the same warm gold, whatever the outfit, so it reads as metal on any skin. */
export const GOLD = tones("#d9a521");
const RUBY = "#c0283a";
const PEARL = "#f6efe2";
const VERMILION = "#d4402a";
const SANDAL = "#f3e7c9";

const gem = (c: Pt, r: number): string =>
  circle(c, r, GOLD.deep) + circle(c, r * 0.76, RUBY) + circle(pt(c.x - r * 0.25, c.y - r * 0.25), r * 0.27, mix(RUBY, "#fff4e0", 0.5));
const pearl = (c: Pt, r: number): string => circle(c, r, PEARL) + circle(pt(c.x - r * 0.3, c.y - r * 0.3), r * 0.35, "#ffffff");

/** The glow ring behind the head; it sits higher and wider when something tall is worn on the head. */
export function halo(ctx: Ctx): string {
  const { H, cy } = cranium(ctx);
  const raised = ctx.spec.headwear === "crown" || ctx.spec.headwear === "turban";
  const c = pt(0, raised ? H * 0.3 : cy);
  const r = H * (raised ? 1.1 : 0.96);
  const id = ctx.uid();
  const stop = (offset: string, color: string, opacity: string) => el("stop", { offset, "stop-color": color, "stop-opacity": opacity });
  const gradient = el("radialGradient", { id }, [
    stop("0", "#ffe9a0", "0.1"), stop("0.55", "#ffd45e", "0.3"), stop("0.78", "#f7c33f", "0.72"), stop("0.9", "#e9a928", "0.95"), stop("1", "#e9a928", "0"),
  ]);
  return el("g", { id: "halo" }, [
    el("defs", {}, [gradient]),
    circle(c, r, `url(#${id})`),
    el("circle", { cx: c.x, cy: c.y, r: r * 0.86, fill: "none", stroke: GOLD.light, "stroke-width": H * 0.018, opacity: "0.75" }),
  ]);
}

/** A parabola `y = top + sag * (x / half)^2` between x = -a and a, as a quadratic Bezier; every band and tier edge is a shifted copy of it. */
const edge = (a: number, top: number, sag: number, half: number): { y: number; ctrl: number } => {
  const s = sag * (a / half) ** 2;
  return { y: top + s, ctrl: top - s };
};

function crown(ctx: Ctx): string {
  const { w, H } = cranium(ctx);
  const yt = H * 0.1;
  const sag = H * 0.14;
  const th = H * 0.12;
  const bandEdge = (y: number, a: number) => edge(a, y, sag, w);
  const bt = bandEdge(yt, w);
  const bb = bandEdge(yt + th, w);
  const band = d`M${-w} ${bt.y}Q0 ${bt.ctrl} ${w} ${bt.y}L${w} ${bb.y}Q0 ${bb.ctrl} ${-w} ${bb.y}Z`;
  const parts: string[] = [];

  // Three tiers, each narrower than the last, and a finial.
  const tiers = [{ a: w * 0.93, b: w * 0.72, h: H * 0.2 }, { a: w * 0.66, b: w * 0.47, h: H * 0.2 }, { a: w * 0.42, b: w * 0.2, h: H * 0.18 }];
  let y = yt;
  for (const [i, tier] of tiers.entries()) {
    const lo = bandEdge(y, tier.a);
    const hi = bandEdge(y - tier.h, tier.b);
    const shape = d`M${-tier.a} ${lo.y}L${-tier.b} ${hi.y}Q0 ${hi.ctrl} ${tier.b} ${hi.y}L${tier.a} ${lo.y}Q0 ${lo.ctrl} ${-tier.a} ${lo.y}Z`;
    const mid = y - tier.h * 0.5 + sag * (tier.a / w) ** 2 * 0.5;
    parts.push(
      twoTone(ctx, shape, GOLD, -w * 0.12, -H * 0.012),
      line(shape, GOLD.deep, H * 0.01),
      line(d`M${-tier.b * 0.8} ${hi.y + H * 0.04}Q0 ${hi.ctrl + H * 0.04} ${tier.b * 0.8} ${hi.y + H * 0.04}`, GOLD.light, H * 0.01, { opacity: "0.8" }),
      i === 0 ? gem(pt(0, mid), H * 0.032) : pearl(pt(0, mid), H * 0.02),
    );
    y -= tier.h;
  }
  parts.push(line(d`M0 ${y} L0 ${y - H * 0.04}`, GOLD.deep, H * 0.012), circle(pt(0, y - H * 0.06), H * 0.034, GOLD.base), circle(pt(-H * 0.01, y - H * 0.07), H * 0.012, GOLD.light));

  // The band covers the foot of the first tier.
  const mid = (x: number) => yt + th / 2 + sag * (x / w) ** 2;
  parts.push(
    twoTone(ctx, band, GOLD, -w * 0.1, -H * 0.014),
    line(d`M${-w} ${bt.y}Q0 ${bt.ctrl} ${w} ${bt.y}`, GOLD.light, H * 0.012, { opacity: "0.9" }),
    line(band, GOLD.deep, H * 0.01),
    gem(pt(0, mid(0)), H * 0.04),
    ...[-0.72, -0.4, 0.4, 0.72].map((x) => pearl(pt(x * w, mid(x * w)), H * 0.016)),
  );
  return el("g", { id: "headwear" }, parts);
}

function circlet(ctx: Ctx): string {
  const { w, H } = cranium(ctx);
  const yt = H * 0.13;
  const sag = H * 0.13;
  const th = H * 0.05;
  const t = edge(w * 1.01, yt, sag, w);
  const b = edge(w * 1.01, yt + th, sag, w);
  const a = w * 1.01;
  const band = d`M${-a} ${t.y}Q0 ${t.ctrl} ${a} ${t.y}L${a} ${b.y}Q0 ${b.ctrl} ${-a} ${b.y}Z`;
  const mid = yt + th / 2;
  return el("g", { id: "headwear" }, [
    twoTone(ctx, band, GOLD, -w * 0.1, -H * 0.008),
    line(band, GOLD.deep, H * 0.008),
    line(d`M0 ${yt + th} L0 ${yt + th + H * 0.045}`, GOLD.deep, H * 0.01),
    gem(pt(0, yt + th + H * 0.07), H * 0.03),
    gem(pt(0, mid), H * 0.034),
    ...[-0.6, 0.6].map((x) => pearl(pt(x * w, mid + sag * x * x), H * 0.014)),
  ]);
}

function turban(ctx: Ctx): string {
  const { w, H } = cranium(ctx);
  const t = ctx.top;
  const right = [pt(1.1 * w, H * 0.3), pt(1.16 * w, H * 0.1), pt(1.0 * w, -H * 0.16), pt(0.6 * w, -H * 0.33), pt(0.2 * w, -H * 0.4)];
  const left = right.map((p) => pt(-p.x, p.y)).reverse();
  const dome = spline([...right, ...left, pt(-0.5 * w, H * 0.24), pt(0, H * 0.2), pt(0.5 * w, H * 0.24)]);
  const wrap = (y0: number, y1: number, y2: number, color: string, width: number, opacity = "1") =>
    line(d`M${-1.2 * w} ${y0}Q${-0.1 * w} ${y1} ${1.2 * w} ${y2}`, color, H * width, { opacity });
  const folds = [
    wrap(H * 0.2, -H * 0.1, H * 0.02, t.shade, 0.07),
    wrap(H * 0.12, -H * 0.3, -H * 0.12, t.light, 0.05, "0.8"),
    wrap(H * 0.02, -H * 0.5, -H * 0.3, t.shade, 0.06),
    wrap(-H * 0.1, -H * 0.62, -H * 0.5, t.light, 0.04, "0.6"),
    line(d`M${-0.9 * w} ${H * 0.27}Q0 ${H * 0.17} ${0.9 * w} ${H * 0.27}`, t.deep, H * 0.012, { opacity: "0.7" }),
  ];
  return el("g", { id: "headwear" }, [
    twoTone(ctx, dome, t, -w * 0.2, -H * 0.04),
    clipped(ctx.uid, dome, folds),
    line(dome, t.deep, H * 0.01, { opacity: "0.6" }),
  ]);
}

const HEADWEAR: Record<Exclude<Ctx["spec"]["headwear"], "none">, (ctx: Ctx) => string> = { crown, circlet, turban };

export const headwear = (ctx: Ctx): string => (ctx.spec.headwear === "none" ? "" : HEADWEAR[ctx.spec.headwear](ctx));

/** Marks sit between the brows and the hairline, below where a crown or circlet band ends. */
export function mark(ctx: Ctx): string {
  const { H } = cranium(ctx);
  if (ctx.spec.mark === "bindi") return el("g", { id: "mark" }, [circle(pt(0, H * 0.35), H * 0.021, "#b3162a"), circle(pt(-H * 0.005, H * 0.343), H * 0.007, "#e0707a")]);
  if (ctx.spec.mark === "tilak") {
    const stroke = (x0: number, x1: number, color: string, w: number) => line(d`M${x0} ${H * 0.265}L${x1} ${H * 0.375}`, color, H * w);
    return el("g", { id: "mark" }, [stroke(-H * 0.055, -H * 0.04, SANDAL, 0.016), stroke(H * 0.055, H * 0.04, SANDAL, 0.016), stroke(0, 0, VERMILION, 0.03)]);
  }
  return "";
}

export function earrings(ctx: Ctx): string {
  if (ctx.spec.jewelry === "none") return "";
  const { H, w } = cranium(ctx);
  const ornate = ctx.spec.jewelry === "ornate";
  const each = ([-1, 1] as const).map((s) => {
    const x = s * w * 1.0;
    const stud = pt(x, H * 0.675);
    if (!ornate) return circle(stud, H * 0.02, GOLD.base) + ellipse(pt(x, H * 0.735), H * 0.016, H * 0.032, GOLD.base) + circle(pt(x, H * 0.77), H * 0.012, RUBY);
    const bell = d`M${x - H * 0.04} ${H * 0.76}Q${x} ${H * 0.69} ${x + H * 0.04} ${H * 0.76}Z`;
    return circle(stud, H * 0.022, GOLD.base) + fill(bell, GOLD.base) + line(bell, GOLD.deep, H * 0.008)
      + pearl(pt(x - H * 0.025, H * 0.79), H * 0.012) + pearl(pt(x, H * 0.8), H * 0.014) + pearl(pt(x + H * 0.025, H * 0.79), H * 0.012);
  });
  return el("g", { id: "earrings" }, each);
}

/** Strands hang from the sides of the neck; `base` is the torso-frame y where the neck meets the shoulders. */
export function necklace(ctx: Ctx, base: number): string {
  if (ctx.spec.jewelry === "none") return "";
  const { P } = ctx;
  const H = P.H;
  const w = P.neckHalf * 1.35;
  const y0 = base - H * 0.02;
  const strand = (depth: number, wide: number, stroke: number) =>
    line(d`M${-w * wide} ${y0}Q0 ${y0 + depth * 1.9 + H * 0.02} ${w * wide} ${y0}`, GOLD.base, H * stroke);
  /** The point at fraction `u` (-1 to 1) along a strand. */
  const onStrand = (depth: number, wide: number, u: number) => pt(u * w * wide, y0 + 0.5 * (1 - u * u) * (depth * 1.9 + H * 0.02));
  if (ctx.spec.jewelry === "simple") return el("g", { id: "necklace" }, [strand(H * 0.14, 1, 0.016), gem(onStrand(H * 0.14, 1, 0), H * 0.026)]);
  return el("g", { id: "necklace" }, [
    strand(H * 0.1, 0.95, 0.018), strand(H * 0.17, 1.25, 0.018), strand(H * 0.25, 1.55, 0.02),
    ...[-0.6, -0.3, 0.3, 0.6].map((u) => pearl(onStrand(H * 0.17, 1.25, u), H * 0.013)),
    gem(add(onStrand(H * 0.25, 1.55, 0), pt(0, H * 0.03)), H * 0.04),
  ]);
}

/** A band of metal round a limb segment, `r` wide, between two distances along it. */
export function metalBand(y0: number, y1: number, r0: number, r1: number, H: number, withGem = false): string {
  const shape = d`M${-r0} ${y0}L${r0} ${y0}L${r1} ${y1}L${-r1} ${y1}Z`;
  return fill(shape, GOLD.base) + line(d`M${-r0} ${y0}L${r0} ${y0}M${-r1} ${y1}L${r1} ${y1}`, GOLD.deep, H * 0.008)
    + line(d`M${-r0 * 0.7} ${y0 + (y1 - y0) * 0.3}L${r0 * 0.7} ${y0 + (y1 - y0) * 0.3}`, GOLD.light, H * 0.008, { opacity: "0.9" })
    + (withGem ? gem(pt(0, (y0 + y1) / 2), H * 0.026) : "");
}
