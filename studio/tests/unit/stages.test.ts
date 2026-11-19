import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { STAGES, isCompositionFile, parseStreamLine, progressAtStart, sceneProgress, stageLabel, stageIndex, stageSteps } from "../../lib/stages";

const lines = fs.readFileSync(path.join(__dirname, "../fixtures/build-stream.jsonl"), "utf8").split("\n").filter(Boolean);

const line = (needle: string) => lines.find((l) => l.includes(needle))!;

describe("parseStreamLine", () => {
  it("reads the session id from init", () => {
    expect(parseStreamLine(lines[0]).sessionId).toBe("fake-session");
  });

  it("reads STAGE markers, text and tool calls", () => {
    const p = parseStreamLine(line("STAGE: voice"));
    expect(p.stage).toBe("voice");
    expect(p.entries[0]).toEqual({ kind: "agent", text: "STAGE: voice\nRecording the narration." });
    expect(p.entries[1].kind).toBe("tool");
    expect(p.entries[1].text).toMatch(/^Bash: npx hyperframes tts/);
  });

  it("keeps a tool call's full input, not a summary", () => {
    const long = "x".repeat(5000);
    const p = parseStreamLine(JSON.stringify({
      type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "/p/a.html", content: long } }] },
    }));
    expect(p.entries[0].kind).toBe("tool");
    expect(p.entries[0].text.startsWith("Write: /p/a.html\n")).toBe(true);
    expect(p.entries[0].text).toContain(long);
  });

  it("infers the check stage from a hyperframes check command", () => {
    expect(parseStreamLine(line("hyperframes check")).stage).toBe("check");
  });

  it("logs tool results, as text or as content blocks, and marks errors", () => {
    expect(parseStreamLine(line("Generated 4.1s of speech")).entries).toEqual([{ kind: "tool_result", text: "Generated 4.1s of speech" }]);
    expect(parseStreamLine(line("3 checks passed")).entries).toEqual([{ kind: "tool_result", text: "3 checks passed" }]);
    const err = parseStreamLine(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", is_error: true, content: "boom" }] } }));
    expect(err.entries).toEqual([{ kind: "tool_result", text: "error: boom" }]);
  });

  it("logs system events, thinking, and lines that are not JSON", () => {
    expect(parseStreamLine(line("hook_started")).entries[0]).toMatchObject({ kind: "system", text: expect.stringContaining("hook_started") });
    expect(parseStreamLine(line("Voice first")).entries).toEqual([{ kind: "thinking", text: "Voice first, then music." }]);
    expect(parseStreamLine("not json")).toEqual({ entries: [{ kind: "raw", text: "not json" }], files: [] });
    expect(parseStreamLine("42").entries).toEqual([{ kind: "raw", text: "42" }]);
    expect(parseStreamLine('{"type":"rate_limit_event","status":"ok"}').entries[0])
      .toEqual({ kind: "system", text: 'rate_limit_event {"status":"ok"}' });
  });

  it("reads the final result with its cost and usage", () => {
    const p = parseStreamLine(lines.at(-1)!);
    expect(p.result).toEqual({
      isError: false, text: "Rendered renders/v1.mp4",
      usage: { costUsd: 0.3125, durationMs: 93000, numTurns: 12, inputTokens: 1200, outputTokens: 3400, cacheReadTokens: 50000, cacheCreationTokens: 8000 },
    });
    expect(p.entries[0].kind).toBe("result");
    expect(p.entries[0].text).toContain("Rendered renders/v1.mp4");
    expect(p.entries[0].text).toContain("est. $0.31");
  });

  it("has no usage on a result that reports no cost", () => {
    const p = parseStreamLine('{"type":"result","is_error":true,"result":"bad"}');
    expect(p.result).toEqual({ isError: true, text: "bad", usage: undefined });
  });

  it("reports the files a tool call writes", () => {
    const files = lines.flatMap((l) => parseStreamLine(l).files);
    expect(files).toEqual([
      "/x/project/SPEC.md", "/x/project/compositions/hook.html", "/x/project/compositions/middle.html", "/x/project/compositions/hook.html",
    ]);
    expect(files.filter(isCompositionFile)).toHaveLength(3);
  });

  it("drops nothing: every fixture line yields at least one entry", () => {
    for (const l of lines) expect(parseStreamLine(l).entries.length).toBeGreaterThan(0);
    const kinds = new Set(lines.flatMap((l) => parseStreamLine(l).entries.map((e) => e.kind)));
    expect([...kinds].sort()).toEqual(["agent", "raw", "result", "system", "thinking", "tool", "tool_result"]);
  });

  it("sees every stage across the fixture in order", () => {
    const seen = lines.map((l) => parseStreamLine(l).stage).filter(Boolean);
    expect(seen).toEqual(["voice", "music", "look", "scenes", "check", "render"]);
  });
});

describe("progress", () => {
  it("lists assets first and weighs the stages to 100", () => {
    expect(STAGES.map((st) => `${st.name}:${st.weight}`)).toEqual(
      ["assets:6", "voice:9", "music:9", "look:4", "scenes:42", "check:15", "render:15"],
    );
    expect(STAGES.reduce((a, st) => a + st.weight, 0)).toBe(100);
  });

  it("adds up earlier stage weights", () => {
    expect(progressAtStart("assets")).toBe(0);
    expect(progressAtStart("voice")).toBe(6);
    expect(progressAtStart("scenes")).toBe(28);
    expect(progressAtStart("render")).toBe(85);
    expect(stageLabel("scenes")).toBe("Building scenes");
    expect(stageIndex("check")).toBe(5);
    expect(stageIndex("unknown")).toBe(-1);
  });

  it("does not read a STAGE: assets marker from the agent", () => {
    const line = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "STAGE: assets" }] } });
    expect(parseStreamLine(line).stage).toBeUndefined();
  });
});

describe("sceneProgress", () => {
  it("moves with the files written and stays inside the scenes stage", () => {
    const at = [0, 1, 2, 5, 9].map((n) => sceneProgress(n, 5));
    expect(at).toEqual([28, 36, 44, 69, 69]);
    expect(at.every((p, i) => i === 0 || p >= at[i - 1])).toBe(true);
    expect(sceneProgress(3, 0)).toBe(28);
    expect(sceneProgress(99, 5)).toBeLessThan(progressAtStart("check"));
  });

  it("counts compositions only", () => {
    expect(isCompositionFile("/p/compositions/hook.html")).toBe(true);
    expect(isCompositionFile("compositions/a/b.html")).toBe(true);
    expect(isCompositionFile("/p/index.html")).toBe(false);
    expect(isCompositionFile("/p/compositions/x.css")).toBe(false);
  });
});

describe("stageSteps", () => {
  const base = { status: "building" as const, stage: null as string | null, hasAssets: true, narrated: true, events: [] as { kind: string; text: string }[] };
  const state = (steps: ReturnType<typeof stageSteps>) => Object.fromEntries(steps.map((s) => [s.key, s.state]));

  it("lists Script, every stage, then Done", () => {
    expect(stageSteps(base).map((s) => s.key)).toEqual(["script", ...STAGES.map((s) => s.name), "done"]);
  });

  it("marks the script current while it is written, with assets next", () => {
    const s = state(stageSteps({ ...base, status: "scripting" }));
    expect(s).toMatchObject({ script: "current", assets: "next", voice: "upcoming", done: "upcoming" });
  });

  it("names the first stage next while the build waits or starts", () => {
    for (const status of ["queued", "building"] as const) {
      expect(state(stageSteps({ ...base, status }))).toMatchObject({ script: "done", assets: "next", voice: "upcoming" });
    }
  });

  it("marks done, current, next and upcoming from the stage", () => {
    expect(state(stageSteps({ ...base, stage: "scenes" }))).toEqual({
      script: "done", assets: "done", voice: "done", music: "done", look: "done",
      scenes: "current", check: "next", render: "upcoming", done: "upcoming",
    });
    expect(state(stageSteps({ ...base, stage: "render" })).done).toBe("next");
  });

  it("skips assets when the script has no cast or requests and the next stage becomes voice", () => {
    expect(state(stageSteps({ ...base, status: "queued", hasAssets: false }))).toMatchObject({ assets: "skipped", voice: "next" });
  });

  it("skips voice for a script with no narration, or when the build says so", () => {
    expect(state(stageSteps({ ...base, stage: "assets", narrated: false }))).toMatchObject({ assets: "current", voice: "skipped", music: "next" });
    const said = [{ kind: "agent", text: "STAGE: voice\nskipped (no narration)" }];
    expect(state(stageSteps({ ...base, stage: "music", events: said })).voice).toBe("skipped");
  });

  it("skips assets when the build logs that it skipped them, but only for this run", () => {
    const run = [{ kind: "log", text: "build revise → renders/v2.mp4" }, { kind: "log", text: "assets skipped: a revise keeps the existing assets" }];
    expect(state(stageSteps({ ...base, stage: "voice", events: run })).assets).toBe("skipped");
    const later = [...run, { kind: "log", text: "build revise → renders/v3.mp4" }];
    expect(state(stageSteps({ ...base, stage: "voice", events: later })).assets).toBe("done");
  });

  it("is all done when ready", () => {
    expect(Object.values(state(stageSteps({ ...base, status: "ready", stage: "done" }))).every((s) => s === "done")).toBe(true);
  });
});
