import type { AgentUsage, EventKind, VideoStatus } from "./types";
import { parseUsage, usageLine } from "./usage";

export const STAGES = [
  { name: "assets", short: "Assets", label: "Making characters and assets", weight: 6 },
  { name: "voice", short: "Voice", label: "Recording voice", weight: 9 },
  { name: "music", short: "Music", label: "Adding music", weight: 9 },
  { name: "look", short: "Look", label: "Designing the look", weight: 4 },
  { name: "scenes", short: "Scenes", label: "Building scenes", weight: 42 },
  { name: "check", short: "Check", label: "Checking frames", weight: 15 },
  { name: "render", short: "Render", label: "Rendering", weight: 15 },
] as const;

export type StageName = (typeof STAGES)[number]["name"];

export interface LogEntry { kind: EventKind; text: string }

export interface ParsedLine {
  sessionId?: string;
  /** Everything the line says, in order; nothing is dropped. */
  entries: LogEntry[];
  stage?: StageName;
  /** Paths the agent wrote or edited with a tool call. */
  files: string[];
  result?: { isError: boolean; text: string; usage?: AgentUsage };
}

export const stageIndex = (name: string) => STAGES.findIndex((s) => s.name === name);

export function stageLabel(name: string): string {
  return STAGES.find((s) => s.name === name)?.label ?? "Working";
}

export function progressAtStart(name: StageName): number {
  let acc = 0;
  for (const s of STAGES) {
    if (s.name === name) return acc;
    acc += s.weight;
  }
  return 0;
}

// The worker sets the assets stage itself, so the build agent has no marker for it.
const MARKER = /STAGE:\s*(voice|music|look|scenes|check|render)\b/i;

function inferFromCommand(cmd: string): StageName | undefined {
  if (/hyperframes\s+tts\b/.test(cmd)) return "voice";
  if (/hyperframes\s+render\b/.test(cmd)) return "render";
  if (/hyperframes\s+(check|snapshot)\b/.test(cmd)) return "check";
  return undefined;
}

const DETAIL_KEYS = ["command", "file_path", "url", "pattern", "skill"];
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit"]);

/** The tool call's headline, then its full input unless the headline already is the whole input. */
function toolText(name: string, input: Record<string, unknown>): string {
  const key = DETAIL_KEYS.find((k) => input[k] != null);
  const head = key ? `${name}: ${String(input[key])}` : name;
  return Object.keys(input).length > (key ? 1 : 0) ? `${head}\n${JSON.stringify(input, null, 2)}` : head;
}

function blockText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : JSON.stringify(content);
  return content.map((b) => (b?.type === "text" && typeof b.text === "string" ? b.text : b?.type === "image" ? "[image]" : JSON.stringify(b))).join("\n");
}

const rest = (msg: Record<string, unknown>) => {
  const more = { ...msg };
  for (const k of ["type", "subtype", "session_id", "uuid"]) delete more[k];
  return Object.keys(more).length ? JSON.stringify(more) : "";
};

export function parseStreamLine(line: string): ParsedLine {
  const out: ParsedLine = { entries: [], files: [] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let msg: Record<string, any> | null = null;
  try { msg = JSON.parse(line); } catch { /* not JSON: logged raw below */ }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    out.entries.push({ kind: "raw", text: line });
    return out;
  }
  if (typeof msg.session_id === "string" && (msg.type === "system" || msg.type === "result")) {
    out.sessionId = msg.session_id;
  }
  const blocks = Array.isArray(msg.message?.content) ? msg.message.content : null;
  if (msg.type === "assistant" && blocks) {
    for (const c of blocks) {
      if (c?.type === "text" && typeof c.text === "string") {
        out.entries.push({ kind: "agent", text: c.text });
        const m = MARKER.exec(c.text);
        if (m) out.stage = m[1].toLowerCase() as StageName;
      } else if (c?.type === "thinking") {
        out.entries.push({ kind: "thinking", text: String(c.thinking ?? "") });
      } else if (c?.type === "tool_use") {
        const input = (c.input ?? {}) as Record<string, unknown>;
        out.entries.push({ kind: "tool", text: toolText(String(c.name), input) });
        if (!out.stage && typeof input.command === "string") out.stage = inferFromCommand(input.command);
        if (WRITE_TOOLS.has(String(c.name)) && typeof input.file_path === "string") out.files.push(input.file_path);
      } else {
        out.entries.push({ kind: "system", text: JSON.stringify(c) });
      }
    }
  } else if (msg.type === "user" && blocks) {
    for (const c of blocks) {
      if (c?.type === "tool_result") {
        const text = blockText(c.content) || "(no output)";
        out.entries.push({ kind: "tool_result", text: c.is_error ? `error: ${text}` : text });
      } else {
        out.entries.push({ kind: "system", text: c?.type === "text" ? String(c.text) : JSON.stringify(c) });
      }
    }
  } else if (msg.type === "result") {
    const usage = parseUsage(msg);
    out.result = { isError: !!msg.is_error, text: String(msg.result ?? ""), usage };
    out.entries.push({
      kind: "result",
      text: `${msg.is_error ? "error" : "done"}${msg.subtype ? ` (${msg.subtype})` : ""}: ${out.result.text}${usage ? `\n${usageLine(usage)}` : ""}`,
    });
  } else {
    const label = [msg.type, msg.subtype].filter((x) => typeof x === "string").join(":") || "event";
    out.entries.push({ kind: "system", text: `${label} ${rest(msg)}`.trim() });
  }
  return out;
}

/** Progress inside the scenes stage: the share of composition files written, kept short of the next stage's start. */
export function sceneProgress(written: number, sceneCount: number): number {
  const scenes = STAGES[stageIndex("scenes")];
  const start = progressAtStart("scenes");
  if (sceneCount <= 0) return start;
  return start + Math.floor((scenes.weight - 1) * Math.min(written / sceneCount, 1));
}

export const isCompositionFile = (p: string) => /(^|\/)compositions\/.+\.html$/.test(p);

export type StepState = "done" | "current" | "next" | "upcoming" | "skipped";
export interface Step { key: string; label: string; state: StepState }

export interface StepInput {
  status: VideoStatus;
  stage: string | null;
  /** From the approved script; true until a script exists. */
  hasAssets: boolean;
  narrated: boolean;
  events: { kind: string; text: string }[];
}

/** Script, each build stage, then Done, each marked done / current / next / upcoming / skipped. */
export function stageSteps(i: StepInput): Step[] {
  const keys = [
    { key: "script", label: "Script" },
    ...STAGES.map((s) => ({ key: s.name as string, label: s.short })),
    { key: "done", label: "Done" },
  ];
  // Only this run's decisions count; an earlier run's skips must not leak into a revise.
  const runStart = i.events.findLastIndex((e) => e.kind === "log" && e.text.startsWith("build "));
  const run = i.events.slice(runStart + 1);
  const skipped = new Set<string>();
  if (!i.hasAssets || run.some((e) => e.kind === "log" && e.text.startsWith("assets skipped"))) skipped.add("assets");
  if (!i.narrated || run.some((e) => e.kind === "agent" && /skipped \(no narration\)/i.test(e.text))) skipped.add("voice");

  const si = i.stage ? stageIndex(i.stage) : -1;
  let current: number | null = null;
  let passed: number;
  if (i.status === "ready") passed = keys.length;
  else if (i.status === "scripting" || i.status === "script_failed") { current = 0; passed = 0; }
  else if (si >= 0) { current = 1 + si; passed = current; }
  else passed = 1;

  const nextFrom = current !== null ? current + 1 : passed;
  const next = keys.findIndex((k, idx) => idx >= nextFrom && !skipped.has(k.key));
  return keys.map((k, idx): Step => {
    const state: StepState = skipped.has(k.key) ? "skipped"
      : idx < passed ? "done"
      : idx === current ? "current"
      : idx === next ? "next" : "upcoming";
    return { ...k, state };
  });
}
