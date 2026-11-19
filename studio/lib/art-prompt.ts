import type { AssetRequest } from "../tools/assets/contract";
import type { Script } from "./script-schema";

const clean = (s: string) => s.replace(/\s+/g, " ").trim().replace(/\.+$/, "");

/** The image-generation prompt for one request: the request plus the film's world, tradition and palette, so a generated picture is never generic. */
export function artPrompt(script: Script, req: AssetRequest): string {
  const { world, look } = script;
  const parts = [clean(req.description)];
  if (world) parts.push(`setting: ${clean(world.setting)}`, `in the visual tradition of ${clean(world.tradition)}`);
  parts.push(`palette ${look.ground}, ${look.ink}, ${look.accent}`);
  parts.push(req.kind === "background"
    ? "wide scene with no people and no text"
    : "one isolated object, fully in frame, plain flat background, no text");
  parts.push("flat shapes, clean edges, no watermark");
  if (world?.avoid.length) parts.push(`avoid: ${world.avoid.map(clean).join(", ")}`);
  return parts.join(". ");
}
