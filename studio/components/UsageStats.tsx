import type { VideoDetail } from "@/lib/actions";
import { formatDuration, formatTokens, formatUsd } from "@/lib/usage";

type Render = VideoDetail["renders"][number];

/** Cost and time of the shown version; for several versions, also the running total. Nothing when none was recorded. */
export function UsageStats({ render, usage, versions }: { render: Render; usage: VideoDetail["usage"] | undefined; versions: number }) {
  const items: string[] = [];
  if (versions > 1) {
    if (render.costUsd != null) items.push(`This version ≈ ${formatUsd(render.costUsd)} (est.)`);
    if (usage) items.push(`Total ≈ ${formatUsd(usage.totalUsd)} incl. script (est.)`);
  } else if (usage) {
    items.push(`Cost ≈ ${formatUsd(usage.totalUsd)} (est.)`);
  }
  if (render.buildSeconds != null) items.push(`Made in ${formatDuration(render.buildSeconds)}`);
  if (!items.length) return null;
  return (
    <ul aria-label="Cost and time" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
      {items.map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}

export function UsageBreakdown({ usage }: { usage: NonNullable<VideoDetail["usage"]> }) {
  const rows = (["script", "assets", "build"] as const).filter((k) => usage.byKind[k].runs > 0);
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">Cost breakdown <span className="font-normal text-muted">(estimate, Claude only)</span></p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-muted">
        {rows.map((k) => (
          <div key={k} className="contents">
            <dt className="capitalize">{k}</dt>
            <dd>{formatUsd(usage.byKind[k].costUsd)} · {usage.byKind[k].runs} {usage.byKind[k].runs === 1 ? "run" : "runs"}</dd>
          </div>
        ))}
        <dt>Total</dt>
        <dd>{formatUsd(usage.totalUsd)}</dd>
        <dt>Tokens</dt>
        <dd>{formatTokens(usage.inputTokens)} in · {formatTokens(usage.outputTokens)} out · {formatTokens(usage.cacheReadTokens)} cached</dd>
      </dl>
    </div>
  );
}
