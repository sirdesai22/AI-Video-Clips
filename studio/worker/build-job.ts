import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { addEvent, addRender, addUsage, getDb, getScript, getVideo, updateVideo } from "../lib/db";
import { kokoroPython, rendersDir } from "../lib/paths";
import { hasExportSource, saveExportSource } from "../lib/export-revision";
import { renderPrompt } from "../lib/prompts";
import { withLookDefaults } from "../lib/look-defaults";
import { getRecipe } from "../lib/recipes";
import { isCompositionFile, parseStreamLine, progressAtStart, sceneProgress, stageIndex, type StageName } from "../lib/stages";
import type { Script } from "../lib/script-schema";
import { STOPPED_MESSAGE, type BuildPayload, type Job, type Video } from "../lib/types";
import { modelArgs, runClaude } from "./claude";
import { runAssetStage, type AssetDeps } from "./asset-job";
import { writeCatalogShortlist, type CatalogDeps } from "./catalog";
import { appendAssetsToBrief, captionsOn, prepareProject as prepareProjectRaw } from "./project";

const run = promisify(execFile);
export const BUILD_TIMEOUT_MS = 45 * 60 * 1000;
export const ALLOWED_TOOLS =
  "Read,Write,Edit,Glob,Grep,Skill,WebFetch,Bash(npx hyperframes:*),Bash(ffmpeg:*),Bash(ffprobe:*)";

/** Prepares the project so the next render lands at renders/v<renderVersion+1>.mp4. */
export async function prepareProject(v: Video, script: Script, keepBrief = false): Promise<string> {
  return prepareProjectRaw(v, script, `renders/v${v.renderVersion + 1}.mp4`, keepBrief);
}

/** The first-build prompt: prompts/build.md with the voice and caption stages set by the recipe and format. */
export function buildPrompt(v: Video, script: Script, renderRel: string): string {
  const recipe = getRecipe(v.recipe);
  return renderPrompt("build", {
    renderPath: renderRel,
    voiceStage: recipe.narration
      ? "Kokoro lines per BRIEF.md, one file per scene, each measured with ffprobe."
      : "print the line `STAGE: voice`, then `skipped (no narration)`, and move on: there is no TTS for this video.",
    captionsStage: captionsOn(v, recipe, script) ? ", plus the caption track" : "",
  });
}

export async function finalizeRender(videoId: string, renderPath: string, buildSeconds: number | null = null): Promise<boolean> {
  if (!fs.existsSync(renderPath)) {
    addEvent(videoId, "log", `no render file at ${renderPath}`);
    return false;
  }
  let durationS = 0;
  try {
    const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", renderPath]);
    durationS = parseFloat(stdout.trim());
  } catch (e) {
    addEvent(videoId, "log", `ffprobe could not read the render: ${String(e).slice(0, 300)}`);
    return false;
  }
  if (!(durationS > 0)) {
    addEvent(videoId, "log", "the render has no duration");
    return false;
  }
  const poster = renderPath.replace(/\.mp4$/, ".jpg");
  try {
    await run("ffmpeg", ["-y", "-v", "error", "-ss", String(Math.min(1, durationS / 2)), "-i", renderPath, "-frames:v", "1", "-q:v", "3", poster]);
  } catch { /* poster is optional */ }
  const nextVersion = Number(path.basename(renderPath, ".mp4").slice(1));
  if (Number.isSafeInteger(nextVersion) && nextVersion > 0) {
    try {
      await saveExportSource(videoId, nextVersion, { replaceUnpublished: true });
    } catch {
      addEvent(videoId, "log", "Could not save this version's source for editable export.");
    }
  }
  getDb().transaction(() => {
    const version = addRender(videoId, { path: renderPath, posterPath: fs.existsSync(poster) ? poster : null, durationS, buildSeconds });
    updateVideo(videoId, { renderVersion: version });
  }).immediate();
  addEvent(videoId, "log", `render verified: ${durationS.toFixed(1)} s`);
  return true;
}

export async function runBuildJob(
  job: Job,
  opts: { timeoutMs?: number; assetTimeoutMs?: number; assetDeps?: Partial<AssetDeps>; catalogDeps?: Partial<CatalogDeps> } = {},
): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? BUILD_TIMEOUT_MS;
  const v = getVideo(job.videoId);
  if (!v) return;
  const payload = job.payload as unknown as BuildPayload;
  const row = getScript(v.id, v.scriptVersion);
  if (!row) {
    updateVideo(v.id, { status: "failed", error: "No approved script found" });
    return;
  }
  const startedAt = Date.now();
  const n = v.renderVersion + 1;
  const renderRel = `renders/v${n}.mp4`;
  const renderAbs = path.join(rendersDir(v.id), `v${n}.mp4`);
  const resume = payload.mode !== "new" && !!v.sessionId;
  const script = withLookDefaults(row.script as Script);
  // A resumed session already read BRIEF.md; keep it as the agent saw it.
  const keepBrief = payload.mode === "revise" || (payload.mode === "retry" && resume);

  const stopRequested = () => getVideo(v.id)?.stopRequested === true;
  const markStopped = () => {
    fs.rmSync(renderAbs, { force: true });
    if (payload.mode === "revise" && v.renderVersion > 0) {
      updateVideo(v.id, { status: "ready", stage: "done", progress: 100, error: null, stopRequested: false });
      addEvent(v.id, "log", "stopped by you; kept the previous version");
      return;
    }
    updateVideo(v.id, { status: "stopped", error: STOPPED_MESSAGE, stopRequested: false });
    addEvent(v.id, "log", "stopped by you");
  };

  updateVideo(v.id, { status: "building", stage: "starting", progress: 0, error: null });
  addEvent(v.id, "log", `build ${payload.mode} → ${renderRel}`);
  if (stopRequested()) return markStopped();

  if (v.renderVersion && !await hasExportSource(v.id, v.renderVersion)) {
    try {
      await saveExportSource(v.id, v.renderVersion);
    } catch {
      addEvent(v.id, "log", "Could not save the previous version's source for editable export.");
    }
  }

  let cwd: string;
  try {
    cwd = await prepareProject(v, script, keepBrief);
  } catch (e) {
    updateVideo(v.id, { status: "failed", error: `Couldn't set up the project: ${String(e).slice(0, 300)}` });
    return;
  }
  if (stopRequested()) return markStopped();

  // A revise or a resumed retry already has its assets; only a fresh build makes them.
  const hasAssets = script.cast.length > 0 || script.assetRequests.length > 0;
  if (payload.mode === "revise") addEvent(v.id, "log", "assets skipped: a revise keeps the existing assets");
  else if (resume) addEvent(v.id, "log", "assets skipped: the resumed session already has its assets");
  else if (!hasAssets) addEvent(v.id, "log", "assets skipped: nothing to make");
  if (!resume && payload.mode !== "revise" && hasAssets) {
    updateVideo(v.id, { stage: "assets", progress: progressAtStart("assets") });
    addEvent(v.id, "stage", "assets");
    const assets = await runAssetStage(v, script, cwd, opts.assetDeps, {
      timeoutMs: opts.assetTimeoutMs,
      log: (line, kind) => addEvent(v.id, kind ?? "log", line),
      onUsage: (u) => addUsage(v.id, "assets", n, u),
      shouldStop: stopRequested,
    });
    if (!assets.ok && assets.stopped) return markStopped();
    if (!assets.ok) {
      updateVideo(v.id, { status: "failed", error: assets.error });
      addEvent(v.id, "error", assets.error);
      return;
    }
    addEvent(v.id, "log", `assets ${assets.status}`);
  }
  if (stopRequested()) return markStopped();
  appendAssetsToBrief(cwd, script);
  if (!resume && payload.mode !== "revise" && (opts.catalogDeps || process.env.AGENT !== "fake")) {
    addEvent(v.id, "log", "searching the HyperFrames catalog for ready-made parts");
    await writeCatalogShortlist(script, cwd, opts.catalogDeps, (line) => addEvent(v.id, "log", line), stopRequested);
  }

  const prompt = payload.mode === "revise"
    ? renderPrompt("revise", { request: payload.request ?? "", renderPath: renderRel })
    : payload.mode === "retry" && resume
      ? renderPrompt("retry", { reason: v.error ?? "it was interrupted", renderPath: renderRel })
      : buildPrompt(v, script, renderRel);

  let current = -1;
  let progress = 0;
  const sceneFiles = new Set<string>();
  const advance = (to: number) => {
    if (to <= progress) return;
    progress = to;
    updateVideo(v.id, { progress });
  };
  let resultError: string | null = null;
  addEvent(v.id, "log", resume ? `build agent resuming session ${v.sessionId}` : "build agent starting");
  const r = await runClaude({
    cwd,
    prompt,
    args: [
      "--output-format", "stream-json", "--verbose",
      "--permission-mode", "acceptEdits",
      "--allowedTools", ALLOWED_TOOLS,
      ...modelArgs(),
      ...(resume ? ["--resume", v.sessionId!] : []),
    ],
    env: { HYPERFRAMES_PYTHON: kokoroPython(), RENDER_PATH: renderAbs },
    timeoutMs,
    shouldStop: stopRequested,
    onLine: (line) => {
      const p = parseStreamLine(line);
      if (p.sessionId) updateVideo(v.id, { sessionId: p.sessionId });
      for (const e of p.entries) addEvent(v.id, e.kind, e.text);
      if (p.stage && stageIndex(p.stage) > current) {
        current = stageIndex(p.stage);
        progress = progressAtStart(p.stage as StageName);
        updateVideo(v.id, { stage: p.stage, progress });
        addEvent(v.id, "stage", p.stage);
      }
      if (current === stageIndex("scenes") && p.files.length) {
        for (const f of p.files) if (isCompositionFile(f)) sceneFiles.add(f);
        advance(sceneProgress(sceneFiles.size, script.scenes.length));
      }
      if (p.result?.usage) addUsage(v.id, "build", n, p.result.usage);
      if (p.result?.isError) resultError = p.result.text;
    },
    onStderr: (line) => addEvent(v.id, "stderr", line),
  });
  addEvent(v.id, "log", `build agent exited: code ${r.code}${r.timedOut ? ", timed out" : ""}${r.stopped ? ", stopped" : ""}`);

  if (r.stopped) return markStopped();

  const ok = !r.timedOut && r.code === 0 && !resultError && (await finalizeRender(v.id, renderAbs, (Date.now() - startedAt) / 1000));
  if (ok) {
    updateVideo(v.id, { status: "ready", stage: "done", progress: 100, error: null, stopRequested: false });
    addEvent(v.id, "stage", "done");
    return;
  }
  const mins = Math.max(1, Math.round(timeoutMs / 60000));
  const error = r.timedOut
    ? `Took longer than ${mins} minute${mins === 1 ? "" : "s"} and was stopped`
    : resultError ?? (r.code !== 0 ? `Agent exited with code ${r.code}: ${r.stderr.slice(-300)}` : "No video was rendered");
  updateVideo(v.id, { status: "failed", error });
  addEvent(v.id, "error", error);
}
