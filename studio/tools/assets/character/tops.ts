import type { CharacterSpec } from "../contract";

type Top = CharacterSpec["outfit"]["top"];
type Bottom = CharacterSpec["outfit"]["bottom"];
type Shoe = CharacterSpec["outfit"]["shoes"];

export type Cuff = "hem" | "band" | "rib" | "seam";
export type Collar = "crew" | "shirt" | "hood" | "lapel" | "rib";
export type Front = "none" | "buttons" | "pocket" | "open";

export interface TopStyle {
  sleeve: "long" | "short";
  cuff: Cuff;
  /** Cloth thickness in pixels, added to limb radii. */
  pad: number;
  collar: Collar;
  front: Front;
  /** Hem position in heads below the hip line. Negative tucks the top in above the hip. */
  length: number;
  ribHem: boolean;
  tucked: boolean;
}

export const TOP_TABLE: Record<Top, TopStyle> = {
  tshirt: { sleeve: "short", cuff: "hem", pad: 1.5, collar: "crew", front: "none", length: 0.12, ribHem: false, tucked: false },
  shirt: { sleeve: "long", cuff: "band", pad: 1.5, collar: "shirt", front: "buttons", length: -0.06, ribHem: false, tucked: true },
  hoodie: { sleeve: "long", cuff: "rib", pad: 4, collar: "hood", front: "pocket", length: 0.2, ribHem: true, tucked: false },
  jacket: { sleeve: "long", cuff: "seam", pad: 4, collar: "lapel", front: "open", length: 0.22, ribHem: false, tucked: false },
  sweater: { sleeve: "long", cuff: "rib", pad: 3, collar: "rib", front: "none", length: 0.14, ribHem: true, tucked: false },
};

export interface BottomStyle {
  /** How far down the leg the cloth reaches, as a fraction of thigh plus shin. 1 is the ankle. */
  reach: number;
  /** The same, seated: a skirt then lies over the thighs instead of hanging. */
  seatedReach: number;
  /** Hem radius at the ankle, as a fraction of the knee radius, for full-length legs. */
  hemFlare: number;
  pad: number;
  skirt: boolean;
  /** Visible outer side seam and pocket stitches. */
  stitch: boolean;
  cuffed: boolean;
}

export const BOTTOM_TABLE: Record<Bottom, BottomStyle> = {
  trousers: { seatedReach: 1, reach: 1, hemFlare: 0.9, pad: 3, skirt: false, stitch: false, cuffed: false },
  jeans: { seatedReach: 1, reach: 1, hemFlare: 0.82, pad: 2, skirt: false, stitch: true, cuffed: true },
  shorts: { seatedReach: 0.33, reach: 0.33, hemFlare: 1, pad: 4, skirt: false, stitch: false, cuffed: false },
  skirt: { seatedReach: 0.3, reach: 0, hemFlare: 1, pad: 0, skirt: true, stitch: false, cuffed: false },
};

export interface ShoeStyle {
  /** Sole height and shaft height above the ankle, in heads. */
  sole: number;
  shaft: number;
  /** Toe width as a multiple of the ankle radius. */
  toe: number;
  soleColor: "light" | "dark";
  laces: boolean;
  straps: boolean;
  shine: boolean;
}

export const SHOE_TABLE: Record<Shoe, ShoeStyle> = {
  sneakers: { sole: 0.07, shaft: 0.04, toe: 1.45, soleColor: "light", laces: true, straps: false, shine: false },
  boots: { sole: 0.06, shaft: 0.42, toe: 1.45, soleColor: "dark", laces: true, straps: false, shine: false },
  dress: { sole: 0.035, shaft: 0, toe: 1.3, soleColor: "dark", laces: false, straps: false, shine: true },
  sandals: { sole: 0.035, shaft: 0, toe: 1.3, soleColor: "dark", laces: false, straps: true, shine: false },
};
