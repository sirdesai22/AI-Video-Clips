import { mix, type Tones } from "./color";
import { segment, type Ctx } from "./ctx";
import { twoTone } from "./head";
import { SIGN, type LegBones, type Side } from "./skeleton";
import { band, capsule, circle, clipped, d, ellipse, fill, group, line, place, pt, spline, type Pt } from "./svg";
import { BOTTOM_TABLE, SHOE_TABLE, TOP_TABLE, type Collar, type Front } from "./tops";

const mirror = (pts: Pt[]): Pt[] => pts.map((p) => pt(-p.x, p.y)).reverse();

/** Torso landmarks in the torso frame: origin between the hip joints, +y down. */
function torsoFrame(ctx: Ctx, lift: number) {
  const { P } = ctx;
  const style = TOP_TABLE[ctx.spec.outfit.top];
  const top = -P.spine - lift;
  return {
    style,
    top,
    neckBase: -P.spine - P.H * 0.17,
    armpit: -P.spine + P.H * 0.42,
    waist: -P.waistUp,
    hem: P.H * style.length,
    hipOuter: P.hipHalf + P.rHip + style.pad,
    rS: P.rShoulder + style.pad,
  };
}

function torsoOutline(ctx: Ctx, lift: number): string {
  const { P } = ctx;
  const f = torsoFrame(ctx, lift);
  const flare = f.style.tucked ? 1 : 1.02;
  const right = [
    pt(P.neckHalf * 1.1, f.neckBase),
    pt(P.neckHalf * 1.9, f.neckBase + P.H * 0.06),
    pt(P.shoulderHalf * 0.82, f.top - f.rS * 0.82),
    pt(P.shoulderHalf, f.top - f.rS * 0.88),
    pt(P.shoulderHalf + f.rS * 0.85, f.top + f.rS * 0.15),
    pt(P.chestHalf + f.style.pad, f.armpit),
    pt(P.waistHalf + f.style.pad, f.waist),
    pt(f.hipOuter * flare, f.hem - P.H * 0.03),
    pt(f.hipOuter * 0.55, f.hem),
  ];
  return spline([...right, ...mirror(right)]);
}

function neck(ctx: Ctx, lift: number): string {
  const { P, skin } = ctx;
  const top = -P.spine - P.neckLen - P.H * 0.12;
  const base = -P.spine - lift * 0.3 + P.H * 0.06;
  const w = P.neckHalf;
  const shape = d`M${-w} ${top}L${w} ${top}L${w * 1.12} ${base}L${-w * 1.12} ${base}Z`;
  const chinShadow = d`M${-w * 1.3} ${top}L${w * 1.3} ${top}L${w * 1.3} ${top + P.H * 0.2}Q0 ${top + P.H * 0.3} ${-w * 1.3} ${top + P.H * 0.2}Z`;
  return fill(shape, skin.base) + clipped(ctx.uid, shape, [fill(chinShadow, skin.shade)])
}

/** The opening at the neck: skin first, then the collar or hood drawn around it. */
const COLLAR_TABLE: Record<Collar, (ctx: Ctx, top: number, t: Tones) => string[]> = {
  crew: (ctx, top, t) => {
    const { P } = ctx;
    const w = P.neckHalf * 1.3;
    const y0 = top - P.H * 0.09;
    const scoop = d`M${-w} ${y0}Q0 ${y0 + P.H * 0.2} ${w} ${y0}`;
    return [fill(scoop + "Z", ctx.skin.shade), line(scoop, t.shade, P.H * 0.035)];
  },
  rib: (ctx, top, t) => {
    const { P } = ctx;
    const w = P.neckHalf * 1.2;
    const y0 = top - P.H * 0.1;
    const scoop = d`M${-w} ${y0}Q0 ${y0 + P.H * 0.17} ${w} ${y0}`;
    const ribs = [-0.6, -0.3, 0, 0.3, 0.6].map((x) => line(d`M${x * w} ${y0 + P.H * 0.06 + (1 - x * x) * P.H * 0.07}l0 ${P.H * 0.05}`, t.deep, P.H * 0.008, { opacity: "0.5" }));
    return [fill(scoop + "Z", ctx.skin.shade), line(scoop, t.shade, P.H * 0.07), ...ribs];
  },
  shirt: (ctx, top, t) => {
    const { P } = ctx;
    const w = P.neckHalf * 1.15;
    const vy = top + P.H * 0.24;
    const opening = d`M${-w} ${top}L${w} ${top}L0 ${vy}Z`;
    const collar = (s: number) => fill(d`M${s * w * 0.95} ${top - P.H * 0.03}L${s * w * 2.3} ${top + P.H * 0.06}L${s * w * 1.55} ${top + P.H * 0.24}L${s * w * 0.12} ${vy - P.H * 0.01}Z`, s > 0 ? t.shade : t.light);
    return [fill(opening, ctx.skin.shade), collar(-1), collar(1)];
  },
  hood: (ctx, top, t) => {
    const { P } = ctx;
    const w = P.neckHalf;
    const ring = d`M${-w * 2.6} ${top + P.H * 0.06}Q${-w * 2.4} ${top - P.H * 0.16} 0 ${top - P.H * 0.12}Q${w * 2.4} ${top - P.H * 0.16} ${w * 2.6} ${top + P.H * 0.06}Q${w * 1.6} ${top + P.H * 0.3} 0 ${top + P.H * 0.24}Q${-w * 1.6} ${top + P.H * 0.3} ${-w * 2.6} ${top + P.H * 0.06}Z`;
    const opening = d`M${-w * 1.25} ${top}Q0 ${top + P.H * 0.22} ${w * 1.25} ${top}Z`;
    const strings = [-1, 1].map((s) => line(d`M${s * w * 0.55} ${top + P.H * 0.17}Q${s * w * 0.62} ${top + P.H * 0.4} ${s * w * 0.5} ${top + P.H * 0.6}`, t.light, P.H * 0.016));
    const tips = [-1, 1].map((s) => circle(pt(s * w * 0.5, top + P.H * 0.62), P.H * 0.016, t.deep));
    return [twoTone(ctx, ring, t, -w * 0.5, -P.H * 0.04), fill(opening, ctx.skin.shade), ...strings, ...tips];
  },
  lapel: (ctx, top, t) => {
    const { P } = ctx;
    const w = P.neckHalf * 1.25;
    const lapel = (s: number) => fill(d`M${s * w * 0.9} ${top - P.H * 0.04}L${s * w * 1.9} ${top + P.H * 0.02}L${s * w * 1.45} ${top + P.H * 0.3}L${s * w * 0.75} ${top + P.H * 0.55}L${s * w * 0.95} ${top + P.H * 0.2}Z`, s > 0 ? t.deep : t.shade);
    return [lapel(-1), lapel(1)];
  },
};

/** Details on the front of the top, between the collar and the hem. */
const FRONT_TABLE: Record<Front, (ctx: Ctx, f: ReturnType<typeof torsoFrame>, t: Tones) => string[]> = {
  none: () => [],
  buttons: (ctx, f, t) => {
    const { P } = ctx;
    const y0 = f.top + P.H * 0.22;
    const buttons = [0, 1, 2, 3].map((i) => circle(pt(0, y0 + ((f.hem - y0) * (i + 0.5)) / 4.2), P.H * 0.016, t.light));
    const pocket = d`M${-P.chestHalf * 0.72} ${f.armpit - P.H * 0.22}L${-P.chestHalf * 0.3} ${f.armpit - P.H * 0.22}L${-P.chestHalf * 0.3} ${f.armpit + P.H * 0.02}L${-P.chestHalf * 0.51} ${f.armpit + P.H * 0.07}L${-P.chestHalf * 0.72} ${f.armpit + P.H * 0.02}Z`;
    return [line(d`M${P.H * 0.025} ${y0}L${P.H * 0.025} ${f.hem}`, t.seam, P.H * 0.01), ...buttons, line(pocket, t.seam, P.H * 0.01)];
  },
  pocket: (ctx, f, t) => {
    const { P } = ctx;
    const y0 = f.waist + P.H * 0.12;
    const y1 = f.hem - P.H * 0.12;
    const pw = P.waistHalf * 0.78;
    const pocket = d`M${-pw * 0.62} ${y0}L${pw * 0.62} ${y0}L${pw} ${y1}L${-pw} ${y1}Z`;
    return [fill(pocket, t.shade, { opacity: "0.45" }), line(pocket, t.seam, P.H * 0.01), line(d`M${-pw * 0.62} ${y0}L${-pw} ${y1 - P.H * 0.02}M${pw * 0.62} ${y0}L${pw} ${y1 - P.H * 0.02}`, t.deep, P.H * 0.018, { opacity: "0.5" })];
  },
  open: (ctx, f, t) => {
    const { P } = ctx;
    const inner = mix(t.base, "#f4efe6", 0.85);
    const w0 = P.neckHalf * 1.15;
    const shirt = d`M${-w0} ${f.top - P.H * 0.03}L${w0} ${f.top - P.H * 0.03}L${w0 * 0.95} ${f.hem}L${-w0 * 0.95} ${f.hem}Z`;
    const pocket = (s: number) => line(d`M${s * P.waistHalf * 0.35} ${f.waist + P.H * 0.12}L${s * P.waistHalf * 0.85} ${f.waist + P.H * 0.12}`, t.deep, P.H * 0.03);
    return [
      fill(shirt, inner),
      fill(d`M${-w0} ${f.top}Q0 ${f.top + P.H * 0.12} ${w0} ${f.top}Z`, mix(inner, "#2b1d4f", 0.15)),
      line(d`M${-w0} ${f.top}L${-w0 * 0.95} ${f.hem}M${w0} ${f.top}L${w0 * 0.95} ${f.hem}`, t.deep, P.H * 0.025),
      pocket(-1), pocket(1),
    ];
  },
};

export function torso(ctx: Ctx, lift: number): string {
  const { P } = ctx;
  const t = ctx.top;
  const f = torsoFrame(ctx, lift);
  const outline = torsoOutline(ctx, lift);
  const shadeShape = d`M${P.chestHalf * 0.42} ${f.top - P.H}L${P.H * 3} ${f.top - P.H}L${P.H * 3} ${f.hem + P.H}L${f.hipOuter * 0.5} ${f.hem + P.H}Q${P.waistHalf * 0.35} ${f.waist} ${P.chestHalf * 0.42} ${f.armpit - P.H * 0.1}Z`;
  const folds = [-1, 1].map((s) => line(d`M${s * (P.waistHalf + f.style.pad) * 0.92} ${f.waist - P.H * 0.05}Q${s * P.waistHalf * 0.7} ${f.waist + P.H * 0.06} ${s * P.waistHalf * 0.55} ${f.waist + P.H * 0.03}M${s * (P.chestHalf + f.style.pad) * 0.95} ${f.armpit + P.H * 0.02}Q${s * P.chestHalf * 0.75} ${f.armpit + P.H * 0.12} ${s * P.chestHalf * 0.6} ${f.armpit + P.H * 0.1}`, t.seam, P.H * 0.012, { opacity: "0.8" }));
  const hem = f.style.ribHem
    ? [fill(d`M${-f.hipOuter * 1.02} ${f.hem - P.H * 0.12}L${f.hipOuter * 1.02} ${f.hem - P.H * 0.12}L${f.hipOuter} ${f.hem + 2}L${-f.hipOuter} ${f.hem + 2}Z`, t.shade),
      ...[-0.6, -0.2, 0.2, 0.6].map((x) => line(d`M${x * f.hipOuter} ${f.hem - P.H * 0.1}L${x * f.hipOuter} ${f.hem - P.H * 0.01}`, t.deep, P.H * 0.008, { opacity: "0.5" }))]
    : [line(d`M${-f.hipOuter * 0.95} ${f.hem - P.H * 0.05}Q0 ${f.hem - P.H * 0.02} ${f.hipOuter * 0.95} ${f.hem - P.H * 0.05}`, t.seam, P.H * 0.01, { opacity: "0.6" })];
  const bust = P.bust <= 0 ? [] : [-1, 1].map((s) => line(d`M${s * P.chestHalf * 0.12} ${f.armpit + P.H * 0.1}Q${s * P.chestHalf * 0.45} ${f.armpit + P.H * 0.17} ${s * P.chestHalf * 0.78} ${f.armpit + P.H * 0.04}`, t.seam, P.H * 0.012, { opacity: P.bust * 0.7 }));
  return group("torso", [
    neck(ctx, lift),
    fill(outline, t.base),
    clipped(ctx.uid, outline, [fill(shadeShape, t.shade), ...folds, ...bust, ...hem, ...FRONT_TABLE[f.style.front](ctx, f, t)]),
    ...COLLAR_TABLE[f.style.collar](ctx, f.top, t),
  ]);
}

/** Trousers above the legs: the seat and fly, plus a belt when the top is tucked in. */
export function hips(ctx: Ctx, seated: boolean): string {
  const { P } = ctx;
  const b = BOTTOM_TABLE[ctx.spec.outfit.bottom];
  const t = ctx.bottom;
  const top = TOP_TABLE[ctx.spec.outfit.top];
  const waistY = -P.waistUp + P.H * 0.12;
  if (b.skirt) {
    const hem = seated ? P.rHip * 1.1 : P.thigh * 0.85;
    const wHem = P.hipHalf + P.rHip * 1.9;
    const skirt = d`M${-P.waistHalf} ${waistY}L${P.waistHalf} ${waistY}Q${P.hipHalf + P.rHip * 1.2} ${hem * 0.4} ${wHem} ${hem}Q0 ${hem + P.H * 0.06} ${-wHem} ${hem}Q${-P.hipHalf - P.rHip * 1.2} ${hem * 0.4} ${-P.waistHalf} ${waistY}Z`;
    const pleats = [-0.55, -0.15, 0.25, 0.62].map((x) => line(d`M${x * P.waistHalf} ${waistY + P.H * 0.1}L${x * wHem} ${hem + P.H * 0.02}`, t.seam, P.H * 0.012, { opacity: "0.7" }));
    return group("hips", [twoTone(ctx, skirt, t, -P.rHip * 0.8, 0), clipped(ctx.uid, skirt, pleats), fill(band(waistY, waistY + P.H * 0.06, P.waistHalf, P.waistHalf * 1.02), t.shade)]);
  }
  const outer = P.hipHalf + P.rHip + b.pad;
  const ww = Math.min(P.waistHalf, outer) * 0.92;
  const seat = d`M${-ww} ${waistY}L${ww} ${waistY}L${outer} ${P.H * 0.08}L${outer * 0.7} ${P.rHip * 1.2}Q0 ${P.rHip * 0.7} ${-outer * 0.7} ${P.rHip * 1.2}L${-outer} ${P.H * 0.08}Z`;
  const fly = line(d`M${P.H * 0.03} ${waistY + P.H * 0.06}L${P.H * 0.03} ${P.rHip * 0.6}Q${P.H * 0.03} ${P.rHip * 0.85} 0 ${P.rHip * 0.95}`, t.seam, P.H * 0.01);
  const belt = top.tucked
    ? [fill(band(waistY - P.H * 0.01, waistY + P.H * 0.07, P.waistHalf * 1.02, P.waistHalf * 1.04), mix(t.deep, "#1d1626", 0.5)),
      fill(d`M${-P.H * 0.05} ${waistY}L${P.H * 0.05} ${waistY}L${P.H * 0.05} ${waistY + P.H * 0.06}L${-P.H * 0.05} ${waistY + P.H * 0.06}Z`, "#c9b37a")]
    : [];
  return group("hips", [twoTone(ctx, seat, t, -P.rHip * 0.7, 0), fly, ...belt]);
}

function shoe(ctx: Ctx, bones: LegBones): string {
  const { P } = ctx;
  const st = SHOE_TABLE[ctx.spec.outfit.shoes];
  const t = ctx.shoe;
  const u = bones.toe;
  const rA = P.rAnkle + 2;
  const reach = rA + P.H * 0.2 * st.toe;
  const top = -st.shaft * P.H - P.H * 0.03;
  const h = P.footH;
  const sole = st.sole * P.H;
  const X = (x: number) => u * x;
  const body = spline([
    pt(X(-rA * 0.95), top), pt(X(rA * 0.95), top), pt(X(rA * 1.15), h * 0.35), pt(X(reach * 0.8), h * 0.42),
    pt(X(reach), h * 0.72), pt(X(reach * 0.96), h - sole * 0.5), pt(X(rA * 0.2), h - sole * 0.5), pt(X(-rA * 1.05), h - sole * 0.5), pt(X(-rA * 1.08), h * 0.4),
  ]);
  const soleShape = d`M${X(-rA * 1.1)} ${h - sole}L${X(reach * 0.9)} ${h - sole}Q${X(reach * 1.06)} ${h - sole} ${X(reach * 1.02)} ${h - sole * 0.35}Q${X(reach)} ${h} ${X(reach * 0.85)} ${h}L${X(-rA * 1.05)} ${h}Q${X(-rA * 1.2)} ${h} ${X(-rA * 1.1)} ${h - sole}Z`;
  const soleColor = st.soleColor === "light" ? mix("#ffffff", t.base, 0.12) : mix(t.deep, "#1d1626", 0.55);
  const parts: string[] = [];
  if (st.straps) {
    const bare = spline([pt(X(-rA * 0.85), -P.H * 0.02), pt(X(rA * 0.85), -P.H * 0.02), pt(X(reach * 0.75), h * 0.5), pt(X(reach * 0.95), h * 0.8), pt(X(rA * 0.2), h - sole * 0.6), pt(X(-rA * 1.0), h - sole * 0.6)]);
    parts.push(twoTone(ctx, bare, ctx.skin, X(rA * 0.3), 0));
    parts.push(line(d`M${X(rA * 0.1)} ${h * 0.55}L${X(reach * 0.85)} ${h * 0.62}M${X(-rA * 0.9)} ${h * 0.25}L${X(rA * 1.0)} ${h * 0.2}`, t.base, P.H * 0.03));
  } else {
    parts.push(twoTone(ctx, body, t, X(reach * 0.12), -h * 0.12));
    parts.push(ellipse(pt(X(reach * 0.72), h * 0.58), reach * 0.18, h * 0.09, t.light, { opacity: st.shine ? "0.9" : "0.5", transform: `rotate(${u * 18} ${X(reach * 0.72)} ${h * 0.58})` }));
    if (st.laces) {
      const lace = st.soleColor === "light" ? mix("#ffffff", t.base, 0.4) : t.light;
      parts.push(line([0, 1, 2].map((i) => d`M${X(rA * (0.05 + i * 0.32))} ${h * (0.12 + i * 0.1)}l${X(rA * 0.5)} ${-h * 0.12}`).join(""), lace, P.H * 0.016));
    }
    if (st.shaft > 0.1) parts.push(line(d`M${X(-rA * 1.0)} ${top + P.H * 0.05}L${X(rA * 1.0)} ${top + P.H * 0.05}`, t.seam, P.H * 0.014));
  }
  parts.push(fill(soleShape, soleColor));
  return group(undefined, parts, place(bones.ankle, bones.footDeg));
}

export function leg(ctx: Ctx, side: Side, bones: LegBones, seated: boolean): string {
  const { P, skin } = ctx;
  const b = BOTTOM_TABLE[ctx.spec.outfit.bottom];
  const t = ctx.bottom;
  const total = bones.thighLen + P.shin;
  const covered = (seated ? b.seatedReach : b.reach) * total;
  const thighSkin = segment(ctx, capsule(bones.thighLen, P.rHip, P.rKnee), bones.thighLen, P.rHip, P.rKnee, skin, bones.upperDeg);
  const shinSkin = segment(ctx, capsule(P.shin, P.rKnee, P.rAnkle), P.shin, P.rKnee, P.rAnkle, skin, bones.lowerDeg);
  const knee = ellipse(pt(0, -P.rKnee * 0.15), P.rKnee * 0.55, P.rKnee * 0.35, skin.shade, { opacity: "0.5" });
  const thigh: string[] = [];
  const shin: string[] = [];
  const shinCloth: string[] = [];
  const pad = b.pad;
  if (covered >= total) {
    const rHem = P.rKnee * b.hemFlare + pad;
    const shinLen = P.shin + P.H * 0.02;
    thigh.push(...segment(ctx, capsule(bones.thighLen, P.rHip + pad, P.rKnee + pad), bones.thighLen, P.rHip + pad, P.rKnee + pad, t, bones.upperDeg));
    shinCloth.push(
      ...segment(ctx, capsule(shinLen, P.rKnee + pad, rHem, true), shinLen, P.rKnee + pad, rHem, t, bones.lowerDeg),
      line(d`M${-P.rKnee * 0.6} ${P.H * 0.02}Q0 ${P.H * 0.06} ${P.rKnee * 0.5} ${P.H * 0.01}M${-P.rKnee * 0.4} ${P.H * 0.09}Q0 ${P.H * 0.12} ${P.rKnee * 0.6} ${P.H * 0.07}`, t.seam, P.H * 0.011, { opacity: "0.8" }),
    );
    if (b.stitch) {
      const sx = SIGN[side] * (P.rKnee + pad) * 0.8;
      thigh.push(line(d`M${SIGN[side] * (P.rHip + pad) * 0.8} ${P.H * 0.05}L${sx} ${bones.thighLen}`, t.light, P.H * 0.008, { "stroke-dasharray": "3 3", opacity: "0.8" }));
      shinCloth.push(line(d`M${sx} 0L${SIGN[side] * rHem * 0.8} ${shinLen - P.H * 0.03}`, t.light, P.H * 0.008, { "stroke-dasharray": "3 3", opacity: "0.8" }));
    }
    if (b.cuffed) shinCloth.push(fill(band(shinLen - P.H * 0.06, shinLen, rHem + 1, rHem + 1.5), t.light));
  } else {
    thigh.push(...thighSkin);
    shin.push(...shinSkin, knee);
    if (covered > 0) {
      const len = Math.min(covered, bones.thighLen);
      const r1 = P.rHip + (P.rKnee - P.rHip) * (len / bones.thighLen) + pad * 2;
      thigh.push(
        ...segment(ctx, capsule(len, P.rHip + pad, r1, true), len, P.rHip + pad, r1, t, bones.upperDeg),
        fill(band(len - P.H * 0.04, len, r1, r1 + 1), t.shade),
      );
    }
  }
  const foot = shoe(ctx, bones);
  return group(`leg-${side}`, [
    group(`leg-${side}-upper`, [group(undefined, thigh, place(bones.hip, bones.upperDeg))]),
    group(`leg-${side}-lower`, [group(undefined, shin, place(bones.knee, bones.lowerDeg)), foot, group(undefined, shinCloth, place(bones.knee, bones.lowerDeg))]),
  ]);
}
