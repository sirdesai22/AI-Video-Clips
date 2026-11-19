import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import * as db from "../../lib/db";
import { videoDetail } from "../../lib/actions";
import { formatDuration, formatTokens, formatUsd, parseUsage, renderCost, summarizeUsage, usageLine } from "../../lib/usage";
import type { AgentUsage } from "../../lib/types";

const u = (costUsd: number, extra: Partial<AgentUsage> = {}): AgentUsage => ({
  costUsd, durationMs: 1000, numTurns: 1, inputTokens: 100, outputTokens: 50, cacheReadTokens: 10, cacheCreationTokens: 5, ...extra,
});

beforeEach(() => db.closeDb());
afterEach(() => { db.closeDb(); delete process.env.DB_PATH; });

describe("parseUsage", () => {
  it("reads the cost, time and token fields of a result", () => {
    expect(parseUsage({
      total_cost_usd: 0.42, duration_ms: 5000, num_turns: 3,
      usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 },
    })).toEqual({ costUsd: 0.42, durationMs: 5000, numTurns: 3, inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheCreationTokens: 4 });
  });

  it("is undefined without a numeric cost and zeroes missing or bad fields", () => {
    expect(parseUsage({ result: "x" })).toBeUndefined();
    expect(parseUsage({ total_cost_usd: "0.4" })).toBeUndefined();
    expect(parseUsage({ total_cost_usd: 0.1, usage: { input_tokens: "many" } })).toEqual(u(0.1, { durationMs: 0, numTurns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 }));
  });
});

describe("formatting", () => {
  it("formats money, time and tokens", () => {
    expect([formatUsd(0.4249), formatUsd(0.001), formatUsd(0)]).toEqual(["$0.42", "<$0.01", "$0.00"]);
    expect([formatDuration(9), formatDuration(751), formatDuration(3700)]).toEqual(["9s", "12m 31s", "1h 1m"]);
    expect([formatTokens(950), formatTokens(12_400), formatTokens(2_500_000)]).toEqual(["950", "12k", "2.5M"]);
    expect(usageLine(u(0.5))).toContain("est. $0.50");
  });
});

describe("persistence", () => {
  const video = () => db.createVideo({ format: "reel", input: "x", options: {} });
  const render = (id: string, buildSeconds: number | null = null) =>
    db.addRender(id, { path: "/x/v.mp4", posterPath: null, durationS: 10, buildSeconds });

  it("sums script, assets and build runs per render version and for the video", () => {
    const v = video();
    db.addUsage(v.id, "script", null, u(0.05));
    db.addUsage(v.id, "script", null, u(0.03)); // a rewrite counts too
    db.addUsage(v.id, "assets", 1, u(0.07));
    db.addUsage(v.id, "build", 1, u(0.3));
    db.addUsage(v.id, "build", 1, u(0.02)); // a resumed run adds its own
    render(v.id, 751);
    db.addUsage(v.id, "build", 2, u(0.2)); // a revise
    render(v.id, 120);

    const d = videoDetail(v.id)!;
    expect(d.renders.map((r) => [r.version, r.costUsd, r.buildSeconds])).toEqual([[1, expect.closeTo(0.39, 5), 751], [2, 0.2, 120]]);
    expect(d.usage).toMatchObject({ scriptUsd: expect.closeTo(0.08, 5), totalUsd: expect.closeTo(0.67, 5), inputTokens: 600, outputTokens: 300 });
    expect(d.usage!.byKind.script).toMatchObject({ runs: 2 });
    expect(d.usage!.byKind.build).toMatchObject({ runs: 3 });
    expect(d.usage!.byKind.assets.costUsd).toBe(0.07);
  });

  it("shows nothing recorded for a video made before costs were tracked", () => {
    const v = video();
    render(v.id);
    const d = videoDetail(v.id)!;
    expect(d.usage).toBeNull();
    expect(d.renders[0]).toMatchObject({ costUsd: null, buildSeconds: null });
    expect(summarizeUsage([])).toBeNull();
    expect(renderCost([], 1)).toBeNull();
  });

  it("opens a database from before this feature and keeps its videos and renders", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rs-db-")), "old.db");
    const old = new Database(file);
    old.exec(`
      CREATE TABLE videos (id TEXT PRIMARY KEY, format TEXT NOT NULL, input TEXT NOT NULL, options TEXT NOT NULL,
        title TEXT, status TEXT NOT NULL, stage TEXT, progress INTEGER NOT NULL DEFAULT 0, session_id TEXT, error TEXT,
        script_version INTEGER NOT NULL DEFAULT 0, render_version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE renders (video_id TEXT NOT NULL, version INTEGER NOT NULL, path TEXT NOT NULL, poster_path TEXT,
        duration_s REAL NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (video_id, version));
      INSERT INTO videos (id, format, input, options, status, render_version, created_at, updated_at) VALUES ('old1', 'reel', 'x', '{}', 'ready', 1, 't', 't');
      INSERT INTO renders VALUES ('old1', 1, '/x/v1.mp4', NULL, 9.5, 't');`);
    old.close();
    process.env.DB_PATH = file;
    const d = videoDetail("old1")!;
    expect(d.renders[0]).toMatchObject({ version: 1, durationS: 9.5, costUsd: null, buildSeconds: null });
    expect(d.usage).toBeNull();
    db.addUsage("old1", "build", 1, u(0.1));
    db.closeDb(); // reopening runs the guarded migrations a second time
    expect(videoDetail("old1")!.usage?.totalUsd).toBe(0.1);
  });
});
