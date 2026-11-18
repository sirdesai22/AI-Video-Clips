import type { CharacterSpec } from "../contract";
import { drawArm } from "./draw-arm";
import { createCtx } from "./ctx";
import { hips, leg, torso } from "./body";
import { hair } from "./hair";
import { beard, face, glasses } from "./head";
import { EXPRESSION_TABLE, POSE_TABLE } from "./poses";
import { NECK_PIVOT } from "./proportions";
import { anchors, solve } from "./skeleton";
import { CANVAS, group, num, place, type Pt } from "./svg";

type PoseName = CharacterSpec["poses"][number];
type ExpressionName = CharacterSpec["expressions"][number];

export interface RenderedVariant { svg: string; anchors: Record<string, Pt> }

export function poseAnchors(spec: CharacterSpec, pose: PoseName): Record<string, Pt> {
  const ctx = createCtx(spec, spec.id);
  return anchors(solve(ctx.P, POSE_TABLE[pose]));
}

export function renderVariant(spec: CharacterSpec, pose: PoseName, expression: ExpressionName): RenderedVariant {
  const ctx = createCtx(spec, `${spec.id}-${pose}-${expression}`);
  const { P } = ctx;
  const k = solve(P, POSE_TABLE[pose]);
  const ex = EXPRESSION_TABLE[expression];
  const headAt = `${place(k.neck, k.headDeg)} translate(0 ${num(-(1 - NECK_PIVOT) * P.H)})`;
  const torsoAt = place(k.pelvis, k.lean);
  const h = hair(ctx);
  const f = face(ctx, ex);
  const body = [
    h.back ? group("hair-back", [h.back], headAt) : "",
    leg(ctx, "l", k.legs.l, k.seated),
    leg(ctx, "r", k.legs.r, k.seated),
    group(undefined, [hips(ctx, k.seated)], torsoAt),
    group(undefined, [torso(ctx, k.shoulderLift)], torsoAt),
    group("head", [f.ears, f.skull, f.features, beard(ctx), f.eyes, f.mouth, h.front, ctx.spec.glasses ? glasses(ctx) : ""], headAt),
    drawArm(ctx, "l", k.arms.l),
    drawArm(ctx, "r", k.arms.r),
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" width="${CANVAS.width}" height="${CANVAS.height}">`
    + group("character", body) + "</svg>\n";
  return { svg, anchors: anchors(k) };
}
