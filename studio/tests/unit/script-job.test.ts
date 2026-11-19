import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as db from "../../lib/db";
import { recipeText } from "../../lib/recipes";
import { scriptAction } from "../../lib/actions";
import { runScriptJob, buildScriptPrompt } from "../../worker/script-job";

beforeEach(() => {
  db.closeDb();
  process.env.AGENT = "fake";
  process.env.VIDEOS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rs-videos-"));
});
afterEach(() => { delete process.env.AGENT; for (const k of ["FAKE_FAIL", "FAKE_INVALID", "FAKE_GARBAGE", "FAKE_HANG", "FAKE_DELAY_MS"]) delete process.env[k]; });

function newVideo() {
  const v = db.createVideo({ format: "reel", input: "https://www.highagency.com/", options: { tone: "bold" } });
  return v;
}

describe("buildScriptPrompt", () => {
  it("includes format rules, options, input, previous script and note", () => {
    const v = newVideo();
    const p = buildScriptPrompt(v, { title: "Old" } as never, "punchier", ["scenes.0.spoken: 20 words, max 19"]);
    expect(p).toContain("Vertical 9:16 reel");
    expect(p).toContain("168 px and 1330 px");
    expect(p).toContain('tone: "bold" (owner\'s choice, BINDING)');
    expect(p).toContain("https://www.highagency.com/");
    expect(p).toContain("REWRITE NOTE: punchier");
    expect(p).toContain("\"title\": \"Old\"");
    expect(p).toContain("scenes.0.spoken: 20 words, max 19");
    expect(p).toContain("\"am_michael\"");
    expect(p).toContain("do not invoke any skills");
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });

  it("composes the recipe's script rules and marks owner knobs binding", () => {
    const v = db.createVideo({
      format: "landscape", recipe: "data-story", input: "numbers",
      options: { angle: "trend", palette: "forest green and brass", length: "about 30 s" },
    });
    const p = buildScriptPrompt(v, null, null, []);
    expect(p).toContain("Landscape 16:9");
    expect(p).toContain(recipeText("data-story", "script").trim());
    expect(p).toContain("Video type: Data story");
    expect(p).toContain("Scenes: 2–8");
    expect(p).toContain('angle: "trend" (owner\'s choice, BINDING');
    expect(p).toContain('palette: "forest green and brass" (owner\'s choice, BINDING');
    expect(p).toContain('length: "about 30 s" (owner\'s choice, BINDING');
    expect(p).toContain("voiceTone: not set");
    expect(p).toContain("musicMood: not set");
    expect(p).toContain("exactly one of one-number, trend, comparison, ranking");
    expect(p).toContain("conversational");
  });

  it("binds the tone to the owner's voice, or lets the writer pick a voice that fits the tone", () => {
    const owned = db.createVideo({ format: "reel", recipe: "explainer", input: "x", options: { voice: "bf_emma" } });
    const p = buildScriptPrompt(owned, null, null, []);
    expect(p).toContain('use "bf_emma" (owner\'s choice, BINDING). `look.voiceTone` must fit it: a female voice.');
    const open = db.createVideo({ format: "reel", recipe: "explainer", input: "x", options: {} });
    const q = buildScriptPrompt(open, null, null, []);
    expect(q).toContain("pick the Kokoro id that matches `look.voiceTone`");
    for (const id of ["am_michael", "am_adam", "af_heart", "af_nova", "af_sky", "bm_george", "bf_emma", "bf_isabella"]) {
      expect(q).toContain(id);
    }
  });

  it("tells a motion graphic that spoken lines are empty and lists only its knobs", () => {
    const v = db.createVideo({ format: "reel", recipe: "motion-graphic", input: "ARR $4.2M", options: { voiceTone: "ignored" } });
    const p = buildScriptPrompt(v, null, null, []);
    expect(p).toContain('`spoken`: exactly "" (empty)');
    expect(p).toContain("No narration");
    expect(p).toContain("angle: not set; pick the one the material fits from kinetic-title");
    expect(p).not.toContain("- voiceTone:");
  });
});

describe("runScriptJob", () => {
  it("stores version 1 and marks the video script_ready", async () => {
    const v = newVideo();
    const job = db.enqueueJob(v.id, "script", {});
    await runScriptJob(job);
    const after = db.getVideo(v.id)!;
    expect(after.status).toBe("script_ready");
    expect(after.scriptVersion).toBe(1);
    expect(after.title).toBe("The 59 seconds that made flight");
  });

  it("stores a rewrite as the next version with its note", async () => {
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    await runScriptJob(db.enqueueJob(v.id, "script", { note: "funnier" }));
    const after = db.getVideo(v.id)!;
    expect(after.scriptVersion).toBe(2);
    expect(db.getScript(v.id, 2)?.note).toBe("funnier");
    expect(after.title).toContain("(rewritten)");
  });

  it("marks script_failed when the agent fails", async () => {
    process.env.FAKE_FAIL = "1";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    const after = db.getVideo(v.id)!;
    expect(after.status).toBe("script_failed");
    expect(after.error).toMatch(/fake failure/);
  });

  it("retries once after an invalid script and then succeeds", async () => {
    process.env.FAKE_INVALID = "once";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    const after = db.getVideo(v.id)!;
    expect(after.status).toBe("script_ready");
    expect(after.scriptVersion).toBe(1);
    expect(db.listEvents(v.id).some((e) => e.text.includes("attempt 1 invalid"))).toBe(true);
  });

  it("fails when the script stays invalid", async () => {
    process.env.FAKE_INVALID = "always";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    const after = db.getVideo(v.id)!;
    expect(after.status).toBe("script_failed");
    expect(after.error).toContain("scenes.0.spoken");
  });

  it("fails on unparseable output", async () => {
    process.env.FAKE_GARBAGE = "1";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    expect(db.getVideo(v.id)!.status).toBe("script_failed");
  });

  it("fails on timeout", async () => {
    process.env.FAKE_HANG = "1";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}), { timeoutMs: 500 });
    const after = db.getVideo(v.id)!;
    expect(after.status).toBe("script_failed");
    expect(after.error).toContain("timed out");
  });

  describe("stopped by the owner", () => {
    const scriptRows = (id: string) => (db.getDb().prepare(`SELECT COUNT(*) AS n FROM scripts WHERE video_id = ?`).get(id) as { n: number }).n;
    const calls = (id: string) => {
      const f = path.join(process.env.VIDEOS_DIR!, id, ".fake-calls.jsonl");
      return fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).length : 0;
    };

    it("ends a running write fast as script_failed, with no retry and no new script", async () => {
      process.env.FAKE_HANG = "1";
      const v = newVideo();
      const job = db.enqueueJob(v.id, "script", {});
      setTimeout(() => db.requestStop(v.id), 300);
      const t0 = Date.now();
      expect(await runScriptJob(job)).toBe("stopped");
      expect(Date.now() - t0).toBeLessThan(5000);
      expect(db.getVideo(v.id)).toMatchObject({ status: "script_failed", error: "Stopped by you", stopRequested: false, scriptVersion: 0 });
      expect(scriptRows(v.id)).toBe(0);
    });

    it("never starts the agent when the stop was already requested", async () => {
      const v = newVideo();
      const job = db.enqueueJob(v.id, "script", {});
      db.requestStop(v.id);
      expect(await runScriptJob(job)).toBe("stopped");
      expect(calls(v.id)).toBe(0);
      expect(db.getVideo(v.id)).toMatchObject({ status: "script_failed", stopRequested: false });
    });

    it("returns a stopped rewrite to script_ready and keeps the current script", async () => {
      const v = newVideo();
      await runScriptJob(db.enqueueJob(v.id, "script", {}));
      expect(db.getVideo(v.id)).toMatchObject({ status: "script_ready", scriptVersion: 1 });
      process.env.FAKE_HANG = "1";
      const job = db.enqueueJob(v.id, "script", { note: "punchier" });
      setTimeout(() => db.requestStop(v.id), 300);
      expect(await runScriptJob(job)).toBe("stopped");
      expect(db.getVideo(v.id)).toMatchObject({ status: "script_ready", scriptVersion: 1, error: null, stopRequested: false });
      expect(scriptRows(v.id)).toBe(1);
      expect(db.listEvents(v.id).some((e) => e.text === "stopped by you; kept the current script")).toBe(true);
    });

    it("writes the script when a stopped one is retried", async () => {
      process.env.FAKE_HANG = "1";
      const v = newVideo();
      const job = db.enqueueJob(v.id, "script", {});
      setTimeout(() => db.requestStop(v.id), 300);
      await runScriptJob(job);
      delete process.env.FAKE_HANG;
      expect(scriptAction(v.id, { action: "retry" })).toMatchObject({ ok: true });
      await runScriptJob(db.claimNextJob()!);
      expect(db.getVideo(v.id)).toMatchObject({ status: "script_ready", scriptVersion: 1, error: null });
    });
  });
});

describe("what a script run records", () => {
  const rows = (id: string) => db.listUsage(id).map((r) => [r.kind, r.ref, r.costUsd]);
  const texts = (id: string, kind: string) => db.listEvents(id).filter((e) => e.kind === kind).map((e) => e.text);

  it("records the script's cost, and each rewrite adds its own", async () => {
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    expect(rows(v.id)).toEqual([["script", null, 0.05]]);
    await runScriptJob(db.enqueueJob(v.id, "script", { note: "funnier" }));
    expect(rows(v.id)).toEqual([["script", null, 0.05], ["script", null, 0.05]]);
    expect(texts(v.id, "result")[0]).toMatch(/^script attempt 1: est\. \$0\.05 · 12s · 1 turns/);
  });

  it("counts an invalid attempt as spent too", async () => {
    process.env.FAKE_INVALID = "once";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    expect(rows(v.id)).toHaveLength(2);
  });

  it("records a failed run's cost when the agent reported one", async () => {
    process.env.FAKE_FAIL = "1";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    expect(rows(v.id)).toEqual([["script", null, 0.02]]);
  });

  it("logs the attempt, stderr, and unparseable output", async () => {
    process.env.FAKE_GARBAGE = "1";
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    const ev = db.listEvents(v.id);
    expect(ev.some((e) => e.kind === "log" && e.text.startsWith("script attempt 1: writing"))).toBe(true);
    expect(ev.some((e) => e.kind === "log" && e.text.startsWith("script attempt 2: writing, fixing"))).toBe(true);
    expect(texts(v.id, "raw")).toEqual(["not json", "not json"]);
    expect(texts(v.id, "stderr").some((t) => t.startsWith("pid:"))).toBe(true);
    expect(db.listUsage(v.id)).toEqual([]);
  });

  it("logs the writer's stderr", async () => {
    const v = newVideo();
    await runScriptJob(db.enqueueJob(v.id, "script", {}));
    expect(texts(v.id, "stderr")).toContain("fake-claude: script warning");
  });
});
