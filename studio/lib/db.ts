import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { customAlphabet } from "nanoid";
import { dbPath } from "./paths";
import type {
  AgentUsage, EventKind, Format, Job, JobKind, RecipeId, Render, ScriptRow, UsageKind, UsageRow, Video, VideoEvent,
  VideoOptions, VideoStatus,
} from "./types";
import { STOPPED_MESSAGE } from "./types";

const newId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 10);
const now = () => new Date().toISOString();
let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;
  const p = dbPath();
  if (p !== ":memory:") fs.mkdirSync(path.dirname(p), { recursive: true });
  db = new Database(p);
  db.pragma("busy_timeout = 5000");
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY, format TEXT NOT NULL, input TEXT NOT NULL, options TEXT NOT NULL,
      title TEXT, status TEXT NOT NULL, stage TEXT, progress INTEGER NOT NULL DEFAULT 0,
      session_id TEXT, error TEXT, script_version INTEGER NOT NULL DEFAULT 0,
      render_version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS scripts (
      video_id TEXT NOT NULL, version INTEGER NOT NULL, json TEXT NOT NULL, note TEXT,
      created_at TEXT NOT NULL, PRIMARY KEY (video_id, version));
    CREATE TABLE IF NOT EXISTS renders (
      video_id TEXT NOT NULL, version INTEGER NOT NULL, path TEXT NOT NULL, poster_path TEXT,
      duration_s REAL NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (video_id, version));
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, kind TEXT NOT NULL,
      payload TEXT NOT NULL, state TEXT NOT NULL, started_at TEXT, finished_at TEXT);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, ts TEXT NOT NULL,
      kind TEXT NOT NULL, text TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_video ON events (video_id, id);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, kind TEXT NOT NULL, ref INTEGER,
      cost_usd REAL NOT NULL, duration_ms INTEGER NOT NULL, num_turns INTEGER NOT NULL,
      input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL,
      cache_read_tokens INTEGER NOT NULL, cache_creation_tokens INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS usage_video ON usage (video_id);
  `);
  const cols = db.prepare(`PRAGMA table_info(videos)`).all() as { name: string }[];
  if (!cols.some((c) => c.name === "recipe")) {
    try {
      db.exec(`ALTER TABLE videos ADD COLUMN recipe TEXT NOT NULL DEFAULT 'explainer'`);
    } catch (e) {
      if (!/duplicate column/i.test(String(e))) throw e;
    }
    // Upgrade only: the old hard-wired default voice becomes "let the script writer pick".
    db.exec(`DELETE FROM settings WHERE key='default_voice' AND value='am_michael'`);
  }
  if (!cols.some((c) => c.name === "stop_requested")) {
    try {
      db.exec(`ALTER TABLE videos ADD COLUMN stop_requested INTEGER NOT NULL DEFAULT 0`);
    } catch (e) {
      if (!/duplicate column/i.test(String(e))) throw e;
    }
  }
  const renderCols = db.prepare(`PRAGMA table_info(renders)`).all() as { name: string }[];
  if (!renderCols.some((c) => c.name === "build_seconds")) {
    try {
      db.exec(`ALTER TABLE renders ADD COLUMN build_seconds REAL`);
    } catch (e) {
      if (!/duplicate column/i.test(String(e))) throw e;
    }
  }
  db.exec(`UPDATE videos SET format = 'landscape' WHERE format = 'explainer'`);
  return db;
}

export function closeDb() {
  db?.close();
  db = null;
}

type Row = Record<string, unknown>;

function toVideo(r: Row): Video {
  return {
    id: r.id as string,
    format: r.format as Format,
    recipe: r.recipe as RecipeId,
    input: r.input as string,
    options: JSON.parse(r.options as string) as VideoOptions,
    title: (r.title as string) ?? null,
    status: r.status as VideoStatus,
    stage: (r.stage as string) ?? null,
    progress: r.progress as number,
    sessionId: (r.session_id as string) ?? null,
    error: (r.error as string) ?? null,
    stopRequested: r.stop_requested === 1,
    scriptVersion: r.script_version as number,
    renderVersion: r.render_version as number,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function toJob(r: Row): Job {
  return {
    id: r.id as number,
    videoId: r.video_id as string,
    kind: r.kind as JobKind,
    payload: JSON.parse(r.payload as string),
    state: r.state as Job["state"],
    startedAt: (r.started_at as string) ?? null,
    finishedAt: (r.finished_at as string) ?? null,
  };
}

export function createVideo(v: { format: Format; recipe?: RecipeId; input: string; options: VideoOptions }): Video {
  const id = newId();
  const t = now();
  getDb()
    .prepare(`INSERT INTO videos (id, format, recipe, input, options, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, 'scripting', ?, ?)`)
    .run(id, v.format, v.recipe ?? "explainer", v.input, JSON.stringify(v.options), t, t);
  return getVideo(id)!;
}

export function getVideo(id: string): Video | null {
  const r = getDb().prepare(`SELECT * FROM videos WHERE id = ?`).get(id) as Row | undefined;
  return r ? toVideo(r) : null;
}

export function listVideos(limit = 30): Video[] {
  return (getDb().prepare(`SELECT * FROM videos ORDER BY created_at DESC LIMIT ?`).all(limit) as Row[]).map(toVideo);
}

export type VideoPatch = Partial<Pick<Video,
  "title" | "status" | "stage" | "progress" | "sessionId" | "error" | "stopRequested" | "scriptVersion" | "renderVersion">>;

const COLS: Record<keyof VideoPatch, string> = {
  title: "title", status: "status", stage: "stage", progress: "progress", sessionId: "session_id",
  error: "error", stopRequested: "stop_requested", scriptVersion: "script_version", renderVersion: "render_version",
};

export function updateVideo(id: string, patch: VideoPatch): Video {
  const keys = Object.keys(patch) as (keyof VideoPatch)[];
  if (keys.length) {
    const sets = keys.map((k) => `${COLS[k]} = ?`).join(", ");
    getDb()
      .prepare(`UPDATE videos SET ${sets}, updated_at = ? WHERE id = ?`)
      .run(...keys.map((k) => (typeof patch[k] === "boolean" ? Number(patch[k]) : patch[k] ?? null)), now(), id);
  }
  const v = getVideo(id);
  if (!v) throw new Error(`video ${id} not found`);
  return v;
}

export function addScript(videoId: string, script: unknown, note: string | null): number {
  const d = getDb();
  return d.transaction(() => {
    const next = ((d.prepare(`SELECT MAX(version) AS m FROM scripts WHERE video_id = ?`).get(videoId) as Row).m as number ?? 0) + 1;
    d.prepare(`INSERT INTO scripts (video_id, version, json, note, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(videoId, next, JSON.stringify(script), note, now());
    return next;
  }).immediate();
}

export function getScript(videoId: string, version?: number): ScriptRow | null {
  const r = (version === undefined
    ? getDb().prepare(`SELECT * FROM scripts WHERE video_id = ? ORDER BY version DESC LIMIT 1`).get(videoId)
    : getDb().prepare(`SELECT * FROM scripts WHERE video_id = ? AND version = ?`).get(videoId, version)) as Row | undefined;
  return r ? {
    videoId, version: r.version as number, script: JSON.parse(r.json as string),
    note: (r.note as string) ?? null, createdAt: r.created_at as string,
  } : null;
}

export function listScripts(videoId: string): Omit<ScriptRow, "script">[] {
  return (getDb().prepare(`SELECT version, note, created_at FROM scripts WHERE video_id = ? ORDER BY version`).all(videoId) as Row[])
    .map((r) => ({ videoId, version: r.version as number, note: (r.note as string) ?? null, createdAt: r.created_at as string }));
}

export function addRender(
  videoId: string, r: { path: string; posterPath: string | null; durationS: number; buildSeconds?: number | null },
): number {
  const d = getDb();
  return d.transaction(() => {
    const next = ((d.prepare(`SELECT MAX(version) AS m FROM renders WHERE video_id = ?`).get(videoId) as Row).m as number ?? 0) + 1;
    d.prepare(`INSERT INTO renders (video_id, version, path, poster_path, duration_s, build_seconds, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(videoId, next, r.path, r.posterPath, r.durationS, r.buildSeconds ?? null, now());
    return next;
  }).immediate();
}

export function listRenders(videoId: string): Render[] {
  return (getDb().prepare(`SELECT * FROM renders WHERE video_id = ? ORDER BY version`).all(videoId) as Row[]).map((r) => ({
    videoId, version: r.version as number, path: r.path as string, posterPath: (r.poster_path as string) ?? null,
    durationS: r.duration_s as number, createdAt: r.created_at as string, buildSeconds: (r.build_seconds as number) ?? null,
  }));
}

export function addUsage(videoId: string, kind: UsageKind, ref: number | null, u: AgentUsage): void {
  getDb()
    .prepare(`INSERT INTO usage (video_id, kind, ref, cost_usd, duration_ms, num_turns, input_tokens, output_tokens,
              cache_read_tokens, cache_creation_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(videoId, kind, ref, u.costUsd, Math.round(u.durationMs), u.numTurns, u.inputTokens, u.outputTokens,
      u.cacheReadTokens, u.cacheCreationTokens, now());
}

export function listUsage(videoId: string): UsageRow[] {
  return (getDb().prepare(`SELECT * FROM usage WHERE video_id = ? ORDER BY id`).all(videoId) as Row[]).map((r) => ({
    id: r.id as number, videoId, kind: r.kind as UsageKind, ref: (r.ref as number) ?? null,
    costUsd: r.cost_usd as number, durationMs: r.duration_ms as number, numTurns: r.num_turns as number,
    inputTokens: r.input_tokens as number, outputTokens: r.output_tokens as number,
    cacheReadTokens: r.cache_read_tokens as number, cacheCreationTokens: r.cache_creation_tokens as number,
    createdAt: r.created_at as string,
  }));
}

export function enqueueJob(videoId: string, kind: JobKind, payload: object = {}): Job {
  const info = getDb()
    .prepare(`INSERT INTO jobs (video_id, kind, payload, state) VALUES (?, ?, ?, 'queued')`)
    .run(videoId, kind, JSON.stringify(payload));
  return toJob(getDb().prepare(`SELECT * FROM jobs WHERE id = ?`).get(info.lastInsertRowid) as Row);
}

export function claimNextJob(): Job | null {
  const d = getDb();
  return d.transaction(() => {
    const r = d.prepare(`SELECT * FROM jobs WHERE state = 'queued' ORDER BY id LIMIT 1`).get() as Row | undefined;
    if (!r) return null;
    const t = now();
    d.prepare(`UPDATE jobs SET state = 'running', started_at = ? WHERE id = ?`).run(t, r.id);
    return toJob({ ...r, state: "running", started_at: t });
  }).immediate();
}

export function finishJob(id: number, state: "done" | "failed"): void {
  getDb().prepare(`UPDATE jobs SET state = ?, finished_at = ? WHERE id = ?`).run(state, now(), id);
}

export function requestStop(id: string): void {
  getDb().prepare(`UPDATE videos SET stop_requested = 1, updated_at = ? WHERE id = ?`).run(now(), id);
}

/** Fails the video's queued jobs of one kind that no worker has claimed. Returns how many it cancelled. */
export function cancelQueuedJobs(videoId: string, kind: JobKind): number {
  return getDb()
    .prepare(`UPDATE jobs SET state = 'failed', finished_at = ? WHERE video_id = ? AND kind = ? AND state = 'queued'`)
    .run(now(), videoId, kind).changes;
}

/** Ends a stopped script write. A rewrite keeps the script that was ready; a first script becomes a failure the owner can retry. */
export function settleStoppedScript(videoId: string): void {
  if ((getVideo(videoId)?.scriptVersion ?? 0) > 0) {
    updateVideo(videoId, { status: "script_ready", error: null, stopRequested: false });
    addEvent(videoId, "log", "stopped by you; kept the current script");
    return;
  }
  updateVideo(videoId, { status: "script_failed", error: STOPPED_MESSAGE, stopRequested: false });
  addEvent(videoId, "log", "stopped by you");
}

export function markInterrupted(): number {
  const d = getDb();
  const running = d.prepare(`SELECT * FROM jobs WHERE state = 'running'`).all() as Row[];
  for (const r of running) {
    finishJob(r.id as number, "failed");
    if (getVideo(r.video_id as string)?.status === "stopped") continue;
    updateVideo(r.video_id as string, {
      status: r.kind === "script" ? "script_failed" : "interrupted",
      error: "Stopped because the app restarted",
    });
  }
  d.prepare(`UPDATE videos SET stop_requested = 0 WHERE status != 'building' AND stop_requested = 1`).run();
  return running.length;
}

export const EVENT_MAX_CHARS = 20000;

/** Text past the cap is cut with an explicit marker saying how much, never silently. */
export function addEvent(videoId: string, kind: EventKind, text: string): void {
  const cut = text.length > EVENT_MAX_CHARS
    ? `${text.slice(0, EVENT_MAX_CHARS)}\n… (${text.length - EVENT_MAX_CHARS} more chars)`
    : text;
  getDb().prepare(`INSERT INTO events (video_id, ts, kind, text) VALUES (?, ?, ?, ?)`).run(videoId, now(), kind, cut);
}

export function listEvents(videoId: string, afterId = 0, limit = 500): VideoEvent[] {
  return (getDb().prepare(`SELECT * FROM events WHERE video_id = ? AND id > ? ORDER BY id LIMIT ?`).all(videoId, afterId, limit) as Row[])
    .map((r) => ({ id: r.id as number, videoId, ts: r.ts as string, kind: r.kind as EventKind, text: r.text as string }));
}

export function getSetting(key: string): string | null {
  const r = getDb().prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as Row | undefined;
  return r ? (r.value as string) : null;
}

export function deleteSetting(key: string): void {
  getDb().prepare(`DELETE FROM settings WHERE key = ?`).run(key);
}

export function setSetting(key: string, value: string): void {
  getDb().prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
}
