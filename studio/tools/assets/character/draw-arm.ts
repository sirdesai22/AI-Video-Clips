import type { Tones } from "./color";
import { segment, shadeSide, type Ctx } from "./ctx";
import { HAND_TABLE } from "./poses";
import { SIGN, type ArmBones, type Side } from "./skeleton";
import { band, capsule, circle, clipped, d, el, fill, group, line, place, pt, spline } from "./svg";
import { TOP_TABLE, type Cuff } from "./tops";

/** Each cuff is drawn at the wrist end of a forearm of length `len` and radius `r`, in the forearm's frame. */
const CUFF_TABLE: Record<Cuff, (len: number, r: number, t: Tones, H: number) => string[]> = {
  hem: (len, r, t, H) => [fill(band(len - H * 0.035, len, r + 0.5, r + 0.5), t.shade)],
  band: (len, r, t, H) => [
    fill(band(len - H * 0.1, len, r + 1.5, r + 1.5), t.light),
    line(d`M${-r - 1.5} ${len - H * 0.1}L${r + 1.5} ${len - H * 0.1}`, t.shade, 1.2),
    circle(pt(r * 0.4, len - H * 0.05), H * 0.012, t.shade),
  ],
  rib: (len, r, t, H) => [
    fill(band(len - H * 0.1, len, r + 2, r + 1), t.shade),
    ...[-0.5, 0, 0.5].map((x) => line(d`M${x * r} ${len - H * 0.085}L${x * r} ${len - H * 0.015}`, t.deep, 1, { opacity: "0.5" })),
  ],
  seam: (len, r, t, H) => [
    line(d`M${-r} ${len - H * 0.1}L${r} ${len - H * 0.1}`, t.seam, 1.2),
    circle(pt(-r * 0.45, len - H * 0.045), H * 0.014, t.seam),
  ],
};

function drawHand(ctx: Ctx, bones: ArmBones, side: Side): string {
  const { P, skin } = ctx;
  const g = HAND_TABLE[bones.hand];
  const HL = P.hand;
  const pw = HL * 0.46;
  const fr = (pw / 8) * 1.1;
  const t = -SIGN[side] * g.thumbSide;
  const knuckleY = HL * 0.45;
  const palm = spline([
    pt(-pw * 0.38, -HL * 0.06), pt(-pw * 0.5, HL * 0.18), pt(-pw * 0.5, HL * 0.44), pt(0, HL * 0.5),
    pt(pw * 0.5, HL * 0.44), pt(pw * 0.5, HL * 0.18), pt(pw * 0.38, -HL * 0.06),
  ]);
  const fingerX = (i: number) => (t * pw * (3 - 2 * i)) / 8;
  const fingers = g.fingers.map(([splay, len], i) =>
    el("path", { d: capsule(len * HL, fr, fr * 0.88), fill: skin.base, transform: place(pt(fingerX(i), knuckleY), -t * splay) }));
  const gaps = !g.gaps ? [] : g.fingers.slice(0, 3).map(([splay, len], i) => {
    const next = g.fingers[i + 1];
    const reach = Math.min(len, next[1]) * HL * 0.8;
    return el("path", {
      d: d`M0 ${HL * 0.04}L0 ${reach}`, fill: "none", stroke: skin.shade, "stroke-width": 1.1, "stroke-linecap": "round",
      transform: place(pt((fingerX(i) + fingerX(i + 1)) / 2, knuckleY), (-t * (splay + next[0])) / 2),
    });
  });
  const thumb = el("path", {
    d: capsule(g.thumb[1] * HL, fr * 1.3, fr * 1.05), fill: skin.base,
    transform: place(pt(t * pw * 0.36, HL * 0.13), -t * g.thumb[0]),
  });
  const s = shadeSide(bones.lowerDeg + bones.handDeg);
  const shade = clipped(ctx.uid, palm, [fill(d`M${s * pw * 0.22} ${-HL}L${s * pw} ${-HL}L${s * pw} ${HL}L${s * pw * 0.22} ${HL}Z`, skin.shade)]);
  return group(undefined, [thumb, ...fingers, fill(palm, skin.base), shade, ...gaps], place(pt(0, bones.forearmLen), bones.handDeg));
}

function elbowFolds(len: number, r: number, t: Tones, inner: number): string[] {
  return [0.1, 0.22].map((back, i) =>
    line(d`M${inner * r * 0.95} ${len - r * (0.2 + back * 3)}Q${inner * r * 0.3} ${len - r * (0.5 + back * 3)} ${-inner * r * (0.1 - i * 0.3)} ${len - r * (0.3 + back * 3)}`, t.seam, 1.3, { opacity: "0.7" }));
}

export function drawArm(ctx: Ctx, side: Side, bones: ArmBones): string {
  const { P, skin, top } = ctx;
  const style = TOP_TABLE[ctx.spec.outfit.top];
  const rS = P.rShoulder + style.pad;
  const rE = P.rElbow + style.pad;
  const inner = -SIGN[side];
  const long = style.sleeve === "long";

  const upper: string[] = [];
  const lower: string[] = [];
  if (long) {
    upper.push(...segment(ctx, capsule(P.upperArm, rS, rE), P.upperArm, rS, rE, top, bones.upperDeg), ...elbowFolds(P.upperArm, rE, top, inner));
    const rCuff = P.rWrist + style.pad * 1.3;
    const sleeveLen = bones.forearmLen - P.H * 0.01;
    lower.push(
      drawHand(ctx, bones, side),
      ...segment(ctx, capsule(sleeveLen, rE, rCuff, true), sleeveLen, rE, rCuff, top, bones.lowerDeg),
      ...CUFF_TABLE[style.cuff](sleeveLen, rCuff, top, P.H),
    );
  } else {
    const sleeveLen = P.upperArm * 0.5;
    const rHem = rS + (rE - rS) * 0.5 + 1.5;
    upper.push(
      ...segment(ctx, capsule(P.upperArm, P.rShoulder * 0.9, P.rElbow), P.upperArm, P.rShoulder, P.rElbow, skin, bones.upperDeg),
      ...segment(ctx, capsule(sleeveLen, rS, rHem, true), sleeveLen, rS, rHem, top, bones.upperDeg),
      ...CUFF_TABLE[style.cuff](sleeveLen, rHem, top, P.H),
    );
    lower.push(
      drawHand(ctx, bones, side),
      ...segment(ctx, capsule(bones.forearmLen, P.rElbow, P.rWrist), bones.forearmLen, P.rElbow, P.rWrist, skin, bones.lowerDeg),
    );
  }

  return group(`arm-${side}`, [
    group(`arm-${side}-upper`, [group(undefined, upper, place(bones.shoulder, bones.upperDeg))]),
    group(`arm-${side}-lower`, [group(undefined, lower, place(bones.elbow, bones.lowerDeg))]),
  ]);
}
