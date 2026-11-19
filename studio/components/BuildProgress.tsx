"use client";
import { useEffect, useState } from "react";
import { Disclosure } from "./ui";
import LogList from "./LogList";
import { stageLabel, stageSteps, type Step } from "@/lib/stages";
import { formatDuration } from "@/lib/usage";
import type { Video, VideoEvent } from "@/lib/types";

function StopControl({ video }: { video: Video }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function stop() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/videos/${video.id}/stop`, { method: "POST" });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setMsg(d.error ?? "Couldn't stop it. Try again.");
        return;
      }
      setAsking(false);
    } catch {
      setMsg("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }
  if (video.stopRequested) return <p className="text-sm text-muted" role="status">Stopping…</p>;
  const question = video.status === "scripting" ? "Stop writing this script?" : "Stop making this video?";
  return (
    <div className="flex flex-col items-center gap-2">
      {asking ? (
        <div className="flex items-center gap-3" role="group" aria-label={question}>
          <span className="text-sm">{question}</span>
          <button className="btn-secondary" disabled={busy} onClick={stop}>Stop</button>
          <button className="btn-secondary" disabled={busy} onClick={() => { setAsking(false); setMsg(null); }}>Keep going</button>
        </div>
      ) : (
        <button className="btn-secondary" onClick={() => setAsking(true)}>Stop</button>
      )}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
    </div>
  );
}

const CHIP: Record<Step["state"], string> = {
  done: "border-line",
  current: "border-accent bg-accent/10 font-semibold",
  next: "border-dashed border-muted",
  upcoming: "border-line text-muted opacity-70",
  skipped: "border-line text-muted opacity-70",
};

function Mark({ state }: { state: Step["state"] }) {
  if (state === "done") return <span aria-hidden className="text-accent">✓</span>;
  if (state === "current") return <span aria-hidden className="inline-block h-3 w-3 rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin" />;
  if (state === "skipped") return <span aria-hidden>–</span>;
  return <span aria-hidden>{state === "next" ? "→" : "○"}</span>;
}

export function StageSteps({ steps }: { steps: Step[] }) {
  return (
    <ol aria-label="Stages" className="flex flex-wrap gap-2">
      {steps.map((st) => (
        <li key={st.key} aria-current={st.state === "current" ? "step" : undefined}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${CHIP[st.state]}`}>
          <Mark state={st.state} />
          <span>{st.label}</span>
          <span className="sr-only">{st.state}</span>
          {st.state === "skipped" && <span className="text-xs">skipped</span>}
        </li>
      ))}
    </ol>
  );
}

const firstLine = (t: string) => t.split("\n", 1)[0];

export default function BuildProgress({ video, events, scenes, hasAssets, narrated }: {
  video: Video; events: VideoEvent[]; scenes: string[]; hasAssets: boolean; narrated: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const started = new Date(video.updatedAt).getTime();
  const lastStart = events.findLast((e) => e.kind === "log" && e.text.startsWith("build "));
  const since = lastStart ? new Date(lastStart.ts).getTime() : started;
  const secs = Math.max(0, Math.round((now - since) / 1000));
  const scripting = video.status === "scripting";
  const pct = video.status === "queued" || scripting ? 0 : video.progress;
  const label = video.status === "queued" ? "Waiting for the previous video" :
    scripting ? "Writing the script" : stageLabel(video.stage ?? "");
  const steps = stageSteps({ status: video.status, stage: video.stage, hasAssets, narrated, events });
  const next = steps.find((st) => st.state === "next");
  const nextText = scripting ? "you review the script, then the video is built"
    : !next ? null : next.key === "done" ? "finishing up" : stageLabel(next.key);
  const lastTool = events.findLast((e) => e.kind === "tool");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 py-6">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-lg font-semibold">{label}…</p>
          <p className="text-lg font-semibold tabular-nums">{pct}%</p>
        </div>
        <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
          className="h-3 w-full overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-muted">{video.status === "queued" ? "" : `${formatDuration(secs)} · `}You can close this page; we&apos;ll keep going.</p>
      </div>
      {(video.status === "queued" || video.status === "building" || video.status === "scripting") && <StopControl video={video} />}
      <div className="flex flex-col gap-2">
        <StageSteps steps={steps} />
        {nextText && <p className="text-sm"><span className="text-muted">Next:</span> {nextText}</p>}
      </div>
      <p className="flex gap-2 text-sm" aria-label="Current action">
        <span className="shrink-0 text-muted">Now:</span>
        <span className="min-w-0 truncate font-mono text-xs leading-5" title={lastTool?.text}>{lastTool ? firstLine(lastTool.text) : label}</span>
      </p>
      <LogList events={events} />
      {scenes.length > 0 && (
        <Disclosure summary="Scenes">
          <ol className="list-decimal pl-5 text-sm">{scenes.map((sc, i) => <li key={i}>{sc}</li>)}</ol>
        </Disclosure>
      )}
    </div>
  );
}
