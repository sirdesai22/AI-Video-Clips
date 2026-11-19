import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const slug = z.string().regex(/^[a-z][a-z0-9-]{1,31}$/);

export const POSES = ["stand", "walk", "point", "hold", "sit", "wave", "think", "shrug"] as const;
export const EXPRESSIONS = ["neutral", "smile", "worried", "surprised", "determined"] as const;
export const HAIR_STYLES = ["bald", "buzz", "short", "side-part", "curly", "afro", "long", "ponytail"] as const;
export const AGES = ["child", "teen", "adult", "senior"] as const;
export const BUILDS = ["slim", "average", "sturdy"] as const;
export const TOPS = ["tshirt", "shirt", "hoodie", "jacket", "sweater", "kurta", "robe", "tunic", "bare"] as const;
export const BOTTOMS = ["trousers", "jeans", "shorts", "skirt", "dhoti", "long-skirt"] as const;
export const SHOES = ["sneakers", "boots", "dress", "sandals", "barefoot"] as const;
export const HEADWEAR = ["none", "crown", "turban", "circlet"] as const;
export const JEWELRY = ["none", "simple", "ornate"] as const;
export const MARKS = ["none", "tilak", "bindi"] as const;

/** Wardrobe that only exists in a contemporary or recent setting. A pre-modern world may not use it. */
export const MODERN_TOPS: readonly string[] = ["tshirt", "shirt", "hoodie", "jacket", "sweater"];
export const MODERN_BOTTOMS: readonly string[] = ["trousers", "jeans", "shorts"];
export const MODERN_SHOES: readonly string[] = ["sneakers", "boots", "dress"];
export const BEARDS = ["none", "stubble", "short", "full"] as const;
export const PRESENTATIONS = ["feminine", "masculine", "neutral"] as const;

export const CastMemberSchema = z.object({
  id: slug,
  role: z.string().min(1).max(120),
  age: z.enum(AGES),
  build: z.enum(BUILDS),
  presentation: z.enum(PRESENTATIONS).default("neutral"),
  skin: hex,
  hair: z.object({ style: z.enum(HAIR_STYLES), color: hex }),
  beard: z.enum(BEARDS).default("none"),
  glasses: z.boolean().default(false),
  headwear: z.enum(HEADWEAR).default("none"),
  jewelry: z.enum(JEWELRY).default("none"),
  mark: z.enum(MARKS).default("none"),
  halo: z.boolean().default(false),
  /** The figure's canonical look in one sentence: skin, garments, headwear, held items, symbols. Not drawn; it steers QA and AI prompts. */
  iconography: z.string().max(300).optional(),
  outfit: z.object({
    top: z.enum(TOPS),
    bottom: z.enum(BOTTOMS),
    shoes: z.enum(SHOES),
    topColor: hex,
    bottomColor: hex,
    shoeColor: hex,
  }),
});

export const CharacterSpecSchema = CastMemberSchema.extend({
  poses: z.array(z.enum(POSES)).min(1),
  expressions: z.array(z.enum(EXPRESSIONS)).min(1),
});

export const SceneCastSchema = z.object({
  ref: slug,
  pose: z.enum(POSES),
  expression: z.enum(EXPRESSIONS),
});

export const ASSET_REQUEST_KINDS = ["prop", "background", "icon", "logo"] as const;
export const AssetRequestSchema = z.object({
  id: slug,
  kind: z.enum(ASSET_REQUEST_KINDS),
  description: z.string().min(3).max(200),
});

export const PROVIDERS = [
  "kit", "icons", "procedural", "logo-cascade", "heygen-search", "heygen-generate", "local-flux",
] as const;

export const AssetFileSchema = z.object({
  path: z.string().regex(/^assets\/[\w./-]+$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.enum(["svg", "png", "jpg", "webp"]),
});

export const AnchorSchema = z.object({ x: z.number(), y: z.number() });

export const CharacterAssetSchema = z.object({
  kind: z.literal("character"),
  id: slug,
  spec: CharacterSpecSchema,
  rig: z.string().regex(/^assets\/[\w./-]+$/),
  variants: z.array(z.object({
    pose: z.enum(POSES),
    expression: z.enum(EXPRESSIONS),
    file: AssetFileSchema,
    anchors: z.record(z.string(), AnchorSchema),
  })).min(1),
});

export const ImageAssetSchema = z.object({
  kind: z.enum(ASSET_REQUEST_KINDS),
  id: slug,
  description: z.string(),
  provider: z.enum(PROVIDERS),
  license: z.string(),
  credit: z.string().optional(),
  status: z.enum(["ready", "unavailable"]),
  reason: z.string().optional(),
  file: AssetFileSchema.optional(),
}).refine((a) => a.status === "unavailable" || a.file !== undefined, { message: "a ready asset needs a file" });

export const AssetSchema = z.union([CharacterAssetSchema, ImageAssetSchema]);
export const AssetManifestSchema = z.object({ version: z.literal(1), assets: z.array(AssetSchema) });

export type CastMember = z.infer<typeof CastMemberSchema>;
export type CharacterSpec = z.infer<typeof CharacterSpecSchema>;
export type SceneCast = z.infer<typeof SceneCastSchema>;
export type AssetRequest = z.infer<typeof AssetRequestSchema>;
export type CharacterAsset = z.infer<typeof CharacterAssetSchema>;
export type ImageAsset = z.infer<typeof ImageAssetSchema>;
export type Asset = z.infer<typeof AssetSchema>;
export type AssetManifest = z.infer<typeof AssetManifestSchema>;

export interface CommandContext {
  cwd: string;
  env: NodeJS.ProcessEnv;
  log: (line: string) => void;
}

/** Resolves to the process exit code. */
export type Command = (args: string[], ctx: CommandContext) => Promise<number>;
