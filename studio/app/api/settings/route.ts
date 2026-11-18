import { deleteSetting, getSetting, setSetting } from "@/lib/db";
import { heygenStatus } from "@/lib/heygen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const force = q.get("recheck") === "1";
  return Response.json({
    heygen: q.get("heygen") === "0" ? "unknown" : await heygenStatus(force),
    defaultVoice: getSetting("default_voice") ?? "",
    defaultFormat: ((f) => (f === "explainer" ? "landscape" : f))(getSetting("default_format") ?? "reel"),
    model: getSetting("model") ?? "",
    assetAi: getSetting("asset_ai") === "1",
  });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof b.defaultVoice === "string") {
    if (b.defaultVoice) setSetting("default_voice", b.defaultVoice);
    else deleteSetting("default_voice");
  }
  if (b.defaultFormat === "reel" || b.defaultFormat === "landscape") setSetting("default_format", b.defaultFormat);
  if (typeof b.model === "string") setSetting("model", b.model.trim());
  if (typeof b.assetAi === "boolean") setSetting("asset_ai", b.assetAi ? "1" : "0");
  return Response.json({ ok: true });
}
