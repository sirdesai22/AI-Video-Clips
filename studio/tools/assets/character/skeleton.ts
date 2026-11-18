import { NECK_PIVOT, type Proportions } from "./proportions";
import type { HandShape, Pose } from "./poses";
import { CANVAS, add, pt, rotate, type Pt } from "./svg";

/** `l` is the viewer's left, so anchors and group ids read the way the frame is seen. */
export const SIDES = ["l", "r"] as const;
export type Side = (typeof SIDES)[number];
export const SIGN: Record<Side, -1 | 1> = { l: -1, r: 1 };

export interface ArmBones {
  shoulder: Pt;
  elbow: Pt;
  wrist: Pt;
  forearmLen: number;
  /** Screen rotation of each segment's local frame, whose +y runs down the bone. */
  upperDeg: number;
  lowerDeg: number;
  handDeg: number;
  hand: HandShape;
}

export interface LegBones {
  hip: Pt;
  knee: Pt;
  ankle: Pt;
  thighLen: number;
  upperDeg: number;
  lowerDeg: number;
  footDeg: number;
  /** Screen direction the toe points, 1 for the viewer's right. */
  toe: 1 | -1;
}

export interface Skeleton {
  pelvis: Pt;
  lean: number;
  shoulderLift: number;
  neck: Pt;
  headDeg: number;
  headTop: Pt;
  seated: boolean;
  arms: Record<Side, ArmBones>;
  legs: Record<Side, LegBones>;
}

const bone = (len: number, deg: number): Pt => rotate(pt(0, len), deg);

export function solve(P: Proportions, pose: Pose): Skeleton {
  const legAt = (side: Side, origin: Pt): LegBones => {
    const s = SIGN[side];
    const leg = pose.legs[side];
    const thighLen = P.thigh * (leg.foreshorten ?? 1);
    const hip = add(origin, pt(s * P.hipHalf, 0));
    const knee = add(hip, bone(thighLen, -s * leg.upper));
    const ankle = add(knee, bone(P.shin, -s * leg.lower));
    const toe = leg.toe ?? s;
    return { hip, knee, ankle, thighLen, upperDeg: -s * leg.upper, lowerDeg: -s * leg.lower, footDeg: toe * (leg.lift ?? 0), toe };
  };

  const lowestAnkle = Math.max(...SIDES.map((side) => legAt(side, pt(0, 0)).ankle.y));
  const pelvis = pt(CANVAS.centerX, CANVAS.baseline - P.footH - lowestAnkle);
  const shoulderLift = pose.shrug * P.H;
  const onTorso = (local: Pt): Pt => add(pelvis, rotate(local, pose.lean));

  const armAt = (side: Side): ArmBones => {
    const s = SIGN[side];
    const arm = pose.arms[side];
    const upperDeg = pose.lean - s * arm.upper;
    const lowerDeg = pose.lean - s * arm.lower;
    const shoulder = onTorso(pt(s * P.shoulderHalf, -P.spine - shoulderLift));
    const elbow = add(shoulder, bone(P.upperArm, upperDeg));
    const forearmLen = P.forearm * (arm.foreshorten ?? 1);
    const wrist = add(elbow, bone(forearmLen, lowerDeg));
    return { shoulder, elbow, wrist, forearmLen, upperDeg, lowerDeg, handDeg: -s * (arm.turn ?? 0), hand: arm.hand };
  };

  const neck = onTorso(pt(0, -P.spine - P.neckLen));
  const headDeg = pose.lean + pose.headTilt;
  return {
    pelvis,
    lean: pose.lean,
    shoulderLift,
    neck,
    headDeg,
    headTop: add(neck, rotate(pt(0, -(1 - NECK_PIVOT) * P.H), headDeg)),
    seated: pose.seated,
    arms: { l: armAt("l"), r: armAt("r") },
    legs: { l: legAt("l", pelvis), r: legAt("r", pelvis) },
  };
}

const round = (p: Pt): Pt => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

/** Joint pivots in canvas pixels. The names are the contract between the kit and the builder. */
export function anchors(k: Skeleton): Record<string, Pt> {
  const out: Record<string, Pt> = {
    neck: k.neck,
    "head-top": k.headTop,
    feet: pt(CANVAS.centerX, CANVAS.baseline),
  };
  for (const side of SIDES) {
    out[`shoulder-${side}`] = k.arms[side].shoulder;
    out[`elbow-${side}`] = k.arms[side].elbow;
    out[`wrist-${side}`] = k.arms[side].wrist;
    out[`hip-${side}`] = k.legs[side].hip;
    out[`knee-${side}`] = k.legs[side].knee;
    out[`ankle-${side}`] = k.legs[side].ankle;
  }
  return Object.fromEntries(Object.keys(out).sort().map((name) => [name, round(out[name])]));
}
