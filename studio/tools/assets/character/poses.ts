import type { CharacterSpec } from "../contract";

type PoseName = CharacterSpec["poses"][number];
type ExpressionName = CharacterSpec["expressions"][number];

export const HAND_SHAPES = ["relaxed", "open", "point", "grip"] as const;
export type HandShape = (typeof HAND_SHAPES)[number];

/**
 * Angles are degrees from straight down. Positive swings the limb away from the body's midline,
 * negative swings it across the body. `lower` is the absolute angle of the forearm or shin, not the bend.
 */
export interface ArmPose { upper: number; lower: number; hand: HandShape; turn?: number }
/** `foreshorten` shortens the thigh for a leg that comes toward the viewer. `lift` tips the toe down. */
export interface LegPose { upper: number; lower: number; foreshorten?: number; lift?: number }

export interface Pose {
  /** Torso lean in degrees, positive toward the viewer's right. */
  lean: number;
  headTilt: number;
  /** Shoulder raise in heads. */
  shrug: number;
  seated: boolean;
  arms: { l: ArmPose; r: ArmPose };
  legs: { l: LegPose; r: LegPose };
}

const REST_ARM: ArmPose = { upper: 7, lower: 3, hand: "relaxed" };
const REST_LEG: LegPose = { upper: 4, lower: 1 };

export const POSE_TABLE: Record<PoseName, Pose> = {
  stand: {
    lean: 0, headTilt: 0, shrug: 0, seated: false,
    arms: { l: REST_ARM, r: REST_ARM },
    legs: { l: REST_LEG, r: REST_LEG },
  },
  walk: {
    lean: 2, headTilt: -1, shrug: 0, seated: false,
    arms: { l: { upper: 16, lower: -22, hand: "relaxed" }, r: { upper: 20, lower: 30, hand: "relaxed" } },
    legs: { l: { upper: 13, lower: 9 }, r: { upper: 7, lower: -16, foreshorten: 0.9, lift: 26 } },
  },
  point: {
    lean: -2, headTilt: 4, shrug: 0, seated: false,
    arms: { l: REST_ARM, r: { upper: 42, lower: 128, hand: "point" } },
    legs: { l: REST_LEG, r: { upper: 7, lower: 3 } },
  },
  hold: {
    lean: 0, headTilt: 0, shrug: 0, seated: false,
    arms: { l: { upper: 14, lower: -68, hand: "grip", turn: -20 }, r: { upper: 14, lower: -68, hand: "grip", turn: -20 } },
    legs: { l: REST_LEG, r: REST_LEG },
  },
  sit: {
    lean: 0, headTilt: 0, shrug: 0, seated: true,
    arms: { l: { upper: 12, lower: -24, hand: "relaxed" }, r: { upper: 12, lower: -24, hand: "relaxed" } },
    legs: { l: { upper: 16, lower: 2, foreshorten: 0.36 }, r: { upper: 16, lower: 2, foreshorten: 0.36 } },
  },
  wave: {
    lean: 1, headTilt: 3, shrug: 0, seated: false,
    arms: { l: REST_ARM, r: { upper: 52, lower: 166, hand: "open" } },
    legs: { l: REST_LEG, r: REST_LEG },
  },
  think: {
    lean: 0, headTilt: 5, shrug: 0, seated: false,
    arms: { l: { upper: 12, lower: -84, hand: "grip" }, r: { upper: 6, lower: -158, hand: "point", turn: 12 } },
    legs: { l: REST_LEG, r: { upper: 7, lower: 4 } },
  },
  shrug: {
    lean: 0, headTilt: -5, shrug: 0.09, seated: false,
    arms: { l: { upper: 22, lower: 112, hand: "open", turn: -30 }, r: { upper: 22, lower: 112, hand: "open", turn: -30 } },
    legs: { l: REST_LEG, r: REST_LEG },
  },
};

/**
 * Per finger: [splay in degrees toward the thumb, length as a fraction of the hand].
 * Order is index, middle, ring, little. `thumbSide` is 1 when the thumb sits toward the body on a hanging arm.
 */
export interface HandGeometry {
  fingers: [[number, number], [number, number], [number, number], [number, number]];
  thumb: [number, number];
  thumbSide: 1 | -1;
}

export const HAND_TABLE: Record<HandShape, HandGeometry> = {
  relaxed: { fingers: [[5, 0.37], [1, 0.42], [-3, 0.39], [-7, 0.3]], thumb: [22, 0.32], thumbSide: 1 },
  open: { fingers: [[15, 0.46], [4, 0.52], [-7, 0.48], [-20, 0.38]], thumb: [58, 0.36], thumbSide: -1 },
  point: { fingers: [[2, 0.52], [0, 0.17], [-2, 0.16], [-4, 0.14]], thumb: [30, 0.22], thumbSide: -1 },
  grip: { fingers: [[4, 0.24], [1, 0.26], [-2, 0.25], [-5, 0.21]], thumb: [38, 0.3], thumbSide: 1 },
};

/** Offsets are in heads. Brow values move the inner and outer ends down when positive. */
export interface Expression {
  brow: { inner: number; outer: number; arch: number };
  eye: { open: number; lower: number; iris: number };
  mouth: { width: number; curve: number; open: number; teeth: boolean };
}

export const EXPRESSION_TABLE: Record<ExpressionName, Expression> = {
  neutral: {
    brow: { inner: 0, outer: 0, arch: 0.012 },
    eye: { open: 1, lower: 0.75, iris: 1 },
    mouth: { width: 0.1, curve: 0.012, open: 0, teeth: false },
  },
  smile: {
    brow: { inner: -0.01, outer: -0.004, arch: 0.02 },
    eye: { open: 0.92, lower: 0.35, iris: 1 },
    mouth: { width: 0.145, curve: 0.04, open: 0.06, teeth: true },
  },
  worried: {
    brow: { inner: -0.04, outer: 0.022, arch: 0 },
    eye: { open: 1.08, lower: 0.9, iris: 0.95 },
    mouth: { width: 0.085, curve: -0.026, open: 0, teeth: false },
  },
  surprised: {
    brow: { inner: -0.045, outer: -0.035, arch: 0.03 },
    eye: { open: 1.4, lower: 1.1, iris: 0.85 },
    mouth: { width: 0.05, curve: 0, open: 0.08, teeth: false },
  },
  determined: {
    brow: { inner: 0.032, outer: -0.02, arch: 0 },
    eye: { open: 0.78, lower: 0.6, iris: 1 },
    mouth: { width: 0.105, curve: -0.006, open: 0, teeth: false },
  },
};
