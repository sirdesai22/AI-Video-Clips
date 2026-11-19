import { z } from "zod";
import {
  addScript, cancelQueuedJobs, enqueueJob, requestStop, settleStoppedScript, getScript, getSetting, getVideo, listRenders, listScripts, listUsage, updateVideo, createVideo,
} from "./db";
import { getRecipe, RECIPE_IDS } from "./recipes";
import { LIMITS, validateScript, VOICE_RE, type Script } from "./script-schema";
import { STOPPED_MESSAGE, type Video } from "./types";
import { renderCost, summarizeUsage, type VideoUsage } from "./usage";

export type ActionResult = { ok: true; video: Video } | { ok: false; error: string; status: number };
const fail = (error: string, status: number): ActionResult => ({ ok: false, error, status });

const CreateSchema = z.object({
  format: z.enum(["reel", "landscape"]).default("reel"),
  recipe: z.enum(RECIPE_IDS).default("explainer"),
  input: z.string().trim().min(3, "Add a link, story or topic").max(20000),
  options: z.object({
    tone: z.string().max(200).optional(),
    length: z.string().max(100).optional(),
    audience: z.string().max(200).optional(),
    voice: z.string().max(40).optional(),
    exactWording: z.string().max(2000).optional(),
    cta: z.string().max(300).optional(),
    angle: z.string().max(100).optional(),
    palette: z.string().max(200).optional(),
    voiceTone: z.string().max(200).optional(),
    musicMood: z.string().max(200).optional(),
  }).default({}),
});

export function createVideoAction(body: unknown): ActionResult {
  const p = CreateSchema.safeParse(body);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Invalid input", 400);
  const options: Record<string, string> = Object.fromEntries(
    Object.entries(p.data.options).filter(([, val]) => val && String(val).trim()),
  ) as Record<string, string>;
  if (options.angle && !getRecipe(p.data.recipe).angles.includes(options.angle)) return fail("Unknown angle for this video type", 400);
  const cap = LIMITS[p.data.format].onScreenWords;
  if (options.cta && options.cta.trim().split(/\s+/).length > cap) return fail(`Keep the call to action to ${cap} words for this shape`, 400);
  if (options.voice && !VOICE_RE.test(options.voice)) return fail("Unknown voice", 400);
  // No fallback voice: with none chosen, the script writer picks one that matches the tone.
  const stored = getSetting("default_voice");
  const rc = getRecipe(p.data.recipe);
  if (!options.voice && stored && VOICE_RE.test(stored) && rc.narration && rc.knobs.includes("voice")) options.voice = stored;
  const video = createVideo({ format: p.data.format, recipe: p.data.recipe, input: p.data.input, options });
  enqueueJob(video.id, "script", {});
  return { ok: true, video };
}

const ScriptActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("edit"), script: z.unknown() }),
  z.object({ action: z.literal("rewrite"), note: z.string().max(1000).default("") }),
  z.object({ action: z.literal("select"), version: z.number().int().positive() }),
  z.object({ action: z.literal("retry") }),
]);

export function scriptAction(id: string, body: unknown): ActionResult {
  const v = getVideo(id);
  if (!v) return fail("Video not found", 404);
  const p = ScriptActionSchema.safeParse(body);
  if (!p.success) return fail("Unknown action", 400);
  const a = p.data;
  if (a.action === "retry") {
    if (v.status !== "script_failed") return fail("Nothing to retry", 409);
    enqueueJob(v.id, "script", {});
    return { ok: true, video: updateVideo(v.id, { status: "scripting", error: null, stopRequested: false }) };
  }
  if (v.status !== "script_ready") return fail("The script can't be changed right now", 409);
  switch (a.action) {
    case "approve":
      enqueueJob(v.id, "build", { mode: "new" });
      return { ok: true, video: updateVideo(v.id, { status: "queued", stage: null, progress: 0, stopRequested: false }) };
    case "edit": {
      const check = validateScript(a.script, { format: v.format, recipe: getRecipe(v.recipe) });
      if (!check.ok) return fail(check.errors.join("; "), 422);
      const version = addScript(v.id, check.script, "edited");
      return { ok: true, video: updateVideo(v.id, { scriptVersion: version, title: check.script.title }) };
    }
    case "rewrite":
      enqueueJob(v.id, "script", { note: a.note.trim() || "make it better" });
      return { ok: true, video: updateVideo(v.id, { status: "scripting" }) };
    case "select": {
      const row = getScript(v.id, a.version);
      if (!row) return fail("No such version", 404);
      return { ok: true, video: updateVideo(v.id, { scriptVersion: a.version, title: (row.script as Script).title }) };
    }
  }
}

const BuildActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("revise"), request: z.string().trim().max(2000) }),
  z.object({ action: z.literal("retry") }),
]);

export function buildAction(id: string, body: unknown): ActionResult {
  const v = getVideo(id);
  if (!v) return fail("Video not found", 404);
  const p = BuildActionSchema.safeParse(body);
  if (!p.success) return fail("Unknown action", 400);
  if (p.data.action === "revise") {
    if (v.status !== "ready") return fail("The video isn't ready yet", 409);
    if (p.data.request.length < 3) return fail("Say what to change", 400);
    enqueueJob(v.id, "build", { mode: "revise", request: p.data.request });
    return { ok: true, video: updateVideo(v.id, { status: "queued", progress: 0, stage: null, stopRequested: false }) };
  }
  if (v.status !== "failed" && v.status !== "interrupted" && v.status !== "stopped") return fail("Nothing to retry", 409);
  enqueueJob(v.id, "build", { mode: v.sessionId ? "retry" : "new" });
  return { ok: true, video: updateVideo(v.id, { status: "queued", error: null, stopRequested: false }) };
}

/** A queued job stops at once. A running one is flagged and the worker ends it within a second or so. */
export function stopAction(id: string): ActionResult {
  const v = getVideo(id);
  if (!v) return fail("Video not found", 404);
  if (v.status === "queued" && cancelQueuedJobs(id, "build") > 0) {
    return { ok: true, video: updateVideo(id, { status: "stopped", error: STOPPED_MESSAGE, stopRequested: false }) };
  }
  if (v.status === "scripting" && cancelQueuedJobs(id, "script") > 0) {
    settleStoppedScript(id);
    return { ok: true, video: getVideo(id)! };
  }
  // A queued or scripting video whose job the worker has just claimed is stopped by the worker.
  if (v.status !== "queued" && v.status !== "building" && v.status !== "scripting") return fail("Nothing to stop", 409);
  requestStop(id);
  return { ok: true, video: getVideo(id)! };
}

export interface VideoDetail {
  video: Video;
  script: { version: number; script: Script; note: string | null } | null;
  scripts: { version: number; note: string | null; createdAt: string }[];
  /** costUsd (estimated, Claude only) and buildSeconds are null for versions made before they were recorded. */
  renders: { version: number; url: string; posterUrl: string | null; durationS: number; costUsd: number | null; buildSeconds: number | null }[];
  /** Null when nothing was recorded. */
  usage: VideoUsage | null;
}

export function videoDetail(id: string): VideoDetail | null {
  const video = getVideo(id);
  if (!video) return null;
  const row = video.scriptVersion ? getScript(id, video.scriptVersion) : null;
  const usage = listUsage(id);
  return {
    video,
    script: row ? { version: row.version, script: row.script as Script, note: row.note } : null,
    scripts: listScripts(id).map(({ version, note, createdAt }) => ({ version, note, createdAt })),
    renders: listRenders(id).map((r) => ({
      version: r.version,
      url: `/api/media/${id}/v${r.version}.mp4`,
      posterUrl: r.posterPath ? `/api/media/${id}/v${r.version}.jpg` : null,
      durationS: r.durationS,
      costUsd: renderCost(usage, r.version),
      buildSeconds: r.buildSeconds,
    })),
    usage: summarizeUsage(usage),
  };
}
