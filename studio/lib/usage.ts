import type { AgentUsage, UsageKind, UsageRow } from "./types";

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);

/** Reads the cost fields of a `result` message (stream-json) or the single `--output-format json` object. */
export function parseUsage(msg: Record<string, unknown>): AgentUsage | undefined {
  if (typeof msg.total_cost_usd !== "number" || !Number.isFinite(msg.total_cost_usd)) return undefined;
  const u = (msg.usage && typeof msg.usage === "object" ? msg.usage : {}) as Record<string, unknown>;
  return {
    costUsd: num(msg.total_cost_usd),
    durationMs: num(msg.duration_ms),
    numTurns: num(msg.num_turns),
    inputTokens: num(u.input_tokens),
    outputTokens: num(u.output_tokens),
    cacheReadTokens: num(u.cache_read_input_tokens),
    cacheCreationTokens: num(u.cache_creation_input_tokens),
  };
}

export function formatUsd(n: number): string {
  return n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function formatTokens(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

export function usageLine(u: AgentUsage): string {
  return `est. ${formatUsd(u.costUsd)} · ${formatDuration(u.durationMs / 1000)} · ${u.numTurns} turns · ` +
    `${formatTokens(u.inputTokens)} in / ${formatTokens(u.outputTokens)} out tokens` +
    (u.cacheReadTokens ? ` · ${formatTokens(u.cacheReadTokens)} cached` : "");
}

export interface KindUsage { costUsd: number; durationMs: number; runs: number }
export interface VideoUsage {
  scriptUsd: number;
  totalUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  byKind: Record<UsageKind, KindUsage>;
}

/** Null when nothing was recorded (a video made before costs were tracked). */
export function summarizeUsage(rows: UsageRow[]): VideoUsage | null {
  if (!rows.length) return null;
  const byKind: VideoUsage["byKind"] = {
    script: { costUsd: 0, durationMs: 0, runs: 0 },
    assets: { costUsd: 0, durationMs: 0, runs: 0 },
    build: { costUsd: 0, durationMs: 0, runs: 0 },
  };
  const out: VideoUsage = { scriptUsd: 0, totalUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0, byKind };
  for (const r of rows) {
    const k = byKind[r.kind];
    k.costUsd += r.costUsd;
    k.durationMs += r.durationMs;
    k.runs += 1;
    out.totalUsd += r.costUsd;
    out.inputTokens += r.inputTokens;
    out.outputTokens += r.outputTokens;
    out.cacheReadTokens += r.cacheReadTokens;
    out.cacheCreationTokens += r.cacheCreationTokens;
  }
  out.scriptUsd = byKind.script.costUsd;
  return out;
}

/** Cost of the assets and build runs that made one render version; null when none were recorded. */
export function renderCost(rows: UsageRow[], version: number): number | null {
  const mine = rows.filter((r) => r.kind !== "script" && r.ref === version);
  return mine.length ? mine.reduce((a, r) => a + r.costUsd, 0) : null;
}
