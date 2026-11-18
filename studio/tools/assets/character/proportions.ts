import type { CharacterSpec } from "../contract";

type Age = CharacterSpec["age"];
type Build = CharacterSpec["build"];
type Presentation = CharacterSpec["presentation"];

interface FaceRow {
  /** Jaw half-widths (fraction of head half-width) at 72%, 87% and 97% of head height. */
  jaw: [number, number, number];
  eyeY: number;
  eyeScale: number;
  noseY: number;
  noseScale: number;
  mouthY: number;
  wrinkles: boolean;
  blush: number;
}

/** Vertical landmarks are in heads from the top of the skull. Widths and arm segments are in heads too. */
interface AgeRow {
  head: number;
  heads: number;
  shoulder: number;
  waist: number;
  hip: number;
  knee: number;
  ankle: number;
  shoulderHalf: number;
  chestHalf: number;
  waistHalf: number;
  hipHalf: number;
  headHalf: number;
  neckHalf: number;
  arm: [number, number, number];
  limb: number;
  /** How strongly presentation shows in the face and in the body at this age. Children differ a little in the face only. */
  presentation: { face: number; body: number };
  face: FaceRow;
}

export const AGE_TABLE: Record<Age, AgeRow> = {
  child: {
    head: 96, heads: 5, shoulder: 1.25, waist: 2.08, hip: 2.62, knee: 3.72, ankle: 4.75,
    shoulderHalf: 0.54, chestHalf: 0.5, waistHalf: 0.46, hipHalf: 0.26, headHalf: 0.405, neckHalf: 0.125,
    arm: [0.84, 0.7, 0.48], limb: 0.8, presentation: { face: 0.35, body: 0 },
    face: { jaw: [0.97, 0.84, 0.5], eyeY: 0.54, eyeScale: 1.22, noseY: 0.69, noseScale: 0.7, mouthY: 0.815, wrinkles: false, blush: 0.5 },
  },
  teen: {
    head: 100, heads: 6.5, shoulder: 1.37, waist: 2.55, hip: 3.34, knee: 4.8, ankle: 6.22,
    shoulderHalf: 0.69, chestHalf: 0.58, waistHalf: 0.48, hipHalf: 0.3, headHalf: 0.38, neckHalf: 0.145,
    arm: [1.22, 1.0, 0.62], limb: 0.9, presentation: { face: 0.85, body: 0.7 },
    face: { jaw: [0.93, 0.76, 0.42], eyeY: 0.51, eyeScale: 1.08, noseY: 0.67, noseScale: 0.88, mouthY: 0.8, wrinkles: false, blush: 0.35 },
  },
  adult: {
    head: 104, heads: 7.25, shoulder: 1.42, waist: 2.72, hip: 3.68, knee: 5.3, ankle: 6.95,
    shoulderHalf: 0.8, chestHalf: 0.66, waistHalf: 0.54, hipHalf: 0.33, headHalf: 0.37, neckHalf: 0.165,
    arm: [1.38, 1.12, 0.66], limb: 1, presentation: { face: 1, body: 1 },
    face: { jaw: [0.91, 0.73, 0.4], eyeY: 0.49, eyeScale: 1, noseY: 0.66, noseScale: 1, mouthY: 0.79, wrinkles: false, blush: 0.25 },
  },
  senior: {
    head: 104, heads: 7, shoulder: 1.44, waist: 2.7, hip: 3.58, knee: 5.12, ankle: 6.7,
    shoulderHalf: 0.75, chestHalf: 0.64, waistHalf: 0.56, hipHalf: 0.33, headHalf: 0.37, neckHalf: 0.155,
    arm: [1.34, 1.1, 0.66], limb: 0.96, presentation: { face: 0.9, body: 0.85 },
    face: { jaw: [0.92, 0.76, 0.42], eyeY: 0.495, eyeScale: 0.96, noseY: 0.665, noseScale: 1.05, mouthY: 0.795, wrinkles: true, blush: 0.25 },
  },
};

/** Build changes widths only, so two characters of one age stand the same height. */
export const BUILD_TABLE: Record<Build, { shoulder: number; torso: number; limb: number }> = {
  slim: { shoulder: 0.94, torso: 0.88, limb: 0.88 },
  average: { shoulder: 1, torso: 1, limb: 1 },
  sturdy: { shoulder: 1.08, torso: 1.22, limb: 1.15 },
};

/**
 * Presentation reshapes the figure without moving a joint, so every anchor and pose stays where it is.
 * Ratios multiply the age row; brow arch and drop are in heads; lashes, lips, tint and bust are strengths.
 * Neutral is the identity, and the age row's weights blend each value toward it.
 */
interface PresentationFace {
  jaw: [number, number, number];
  eyeScale: number;
  noseScale: number;
  browWeight: number;
  browArch: number;
  browDrop: number;
  lashes: number;
  lowerLip: number;
  upperLip: number;
  lipTint: number;
}

interface PresentationBody { neck: number; chest: number; waist: number; arm: number; leg: number; hip: number; bust: number }

interface PresentationRow { face: PresentationFace; body: PresentationBody }

export const PRESENTATION_TABLE: Record<Presentation, PresentationRow> = {
  neutral: {
    face: { jaw: [1, 1, 1], eyeScale: 1, noseScale: 1, browWeight: 1, browArch: 0, browDrop: 0, lashes: 0, lowerLip: 1, upperLip: 0, lipTint: 0 },
    body: { neck: 1, chest: 1, waist: 1, arm: 1, leg: 1, hip: 1, bust: 0 },
  },
  feminine: {
    face: { jaw: [0.97, 0.92, 0.82], eyeScale: 1.07, noseScale: 0.88, browWeight: 0.68, browArch: 0.012, browDrop: -0.006, lashes: 1, lowerLip: 1.5, upperLip: 1, lipTint: 0.4 },
    body: { neck: 0.84, chest: 0.97, waist: 0.87, arm: 0.82, leg: 1.06, hip: 1.22, bust: 1 },
  },
  masculine: {
    face: { jaw: [1.03, 1.08, 1.25], eyeScale: 0.94, noseScale: 1.08, browWeight: 1.45, browArch: -0.008, browDrop: 0.01, lashes: 0, lowerLip: 0.75, upperLip: 0, lipTint: 0 },
    body: { neck: 1.2, chest: 1.1, waist: 1.02, arm: 1.12, leg: 1, hip: 0.88, bust: 0 },
  },
};

/** Interpolates every number from `from` (at w = 0) to `row` (at w = 1). */
function blend<T>(from: T, row: T, w: number): T {
  if (typeof row === "number") return ((from as number) + (row - (from as number)) * w) as T;
  if (Array.isArray(row)) return row.map((v, i) => blend((from as unknown[])[i], v, w)) as T;
  return Object.fromEntries(Object.entries(row as object).map(([k, v]) => [k, blend((from as Record<string, unknown>)[k], v, w)])) as T;
}

/** Limb radii in heads for an average adult, at each joint. */
const LIMB_RADIUS = { shoulder: 0.19, elbow: 0.145, wrist: 0.1, hip: 0.275, knee: 0.185, ankle: 0.12 };

/** Where the head pivots on the neck, above the chin, in heads. */
export const NECK_PIVOT = 0.08;

export interface Proportions {
  H: number;
  height: number;
  headHalf: number;
  neckHalf: number;
  neckLen: number;
  spine: number;
  waistUp: number;
  shoulderHalf: number;
  chestHalf: number;
  waistHalf: number;
  hipHalf: number;
  upperArm: number;
  forearm: number;
  hand: number;
  rShoulder: number;
  rElbow: number;
  rWrist: number;
  thigh: number;
  shin: number;
  footH: number;
  rHip: number;
  rKnee: number;
  rAnkle: number;
  /** Strength of the soft fold under the chest, 0 for none. */
  bust: number;
  face: Face;
}

export type Face = FaceRow & PresentationFace;

export function proportions(age: Age, build: Build, presentation: Presentation): Proportions {
  const a = AGE_TABLE[age];
  const b = BUILD_TABLE[build];
  const neutral = PRESENTATION_TABLE.neutral;
  const pf = blend(neutral.face, PRESENTATION_TABLE[presentation].face, a.presentation.face);
  const pb = blend(neutral.body, PRESENTATION_TABLE[presentation].body, a.presentation.body);
  const H = a.head;
  const limb = H * a.limb * b.limb;
  const arm = limb * pb.arm;
  const leg = limb * pb.leg;
  return {
    H,
    height: H * a.heads,
    headHalf: H * a.headHalf,
    neckHalf: H * a.neckHalf * (1 + (b.torso - 1) * 0.5) * pb.neck,
    neckLen: H * (a.shoulder - 1 + NECK_PIVOT),
    spine: H * (a.hip - a.shoulder),
    waistUp: H * (a.hip - a.waist),
    shoulderHalf: H * a.shoulderHalf * b.shoulder,
    chestHalf: H * a.chestHalf * b.torso * pb.chest,
    waistHalf: H * a.waistHalf * b.torso * pb.waist,
    hipHalf: H * a.hipHalf * (1 + (b.torso - 1) * 0.5),
    upperArm: H * a.arm[0],
    forearm: H * a.arm[1],
    hand: H * a.arm[2],
    rShoulder: arm * LIMB_RADIUS.shoulder,
    rElbow: arm * LIMB_RADIUS.elbow,
    rWrist: arm * LIMB_RADIUS.wrist,
    thigh: H * (a.knee - a.hip),
    shin: H * (a.ankle - a.knee),
    footH: H * (a.heads - a.ankle),
    rHip: leg * pb.hip * LIMB_RADIUS.hip,
    rKnee: leg * LIMB_RADIUS.knee,
    rAnkle: leg * LIMB_RADIUS.ankle,
    bust: pb.bust,
    face: {
      ...a.face,
      ...pf,
      jaw: [a.face.jaw[0] * pf.jaw[0], a.face.jaw[1] * pf.jaw[1], a.face.jaw[2] * pf.jaw[2]],
      eyeScale: a.face.eyeScale * pf.eyeScale,
      noseScale: a.face.noseScale * pf.noseScale,
    },
  };
}
