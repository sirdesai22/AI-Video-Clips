import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as db from "../../lib/db";
import { assetCliPath } from "../../lib/paths";
import { validateScript } from "../../lib/script-schema";
import { getRecipe } from "../../lib/recipes";
import type { Script } from "../../lib/script-schema";
import type { Video } from "../../lib/types";
import { characterAsset, fakeCli } from "../fixtures/fake-asset-cli";
import { runClaude } from "../../worker/claude";
import { assetAllowedTools, characterSpecs, runAssetStage, type AssetDeps } from "../../worker/asset-job";

const fixture = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures", name), "utf8"));
const parse = (raw: unknown): Script => {
  const r = validateScript(raw, { format: "reel", recipe: getRecipe("explainer") });
  if (!r.ok) throw new Error(r.errors.join());
  return r.script;
};
const castScript = () => parse(fixture("script-cast.json"));
const plainScript = () => parse(fixture("script.json"));

let dir: string;
let video: Video;
beforeEach(() => {
  db.closeDb();
  process.env.AGENT = "fake";
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-assets-"));
  video = db.createVideo({ format: "reel", input: "x", options: {} });
});
afterEach(() => {
  db.closeDb();
  delete process.env.AGENT;
  delete process.env.FAKE_HANG;
  delete process.env.FAKE_ASSETS;
  fs.rmSync(dir, { recursive: true, force: true });
});

/** An agent stand-in that writes a manifest with a character per rendered spec, the icon, and `extra`. */
const agentWriting = (extra: object[] = []): AssetDeps["runAgent"] => async ({ cwd }) => {
  const specs = fs.readdirSync(path.join(cwd, "assets/_spec")).filter((f) => !f.endsWith(".asset.json"));
  const characters = specs.map((f) => characterAsset(JSON.parse(fs.readFileSync(path.join(cwd, "assets/_spec", f), "utf8"))));
  const icon = { kind: "icon", id: "wing-icon", description: "plane", provider: "icons", license: "ISC", status: "ready", file: { path: "assets/icons/wing-icon.svg", width: 24, height: 24, format: "svg" } };
  fs.writeFileSync(path.join(cwd, "assets/manifest.json"), JSON.stringify({ version: 1, assets: [...characters, icon, ...extra] }));
  return { code: 0, timedOut: false, stdout: "", stderr: "" };
};

const agentCalls = () => {
  const f = path.join(dir, ".fake-asset-calls.jsonl");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
};

const stage = (script: Script, deps: Partial<AssetDeps>, opts?: { timeoutMs?: number }) => {
  fs.writeFileSync(path.join(dir, "SCRIPT.json"), JSON.stringify(script));
  return runAssetStage(video, script, dir, deps, opts);
};

describe("runAssetStage", () => {
  it("does nothing when the script has no cast and no requests", async () => {
    const cli = fakeCli();
    const out = await stage(plainScript(), { runCli: cli.runCli });
    expect(out).toEqual({ ok: true, status: "skipped-empty" });
    expect(cli.calls).toEqual([]);
    expect(agentCalls()).toEqual([]);
    expect(fs.existsSync(path.join(dir, "assets"))).toBe(false);
  });

  it("writes a spec per cast member from the scenes' poses, then renders characters and the sheet", async () => {
    const cli = fakeCli();
    const out = await stage(castScript(), { runCli: cli.runCli });
    expect(out).toEqual({ ok: true, status: "ran" });
    const milo = JSON.parse(fs.readFileSync(path.join(dir, "assets/_spec/milo.json"), "utf8"));
    expect(milo).toMatchObject({ id: "milo", role: "bike mechanic", poses: ["point", "think", "hold", "wave"], expressions: ["determined", "worried", "smile"] });
    const wren = JSON.parse(fs.readFileSync(path.join(dir, "assets/_spec/wren.json"), "utf8"));
    expect(wren.poses).toEqual(["point", "shrug", "wave"]);
    expect(cli.calls.map((c) => c.args.join(" "))).toEqual([
      "character assets/_spec/milo.json", "manifest add assets/_spec/milo.asset.json",
      "character assets/_spec/wren.json", "manifest add assets/_spec/wren.asset.json",
      "sheet --all",
    ]);
    expect(new Set(cli.calls.map((c) => c.cwd))).toEqual(new Set([dir]));
  });

  it("gives the agent the CLI, the exact tool allowlist and no AI by default", async () => {
    await stage(castScript(), { runCli: fakeCli().runCli });
    const [call] = agentCalls();
    const arg = (flag: string) => call.argv[call.argv.indexOf(flag) + 1];
    expect(arg("--allowedTools")).toBe(`Read,Write,Glob,Bash(npx tsx ${assetCliPath()}:*)`);
    expect(arg("--allowedTools")).toBe(assetAllowedTools());
    expect(arg("--permission-mode")).toBe("acceptEdits");
    expect(call.env.ASSET_AI).toBeUndefined();
    expect(call.prompt).toContain("ASSET STAGE");
    expect(call.prompt).toContain(`npx tsx ${assetCliPath()}`);
    expect(call.prompt).toContain("wing-icon");
    expect(call.prompt).toContain("AI generation is off");
  });

  it("turns AI on only when the asset_ai setting is on", async () => {
    db.setSetting("asset_ai", "1");
    await stage(castScript(), { runCli: fakeCli().runCli });
    expect(agentCalls()[0].env.ASSET_AI).toBe("1");
  });

  it("fails when a cast member has no character in the manifest", async () => {
    const out = await stage(castScript(), {
      runCli: fakeCli().runCli,
      runAgent: async ({ cwd }) => {
        fs.writeFileSync(path.join(cwd, "assets/manifest.json"), JSON.stringify({ version: 1, assets: [] }));
        return { code: 0, timedOut: false, stdout: "", stderr: "" };
      },
    });
    expect(out).toEqual({ ok: false, error: "Assets: no character asset for milo, wren" });
    expect(fs.existsSync(path.join(dir, "assets/.input-hash"))).toBe(false);
  });

  it("fails when a request has no asset, ready or unavailable", async () => {
    const out = await stage(castScript(), { runCli: fakeCli().runCli, runAgent: agentWriting() });
    expect(out).toEqual({ ok: false, error: "Assets: no asset for workshop-bg" });
  });

  it("accepts an unavailable request that carries a reason", async () => {
    const unavailable = { kind: "background", id: "workshop-bg", description: "x", provider: "procedural", license: "none", status: "unavailable", reason: "offline" };
    const out = await stage(castScript(), { runCli: fakeCli().runCli, runAgent: agentWriting([unavailable]) });
    expect(out).toEqual({ ok: true, status: "ran" });
  });

  it("tells the agent which characters failed to render", async () => {
    await stage(castScript(), { runCli: fakeCli(["wren"]).runCli });
    expect(agentCalls()[0].prompt).toMatch(/failed to render[^]*wren \(kit exploded\)/);
  });

  it("skips when the inputs are unchanged and the manifest still validates", async () => {
    const script = castScript();
    await stage(script, { runCli: fakeCli().runCli });
    const cli = fakeCli();
    const out = await stage(script, { runCli: cli.runCli });
    expect(out).toEqual({ ok: true, status: "skipped-unchanged" });
    expect(cli.calls).toEqual([]);
    expect(agentCalls()).toHaveLength(1);
  });

  it("reruns when the cast changes, the setting flips, or the manifest is gone", async () => {
    const script = castScript();
    await stage(script, { runCli: fakeCli().runCli });

    const recolored = structuredClone(script);
    recolored.cast[0].outfit.topColor = "#112233";
    expect((await stage(recolored, { runCli: fakeCli().runCli }))).toEqual({ ok: true, status: "ran" });

    db.setSetting("asset_ai", "1");
    expect((await stage(recolored, { runCli: fakeCli().runCli }))).toEqual({ ok: true, status: "ran" });

    fs.rmSync(path.join(dir, "assets/manifest.json"));
    expect((await stage(recolored, { runCli: fakeCli().runCli }))).toEqual({ ok: true, status: "ran" });
    expect(agentCalls()).toHaveLength(4);
  });

  it("stops a hung agent after the injected timeout", async () => {
    process.env.FAKE_HANG = "1";
    const out = await stage(castScript(), { runCli: fakeCli().runCli }, { timeoutMs: 300 });
    expect(out).toEqual({ ok: false, error: "Assets: took longer than 1 minute and was stopped" });
  }, 15000);
});

describe("runAssetStage stop", () => {
  const stopped = { ok: false, error: "Stopped by you", stopped: true };

  it("starts no agent when the stop is already requested", async () => {
    const cli = fakeCli();
    fs.writeFileSync(path.join(dir, "SCRIPT.json"), "{}");
    const out = await runAssetStage(video, castScript(), dir, { runCli: cli.runCli }, { shouldStop: () => true });
    expect(out).toEqual(stopped);
    expect(cli.calls).toEqual([]);
    expect(agentCalls()).toEqual([]);
  });

  it("kills a running agent and reports a stop, not a timeout", async () => {
    process.env.FAKE_HANG = "1";
    let flag = false;
    fs.writeFileSync(path.join(dir, "SCRIPT.json"), "{}");
    const t0 = Date.now();
    const out = await runAssetStage(video, castScript(), dir, {
      runCli: fakeCli().runCli,
      runAgent: (o) => { setTimeout(() => { flag = true; }, 300); return runClaude(o); },
    }, { shouldStop: () => flag });
    expect(out).toEqual(stopped);
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 15000);
});

describe("characterSpecs", () => {
  it("falls back to a standing neutral person for a cast member no scene uses", () => {
    const script = castScript();
    for (const sc of script.scenes) sc.appear = [];
    expect(characterSpecs(script)[0]).toMatchObject({ poses: ["stand"], expressions: ["neutral"] });
  });
});

describe("runAssetStage logging and cost", () => {
  it("logs the agent's every line, hands over its cost, and logs the CLI calls", async () => {
    fs.writeFileSync(path.join(dir, "SCRIPT.json"), "{}");
    const base = agentWriting([{ kind: "background", id: "workshop-bg", description: "x", provider: "procedural", license: "none", status: "unavailable", reason: "offline" }]);
    const lines = [
      '{"type":"system","subtype":"init","session_id":"s"}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":"checking milo"}]}}',
      '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"a","content":"sheet ok"}]}}',
      "stray line",
      '{"type":"result","is_error":false,"result":"done","total_cost_usd":0.07,"duration_ms":2000,"num_turns":2,"usage":{"input_tokens":5,"output_tokens":6}}',
    ];
    const logged: [string, string | undefined][] = [];
    const usage: unknown[] = [];
    const out = await runAssetStage(video, castScript(), dir, {
      runCli: fakeCli().runCli,
      runAgent: async (o) => {
        for (const l of lines) o.onLine?.(l);
        o.onStderr?.("agent stderr");
        return base(o);
      },
    }, { log: (line, kind) => logged.push([line, kind]), onUsage: (u) => usage.push(u) });
    expect(out).toEqual({ ok: true, status: "ran" });
    expect(usage).toEqual([{ costUsd: 0.07, durationMs: 2000, numTurns: 2, inputTokens: 5, outputTokens: 6, cacheReadTokens: 0, cacheCreationTokens: 0 }]);
    const kinds = (k: string) => logged.filter(([, kind]) => kind === k).map(([t]) => t);
    expect(kinds("agent")).toEqual(["checking milo"]);
    expect(kinds("tool_result")).toContain("sheet ok");
    expect(kinds("raw")).toEqual(["stray line"]);
    expect(kinds("stderr")).toEqual(["agent stderr"]);
    expect(kinds("system")).toHaveLength(1);
    expect(kinds("tool")[0]).toMatch(/^\$ assets character assets\/_spec\//);
    expect(logged.some(([t]) => t.startsWith("characters rendered: 2 of 2"))).toBe(true);
  });
});
