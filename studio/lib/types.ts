export type Format = "reel" | "landscape";
export type RecipeId = "explainer" | "product-launch" | "motion-graphic" | "data-story" | "pr-video" | "custom";
export type VideoStatus =
  | "scripting" | "script_ready" | "script_failed"
  | "queued" | "building" | "ready" | "failed" | "interrupted" | "stopped";
export const STOPPED_MESSAGE = "Stopped by you";
export type JobKind = "script" | "build";
export type JobState = "queued" | "running" | "done" | "failed";
/** stage/log/error are the worker's own lines; the rest mirror what the agent and its tools print. */
export type EventKind =
  | "stage" | "log" | "error"
  | "agent" | "thinking" | "tool" | "tool_result" | "system" | "result" | "stderr" | "raw";

export type UsageKind = "script" | "assets" | "build";
/** What one `claude -p` run reports on its final result line. Money is the CLI's own estimate. */
export interface AgentUsage {
  costUsd: number;
  durationMs: number;
  numTurns: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

export interface VideoOptions {
  tone?: string;
  length?: string;
  audience?: string;
  voice?: string;
  exactWording?: string;
  cta?: string;
  angle?: string;
  palette?: string;
  voiceTone?: string;
  musicMood?: string;
}

export interface Video {
  id: string;
  format: Format;
  recipe: RecipeId;
  input: string;
  options: VideoOptions;
  title: string | null;
  status: VideoStatus;
  stage: string | null;
  progress: number;
  sessionId: string | null;
  error: string | null;
  stopRequested: boolean;
  scriptVersion: number;
  renderVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface Job {
  id: number;
  videoId: string;
  kind: JobKind;
  payload: Record<string, unknown>;
  state: JobState;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface VideoEvent { id: number; videoId: string; ts: string; kind: EventKind; text: string }
export interface Render {
  videoId: string; version: number; path: string; posterPath: string | null; durationS: number; createdAt: string;
  /** Wall-clock seconds from the build job's start to its finished render; null before this was recorded. */
  buildSeconds: number | null;
}
/** `ref` is the render version a build or assets run was making; null for a script run. */
export interface UsageRow extends AgentUsage { id: number; videoId: string; kind: UsageKind; ref: number | null; createdAt: string }
export interface ScriptRow { videoId: string; version: number; script: unknown; note: string | null; createdAt: string }

/** payload of a "script" job */
export interface ScriptPayload { note?: string }
/** payload of a "build" job */
export interface BuildPayload { mode: "new" | "revise" | "retry"; request?: string }
