import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import * as db from "../../lib/db";

beforeEach(() => db.closeDb());

describe("videos", () => {
  it("creates, reads, lists and updates a video", () => {
    const v = db.createVideo({ format: "reel", input: "a topic", options: { tone: "bold" } });
    expect(v.id).toMatch(/^[0-9a-z]{10}$/);
    expect(v.status).toBe("scripting");
    expect(v.options).toEqual({ tone: "bold" });
    expect(db.getVideo(v.id)?.input).toBe("a topic");
    const u = db.updateVideo(v.id, { status: "script_ready", title: "T", progress: 5 });
    expect(u.status).toBe("script_ready");
    expect(u.title).toBe("T");
    expect(db.listVideos().map((x) => x.id)).toEqual([v.id]);
    expect(db.getVideo("nope")).toBeNull();
  });
});

describe("recipe column and format migration", () => {
  it("stores the recipe and defaults to explainer", () => {
    expect(db.createVideo({ format: "reel", input: "x", options: {} }).recipe).toBe("explainer");
    expect(db.createVideo({ format: "landscape", recipe: "data-story", input: "x", options: {} }).recipe).toBe("data-story");
  });

  it("adds the column to an old database and migrates explainer to landscape", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mig-")), "old.db");
    const old = new Database(f);
    old.exec(`CREATE TABLE videos (
      id TEXT PRIMARY KEY, format TEXT NOT NULL, input TEXT NOT NULL, options TEXT NOT NULL,
      title TEXT, status TEXT NOT NULL, stage TEXT, progress INTEGER NOT NULL DEFAULT 0,
      session_id TEXT, error TEXT, script_version INTEGER NOT NULL DEFAULT 0,
      render_version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO settings VALUES ('default_voice', 'am_michael');
      INSERT INTO videos (id, format, input, options, status, created_at, updated_at)
      VALUES ('old1', 'explainer', 'x', '{}', 'ready', 't', 't'), ('old2', 'reel', 'y', '{}', 'ready', 't', 't');`);
    old.close();
    const prev = process.env.DB_PATH;
    process.env.DB_PATH = f;
    try {
      db.closeDb();
      expect(db.getVideo("old1")).toMatchObject({ format: "landscape", recipe: "explainer" });
      expect(db.getVideo("old2")?.format).toBe("reel");
      expect(db.getSetting("default_voice")).toBeNull();
      db.closeDb();
      expect(db.getVideo("old1")?.format).toBe("landscape"); // idempotent re-open
    } finally {
      db.closeDb();
      if (prev === undefined) delete process.env.DB_PATH; else process.env.DB_PATH = prev;
    }
  });
});

describe("scripts and renders", () => {
  it("numbers script and render versions per video", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    expect(db.addScript(v.id, { a: 1 }, null)).toBe(1);
    expect(db.addScript(v.id, { a: 2 }, "punchier")).toBe(2);
    expect(db.getScript(v.id)?.script).toEqual({ a: 2 });
    expect(db.getScript(v.id, 1)?.script).toEqual({ a: 1 });
    expect(db.listScripts(v.id).map((s) => s.note)).toEqual([null, "punchier"]);
    expect(db.addRender(v.id, { path: "/r/v1.mp4", posterPath: null, durationS: 30 })).toBe(1);
    expect(db.listRenders(v.id)[0].durationS).toBe(30);
  });
});

describe("jobs", () => {
  it("claims queued jobs oldest first, one at a time", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    const a = db.enqueueJob(v.id, "script", { note: "n" });
    db.enqueueJob(v.id, "build", { mode: "new" });
    const c1 = db.claimNextJob();
    expect(c1?.id).toBe(a.id);
    expect(c1?.state).toBe("running");
    expect(c1?.payload).toEqual({ note: "n" });
    db.finishJob(a.id, "done");
    expect(db.claimNextJob()?.kind).toBe("build");
    expect(db.claimNextJob()).toBeNull();
  });

  it("marks running jobs interrupted on restart", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    db.updateVideo(v.id, { status: "building" });
    db.enqueueJob(v.id, "build", { mode: "new" });
    db.claimNextJob();
    expect(db.markInterrupted()).toBe(1);
    expect(db.getVideo(v.id)?.status).toBe("interrupted");
    expect(db.claimNextJob()).toBeNull();
  });

  it("leaves queued and done jobs untouched on restart", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    const done = db.enqueueJob(v.id, "script", {});
    db.claimNextJob();
    db.finishJob(done.id, "done");
    db.enqueueJob(v.id, "build", { mode: "new" });
    expect(db.markInterrupted()).toBe(0);
    expect(db.getVideo(v.id)?.status).toBe("scripting");
    expect(db.claimNextJob()?.kind).toBe("build");
  });

  it("marks an interrupted script job as script_failed", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    db.enqueueJob(v.id, "script", {});
    db.claimNextJob();
    db.markInterrupted();
    expect(db.getVideo(v.id)?.status).toBe("script_failed");
  });
});

describe("events and settings", () => {
  it("lists events after an id", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    db.addEvent(v.id, "log", "one");
    db.addEvent(v.id, "stage", "voice");
    const all = db.listEvents(v.id);
    expect(all.map((e) => e.text)).toEqual(["one", "voice"]);
    expect(db.listEvents(v.id, all[0].id).map((e) => e.text)).toEqual(["voice"]);
  });

  it("replays more events than one page holds, in order, from any cursor", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    for (let i = 0; i < 1300; i++) db.addEvent(v.id, "log", `line ${i}`);
    const page = db.listEvents(v.id);
    expect(page).toHaveLength(500);
    let after = 0;
    const seen: string[] = [];
    for (;;) {
      const batch = db.listEvents(v.id, after);
      if (!batch.length) break;
      seen.push(...batch.map((e) => e.text));
      after = batch[batch.length - 1].id;
    }
    expect(seen).toEqual(Array.from({ length: 1300 }, (_, i) => `line ${i}`));
  });

  it("keeps long event text whole up to the cap and marks what it cut", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    const fits = "a".repeat(db.EVENT_MAX_CHARS);
    db.addEvent(v.id, "tool_result", fits);
    db.addEvent(v.id, "tool_result", fits + "b".repeat(1234));
    const [whole, cut] = db.listEvents(v.id);
    expect(whole.text).toBe(fits);
    expect(cut.text).toBe(`${fits}\n… (1234 more chars)`);
    expect(cut.kind).toBe("tool_result");
  });

  it("stores settings", () => {
    expect(db.getSetting("k")).toBeNull();
    db.setSetting("k", "v");
    db.setSetting("k", "w");
    expect(db.getSetting("k")).toBe("w");
  });
});

describe("stop flag", () => {
  const mk = () => db.createVideo({ format: "reel", input: "x", options: {} });

  it("defaults to not requested and round-trips through updateVideo", () => {
    const v = mk();
    expect(v.stopRequested).toBe(false);
    db.requestStop(v.id);
    expect(db.getVideo(v.id)!.stopRequested).toBe(true);
    expect(db.updateVideo(v.id, { stopRequested: false }).stopRequested).toBe(false);
  });

  it("adds the column to an old database, keeps its rows unrequested, and reopens cleanly", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mig-")), "old.db");
    const old = new Database(f);
    old.exec(`CREATE TABLE videos (
      id TEXT PRIMARY KEY, format TEXT NOT NULL, input TEXT NOT NULL, options TEXT NOT NULL,
      title TEXT, status TEXT NOT NULL, stage TEXT, progress INTEGER NOT NULL DEFAULT 0,
      session_id TEXT, error TEXT, script_version INTEGER NOT NULL DEFAULT 0,
      render_version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO videos (id, format, input, options, status, created_at, updated_at)
        VALUES ('old1', 'reel', 'x', '{}', 'ready', 't', 't');`);
    old.close();
    const prev = process.env.DB_PATH;
    process.env.DB_PATH = f;
    try {
      db.closeDb();
      expect(db.getVideo("old1")?.stopRequested).toBe(false);
      db.requestStop("old1");
      db.closeDb();
      expect(db.getVideo("old1")?.stopRequested).toBe(true);
    } finally {
      db.closeDb();
      if (prev === undefined) delete process.env.DB_PATH; else process.env.DB_PATH = prev;
    }
  });

  it("restart leaves a stopped video alone and clears a leftover flag on a video that is not building", () => {
    const stopped = mk();
    db.updateVideo(stopped.id, { status: "stopped", error: "Stopped by you" });
    db.enqueueJob(stopped.id, "build", { mode: "new" });
    db.claimNextJob();
    const ready = mk();
    db.updateVideo(ready.id, { status: "ready" });
    db.requestStop(ready.id);
    db.markInterrupted();
    expect(db.getVideo(stopped.id)).toMatchObject({ status: "stopped", error: "Stopped by you" });
    expect(db.getVideo(ready.id)!.stopRequested).toBe(false);
  });

  it("cancels only queued jobs", () => {
    const v = mk();
    const running = db.enqueueJob(v.id, "build", {});
    db.claimNextJob();
    db.enqueueJob(v.id, "build", {});
    db.enqueueJob(v.id, "script", {});
    expect(db.cancelQueuedJobs(v.id, "build")).toBe(1);
    expect(db.claimNextJob()?.kind).toBe("script");
    expect(running.id).toBeGreaterThan(0);
  });
});
