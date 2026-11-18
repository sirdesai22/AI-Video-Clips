import type { CharacterSpec } from "../contract";
import { tones, type Tones } from "./color";
import { proportions, type Proportions } from "./proportions";
import { clipped, d, fill, type Uid } from "./svg";

export interface Ctx {
  spec: CharacterSpec;
  P: Proportions;
  skin: Tones;
  hair: Tones;
  top: Tones;
  bottom: Tones;
  shoe: Tones;
  uid: Uid;
}

export function createCtx(spec: CharacterSpec, idPrefix: string): Ctx {
  let n = 0;
  return {
    spec,
    P: proportions(spec.age, spec.build, spec.presentation),
    skin: tones(spec.skin),
    hair: tones(spec.hair.color),
    top: tones(spec.outfit.topColor),
    bottom: tones(spec.outfit.bottomColor),
    shoe: tones(spec.outfit.shoeColor),
    uid: () => `${idPrefix}-c${n++}`,
  };
}

/** The light comes from the upper left, so the shaded side of a rotated segment depends on its screen angle. */
export function shadeSide(deg: number): 1 | -1 {
  const a = (deg * Math.PI) / 180;
  return Math.cos(a) + 0.35 * Math.sin(a) >= 0 ? 1 : -1;
}

/** A limb segment in two tones: the base shape plus a shade strip down the side away from the light. */
export function segment(ctx: Ctx, shape: string, len: number, r0: number, r1: number, t: Tones, deg: number): string[] {
  const s = shadeSide(deg);
  const strip = d`M${s * r0 * 0.3} ${-r0 - 2}L${s * (r0 + 6)} ${-r0 - 2}L${s * (r1 + 6)} ${len + r1 + 2}L${s * r1 * 0.3} ${len + r1 + 2}Z`;
  return [fill(shape, t.base), clipped(ctx.uid, shape, [fill(strip, t.shade)])];
}
