import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { getSetting } from "../lib/db";
import { assetCliPath, kokoroPython } from "../lib/paths";
import { artPrompt } from "../lib/art-prompt";
import { renderPrompt } from "../lib/prompts";
import { parseStreamLine } from "../lib/stages";
import type { Script } from "../lib/script-schema";
import { CharacterAssetSchema, CharacterSpecSchema, type AssetManifest } from "../tools/assets/contract";
import type { AgentUsage, EventKind, Video } from "../lib/types";
import { modelArgs, runClaude } from "./claude";
import { oneLine, readManifest } from "./project";

export const ASSET_TIMEOUT_MS = 15 * 60 * 1000;
const CLI_TIMEOUT_MS = 5 * 60 * 1000;

export interface CliResult { code: number; stdout: string; stderr: string }
export interface AssetDeps {
  runCli: (args: string[], cwd: string, env: Record<string, string>) => Promise<CliResult>;
  runAgent: typeof runClaude;
}
type Log = (line: string, kind?: EventKind) => void;
export interface AssetOptions { timeoutMs?: number; log?: Log; onUsage?: (u: AgentUsage) => void; shouldStop?: () => boolean }
export type AssetOutcome =
  | { ok: true; status: "skipped-empty" | "skipped-unchanged" | "ran" }
  | { ok: false; error: string; stopped?: true };

export const assetAllowedTools = () => `Read,Write,Glob,Bash(npx tsx ${assetCliPath()}:*)`;

const runRealCli: AssetDeps["runCli"] = (args, cwd, env) =>
  new Promise((resolve) => {
    execFile("npx", ["tsx", assetCliPath(), ...args], {
      cwd, env: { ...process.env, ...env }, timeout: CLI_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ code, stdout: String(stdout), stderr: String(stderr) });
    });
  });

export const defaultAssetDeps: AssetDeps = { runCli: runRealCli, runAgent: runClaude };

const assetAiOn = () => getSetting("asset_ai") === "1";

export function inputHash(script: Script, ai: boolean): string {
  return createHash("sha256")
    .update(JSON.stringify({ cast: script.cast, assetRequests: script.assetRequests, world: script.world, ai }))
    .digest("hex");
}

/** The poses and expressions each cast member needs, in the order the scenes use them. */
export function characterSpecs(script: Script) {
  return script.cast.map((member) => {
    const uses = script.scenes.flatMap((sc) => sc.appear.filter((a) => a.ref === member.id));
    const unique = <T>(xs: T[], fallback: T) => (xs.length ? [...new Set(xs)] : [fallback]);
    return CharacterSpecSchema.parse({
      ...member,
      poses: unique(uses.map((u) => u.pose), "stand"),
      expressions: unique(uses.map((u) => u.expression), "neutral"),
    });
  });
}

/** A reason the manifest does not cover the script, or null when it does. */
export function verifyAssets(manifest: AssetManifest | null, script: Script): string | null {
  if (!manifest) return "Assets: assets/manifest.json is missing or invalid";
  const byId = new Map(manifest.assets.map((a) => [a.id, a]));
  const missing = script.cast.filter((c) => byId.get(c.id)?.kind !== "character").map((c) => c.id);
  if (missing.length) return `Assets: no character asset for ${missing.join(", ")}`;
  const unmade = script.assetRequests.filter((r) => !byId.has(r.id)).map((r) => r.id);
  if (unmade.length) return `Assets: no asset for ${unmade.join(", ")}`;
  return null;
}

const hashFile = (dir: string) => path.join(dir, "assets", ".input-hash");
const readHash = (dir: string) => { try { return fs.readFileSync(hashFile(dir), "utf8").trim(); } catch { return null; } };

function agentPrompt(script: Script, failed: string[], ai: boolean): string {
  const castLines = script.cast.map((c) => {
    const scenes = script.scenes.flatMap((sc, i) => (sc.appear.some((a) => a.ref === c.id) ? [i + 1] : []));
    const dress = [c.outfit.top, c.outfit.bottom, c.outfit.shoes, c.headwear, c.jewelry !== "none" ? `${c.jewelry} jewelry` : "none",
      c.mark, c.halo ? "halo" : "none"].filter((x) => x !== "none").join(", ");
    const look = c.iconography ? `; should look like: ${oneLine(c.iconography, 300)}` : "";
    return `- \`${c.id}\`: ${oneLine(c.role, 80)}, ${c.age}, ${c.build}, ${c.presentation}, skin ${c.skin}; wears ${dress}${look}; scenes ${scenes.join(", ")}`;
  });
  const requestLines = script.assetRequests.map((r) =>
    `- \`${r.id}\` (${r.kind}): ${oneLine(r.description, 200)}` +
    (ai && r.kind !== "icon" && r.kind !== "logo" ? `\n  AI prompt if \`generate\` is needed: ${JSON.stringify(artPrompt(script, r))}` : ""));
  const w = script.world;
  const worldLines = w
    ? `World: ${w.period}, ${oneLine(w.setting, 200)}. Tradition: ${oneLine(w.tradition, 240)}. Motifs: ${w.motifs.map((m) => oneLine(m, 80)).join("; ")}.` +
      (w.avoid.length ? ` Avoid: ${w.avoid.map((m) => oneLine(m, 80)).join("; ")}.` : "") + "\n"
    : "";
  return renderPrompt("assets", {
    cli: `npx tsx ${assetCliPath()}`,
    palette: `ground ${script.look.ground}, ink ${script.look.ink}, accent ${script.look.accent}`,
    worldLines,
    castLines: castLines.length ? `Cast:\n${castLines.join("\n")}\n` : "No cast: skip the character QA.\n",
    failedLines: failed.length
      ? `\nThese characters failed to render and need attention first: ${failed.join("; ")}.\n`
      : "",
    aiLine: ai
      ? "AI generation is on (`generate` works): use it only for a prop or background nothing else can serve."
      : "AI generation is off: do not run `generate`. A prop nothing else can serve is `unavailable`.",
    requestLines: requestLines.length ? requestLines.join("\n") : "No requests.",
  });
}

/** Runs one asset CLI call and logs the command, its stdout and its stderr. */
async function runLogged(deps: AssetDeps, args: string[], dir: string, env: Record<string, string>, log: Log): Promise<CliResult> {
  log(`$ assets ${args.join(" ")}`, "tool");
  const r = await deps.runCli(args, dir, env);
  if (r.stdout.trim()) log(r.stdout.trim(), "tool_result");
  if (r.stderr.trim()) log(r.stderr.trim(), "stderr");
  if (r.code !== 0) log(`assets ${args[0]} exited with code ${r.code}`);
  return r;
}

async function renderCharacters(
  script: Script, dir: string, deps: AssetDeps, env: Record<string, string>, log: Log,
  shouldStop: () => boolean,
): Promise<string[]> {
  const specDir = path.join(dir, "assets", "_spec");
  fs.mkdirSync(specDir, { recursive: true });
  const failed: string[] = [];
  for (const spec of characterSpecs(script)) {
    if (shouldStop()) return failed;
    const rel = `assets/_spec/${spec.id}.json`;
    fs.writeFileSync(path.join(dir, rel), JSON.stringify(spec, null, 2));
    const r = await runLogged(deps, ["character", rel], dir, env, log);
    let asset: unknown;
    try { asset = r.code === 0 ? JSON.parse(r.stdout) : null; } catch { asset = null; }
    const parsed = CharacterAssetSchema.safeParse(asset);
    if (!parsed.success) {
      failed.push(`${spec.id} (${oneLine(r.stderr || r.stdout || "no valid output", 160)})`);
      log(`character ${spec.id} failed`);
      continue;
    }
    const assetRel = `assets/_spec/${spec.id}.asset.json`;
    fs.writeFileSync(path.join(dir, assetRel), JSON.stringify(parsed.data, null, 2));
    const added = await runLogged(deps, ["manifest", "add", assetRel], dir, env, log);
    if (added.code !== 0) {
      failed.push(`${spec.id} (manifest add: ${oneLine(added.stderr || added.stdout, 160)})`);
      log(`character ${spec.id} could not be added to the manifest`);
    }
  }
  if (shouldStop()) return failed;
  const sheet = await runLogged(deps, ["sheet", "--all"], dir, env, log);
  if (sheet.code !== 0) log(`contact sheet failed: ${oneLine(sheet.stderr || sheet.stdout, 160)}`);
  return failed;
}

/**
 * Makes every character and asset the script lists. Skips when there is nothing to make or the
 * inputs are unchanged and the manifest still covers the script.
 */
export async function runAssetStage(
  _video: Video,
  script: Script,
  projectDir: string,
  deps: Partial<AssetDeps> = {},
  opts: AssetOptions = {},
): Promise<AssetOutcome> {
  const d: AssetDeps = { ...defaultAssetDeps, ...deps };
  const log = opts.log ?? (() => {});
  if (script.cast.length === 0 && script.assetRequests.length === 0) return { ok: true, status: "skipped-empty" };

  const ai = assetAiOn();
  const hash = inputHash(script, ai);
  if (readHash(projectDir) === hash && verifyAssets(readManifest(projectDir), script) === null) {
    log("assets unchanged, reusing them");
    return { ok: true, status: "skipped-unchanged" };
  }

  const env = { HYPERFRAMES_PYTHON: kokoroPython(), ...(ai ? { ASSET_AI: "1" } : {}) };
  fs.mkdirSync(path.join(projectDir, "assets"), { recursive: true });
  fs.rmSync(path.join(projectDir, "assets", "manifest.json"), { force: true });
  fs.rmSync(hashFile(projectDir), { force: true });

  const shouldStop = opts.shouldStop ?? (() => false);
  const stoppedOutcome = { ok: false, error: "Stopped by you", stopped: true } as const;
  const failed = await renderCharacters(script, projectDir, d, env, log, shouldStop);
  if (shouldStop()) return stoppedOutcome;
  log(`characters rendered: ${script.cast.length - failed.length} of ${script.cast.length}; starting the asset agent`);

  const timeoutMs = opts.timeoutMs ?? ASSET_TIMEOUT_MS;
  let agentError: string | null = null;
  const r = await d.runAgent({
    cwd: projectDir,
    prompt: agentPrompt(script, failed, ai),
    args: [
      "--output-format", "stream-json", "--verbose",
      "--permission-mode", "acceptEdits",
      "--allowedTools", assetAllowedTools(),
      ...modelArgs(),
    ],
    env,
    timeoutMs,
    shouldStop,
    onLine: (line) => {
      const p = parseStreamLine(line);
      for (const e of p.entries) log(e.text, e.kind);
      if (p.result?.usage) opts.onUsage?.(p.result.usage);
      if (p.result?.isError) agentError = p.result.text;
    },
    onStderr: (line) => log(line, "stderr"),
  });
  if (r.stopped) return stoppedOutcome;
  if (r.timedOut) {
    const mins = Math.max(1, Math.round(timeoutMs / 60000));
    return { ok: false, error: `Assets: took longer than ${mins} minute${mins === 1 ? "" : "s"} and was stopped` };
  }

  const manifest = readManifest(projectDir);
  const problem = verifyAssets(manifest, script);
  if (problem) {
    const why = agentError ?? (r.code !== 0 ? `agent exited with code ${r.code}` : null);
    return { ok: false, error: why ? `${problem} (${oneLine(why, 200)})` : problem };
  }
  fs.writeFileSync(hashFile(projectDir), hash);
  return { ok: true, status: "ran" };
}
