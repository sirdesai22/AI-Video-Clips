import { z } from "zod";
import type { Recipe } from "./recipes";
import type { Format } from "./types";
import {
  AGES, ASSET_REQUEST_KINDS, AssetRequestSchema, BEARDS, BOTTOMS, BUILDS, CastMemberSchema, EXPRESSIONS,
  HAIR_STYLES, HEADWEAR, JEWELRY, MARKS, MODERN_BOTTOMS, MODERN_SHOES, MODERN_TOPS, POSES, PRESENTATIONS, SHOES,
  SceneCastSchema, TOPS,
} from "../tools/assets/contract";

export const SceneSchema = z.object({
  spoken: z.string(),
  onScreen: z.string().min(1),
  visual: z.string().min(1),
  estSeconds: z.number().positive(),
  motion: z.string().optional(),
  transition: z.string().optional(),
  block: z.string().optional(),
  appear: z.array(SceneCastSchema).default([]),
});

export const MAX_CAST = 4;
export const MAX_ASSET_REQUESTS = 8;

/** A Kokoro voice id such as "am_michael". */
export const VOICE_RE = /^[a-z]{2}_[a-z0-9]+$/;

const Hex = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "must be a hex colour like #1D5AA6");

export const LookSchema = z.object({
  ground: Hex,
  ink: Hex,
  accent: Hex,
  type: z.string().min(1),
  captionStyle: z.string().min(1),
  voiceTone: z.string().min(1),
  musicMood: z.string().min(1),
});

export const ConceptSchema = z.object({
  device: z.string().min(1),
  form: z.string().min(1),
  spectacle: z.string().min(1),
});

export const PERIODS = ["pre-modern", "modern"] as const;

/** The film's visual world, fixed before any person or picture is made. Scripts saved before it existed lack it. */
export const WorldSchema = z.object({
  period: z.enum(PERIODS),
  setting: z.string().min(1).max(200),
  tradition: z.string().min(1).max(240),
  motifs: z.array(z.string().min(1).max(80)).min(2).max(8),
  avoid: z.array(z.string().min(1).max(80)).max(8).default([]),
  research: z.string().min(1).max(500),
});

export const ScriptSchema = z.object({
  title: z.string().min(1),
  idea: z.string().min(1),
  angle: z.string(),
  voice: z.string().regex(VOICE_RE, "must be a Kokoro voice id like am_michael"),
  look: LookSchema,
  concept: ConceptSchema,
  world: WorldSchema.optional(),
  estSeconds: z.number().positive(),
  cast: z.array(CastMemberSchema).max(MAX_CAST).default([]),
  assetRequests: z.array(AssetRequestSchema).max(MAX_ASSET_REQUESTS).default([]),
  scenes: z.array(SceneSchema).min(1),
  sources: z.array(z.object({ url: z.string(), ok: z.boolean(), note: z.string().optional() })),
  claims: z.array(z.object({ text: z.string(), sceneIndex: z.number().int().min(0), source: z.string().nullable() })),
});

export type Script = z.infer<typeof ScriptSchema>;
export type Scene = z.infer<typeof SceneSchema>;

export const SPOKEN_MAX_WORDS = 19;
export const LIMITS = {
  reel: { onScreenWords: 6 },
  landscape: { onScreenWords: 10 },
} as const;

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

function castErrors(s: Script): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const ids = [...s.cast.map((c) => ["cast", c.id]), ...s.assetRequests.map((r) => ["assetRequests", r.id])];
  ids.forEach(([where, id], i) => {
    if (seen.has(id)) errors.push(`${where}.${i}.id: "${id}" is used twice; ids are unique across cast and assetRequests`);
    seen.add(id);
  });
  const castIds = new Set(s.cast.map((c) => c.id));
  const used = new Set<string>();
  s.scenes.forEach((sc, i) => sc.appear.forEach((a, j) => {
    used.add(a.ref);
    if (!castIds.has(a.ref)) errors.push(`scenes.${i}.appear.${j}.ref: "${a.ref}" is not a cast id`);
  }));
  s.cast.forEach((c, i) => {
    if (!used.has(c.id)) errors.push(`cast.${i}: "${c.id}" appears in no scene`);
  });
  return errors;
}

/** A pre-modern world has no jeans or sneakers: every person must wear something that world could make. */
function worldErrors(s: Script): string[] {
  if (s.world?.period !== "pre-modern") return [];
  const errors: string[] = [];
  const era = (list: readonly string[], modern: readonly string[]) => list.filter((x) => !modern.includes(x)).join(", ");
  s.cast.forEach((c, i) => {
    const at = `cast.${i}`;
    if (MODERN_TOPS.includes(c.outfit.top)) errors.push(`${at}.outfit.top: "${c.outfit.top}" is modern clothing but the world is pre-modern; use one of ${era(TOPS, MODERN_TOPS)}`);
    if (MODERN_BOTTOMS.includes(c.outfit.bottom)) errors.push(`${at}.outfit.bottom: "${c.outfit.bottom}" is modern clothing but the world is pre-modern; use one of ${era(BOTTOMS, MODERN_BOTTOMS)}`);
    if (MODERN_SHOES.includes(c.outfit.shoes)) errors.push(`${at}.outfit.shoes: "${c.outfit.shoes}" is modern footwear but the world is pre-modern; use one of ${era(SHOES, MODERN_SHOES)}`);
    if (c.glasses) errors.push(`${at}.glasses: no glasses in a pre-modern world`);
    if (!c.iconography?.trim()) errors.push(`${at}.iconography: describe how "${c.id}" is traditionally shown (skin, garments, headwear, held objects, symbols) in one sentence`);
  });
  return errors;
}

export function validateScript(
  raw: unknown,
  ctx: { format: Format; recipe: Recipe },
): { ok: true; script: Script } | { ok: false; errors: string[] } {
  const parsed = ScriptSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  }
  const s = parsed.data;
  const { recipe } = ctx;
  const lim = LIMITS[ctx.format];
  const errors: string[] = [];
  if (s.scenes.length < recipe.scenes.min || s.scenes.length > recipe.scenes.max) {
    errors.push(`scenes: need ${recipe.scenes.min}-${recipe.scenes.max} scenes, got ${s.scenes.length}`);
  }
  if (recipe.angles.length ? !recipe.angles.includes(s.angle) : s.angle !== "") {
    errors.push(recipe.angles.length
      ? `angle: must be one of ${recipe.angles.join(", ")}`
      : "angle: must be empty for this video type");
  }
  s.scenes.forEach((sc, i) => {
    const sw = words(sc.spoken);
    if (recipe.narration) {
      if (sw === 0) errors.push(`scenes.${i}.spoken: must not be empty`);
      if (sw > SPOKEN_MAX_WORDS) errors.push(`scenes.${i}.spoken: ${sw} words, max ${SPOKEN_MAX_WORDS}`);
    } else if (sw > 0) {
      errors.push(`scenes.${i}.spoken: must be empty (this video type has no narration)`);
    }
    const ow = words(sc.onScreen);
    if (ow > lim.onScreenWords) errors.push(`scenes.${i}.onScreen: ${ow} words, max ${lim.onScreenWords}`);
    if (recipe.narration && norm(sc.onScreen) === norm(sc.spoken)) errors.push(`scenes.${i}.onScreen: must not repeat the spoken line`);
  });
  errors.push(...castErrors(s), ...worldErrors(s));
  s.claims.forEach((c, i) => {
    if (c.sceneIndex >= s.scenes.length) errors.push(`claims.${i}.sceneIndex: no scene ${c.sceneIndex}`);
  });
  return errors.length ? { ok: false, errors } : { ok: true, script: s };
}

const HEX = "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$";
const HEX6 = "^#[0-9a-fA-F]{6}$";
const SLUG = "^[a-z][a-z0-9-]{1,31}$";
const strictObject = (required: string[], properties: Record<string, unknown>) =>
  ({ type: "object", additionalProperties: false, required, properties }) as const;
const oneOf = (values: readonly string[]) => ({ type: "string", enum: [...values] }) as const;
const hex6 = { type: "string", pattern: HEX6 } as const;

const worldJsonSchema = strictObject(
  ["period", "setting", "tradition", "motifs", "avoid", "research"],
  {
    period: oneOf(PERIODS),
    setting: { type: "string" },
    tradition: { type: "string" },
    motifs: { type: "array", maxItems: 8, items: { type: "string" } },
    avoid: { type: "array", maxItems: 8, items: { type: "string" } },
    research: { type: "string" },
  },
);

const castMemberJsonSchema = strictObject(
  ["id", "role", "age", "build", "skin", "hair", "outfit"],
  {
    id: { type: "string", pattern: SLUG },
    role: { type: "string" },
    age: oneOf(AGES),
    build: oneOf(BUILDS),
    presentation: oneOf(PRESENTATIONS),
    skin: hex6,
    hair: strictObject(["style", "color"], { style: oneOf(HAIR_STYLES), color: hex6 }),
    beard: oneOf(BEARDS),
    glasses: { type: "boolean" },
    headwear: oneOf(HEADWEAR),
    jewelry: oneOf(JEWELRY),
    mark: oneOf(MARKS),
    halo: { type: "boolean" },
    iconography: { type: "string" },
    outfit: strictObject(
      ["top", "bottom", "shoes", "topColor", "bottomColor", "shoeColor"],
      { top: oneOf(TOPS), bottom: oneOf(BOTTOMS), shoes: oneOf(SHOES), topColor: hex6, bottomColor: hex6, shoeColor: hex6 },
    ),
  },
);
const assetRequestJsonSchema = strictObject(
  ["id", "kind", "description"],
  { id: { type: "string", pattern: SLUG }, kind: oneOf(ASSET_REQUEST_KINDS), description: { type: "string" } },
);
const appearJsonSchema = strictObject(
  ["ref", "pose", "expression"],
  { ref: { type: "string", pattern: SLUG }, pose: oneOf(POSES), expression: oneOf(EXPRESSIONS) },
);

/** JSON Schema handed to `claude -p --json-schema`. Keep in sync with ScriptSchema. */
export const scriptJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "idea", "angle", "voice", "look", "concept", "world", "estSeconds", "scenes", "sources", "claims"],
  properties: {
    title: { type: "string" },
    idea: { type: "string" },
    angle: { type: "string" },
    voice: { type: "string", pattern: "^[a-z]{2}_[a-z0-9]+$", enum: ["am_michael", "am_adam", "af_heart", "af_nova", "af_sky", "bm_george", "bf_emma", "bf_isabella"] },
    look: {
      type: "object",
      additionalProperties: false,
      required: ["ground", "ink", "accent", "type", "captionStyle", "voiceTone", "musicMood"],
      properties: {
        ground: { type: "string", pattern: HEX },
        ink: { type: "string", pattern: HEX },
        accent: { type: "string", pattern: HEX },
        type: { type: "string" },
        captionStyle: { type: "string" },
        voiceTone: { type: "string" },
        musicMood: { type: "string" },
      },
    },
    concept: {
      type: "object",
      additionalProperties: false,
      required: ["device", "form", "spectacle"],
      properties: { device: { type: "string" }, form: { type: "string" }, spectacle: { type: "string" } },
    },
    world: worldJsonSchema,
    estSeconds: { type: "number" },
    cast: { type: "array", maxItems: MAX_CAST, items: castMemberJsonSchema },
    assetRequests: { type: "array", maxItems: MAX_ASSET_REQUESTS, items: assetRequestJsonSchema },
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["spoken", "onScreen", "visual", "estSeconds"],
        properties: {
          spoken: { type: "string" },
          onScreen: { type: "string" },
          visual: { type: "string" },
          estSeconds: { type: "number" },
          motion: { type: "string" },
          transition: { type: "string" },
          block: { type: "string" },
          appear: { type: "array", items: appearJsonSchema },
        },
      },
    },
    sources: {
      type: "array",
      items: {
        type: "object",
        required: ["url", "ok"],
        properties: { url: { type: "string" }, ok: { type: "boolean" }, note: { type: "string" } },
      },
    },
    claims: {
      type: "array",
      items: {
        type: "object",
        required: ["text", "sceneIndex", "source"],
        properties: {
          text: { type: "string" },
          sceneIndex: { type: "integer" },
          source: { type: ["string", "null"] },
        },
      },
    },
  },
} as const;

/** Pull the script object out of `claude -p --output-format json` output. */
export function extractScript(result: unknown): unknown {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  if (r.structured_output && typeof r.structured_output === "object") return r.structured_output;
  if (typeof r.result === "string") {
    const t = r.result;
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
    }
  }
  return null;
}
