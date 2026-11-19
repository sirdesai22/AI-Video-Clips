"use client";
import { useState } from "react";
import { BottomBar, Disclosure } from "./ui";
import LogList from "./LogList";
import type { VideoDetail } from "@/lib/actions";
import { formatUsd } from "@/lib/usage";
import { STOPPED_MESSAGE, type Video, type VideoEvent } from "@/lib/types";

export default function FailedView({ video, events, usage, onChange }: {
  video: Video; events: VideoEvent[]; usage?: VideoDetail["usage"]; onChange: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const isScript = video.status === "script_failed";
  const scriptStopped = isScript && video.error === STOPPED_MESSAGE;
  async function retry() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/videos/${video.id}/${isScript ? "script" : "build"}`, { method: "POST", body: JSON.stringify({ action: "retry" }) });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setMsg(d.error ?? "That didn't work.");
        return;
      }
      await onChange();
    } catch {
      setMsg("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 py-6">
      <h1 className="text-xl font-semibold">
        {scriptStopped ? "You stopped the script" : isScript ? "Couldn't write a script" : video.status === "stopped" ? "You stopped this video" :
          video.status === "interrupted" ? "This video was interrupted" : "This video didn't finish"}
      </h1>
      <p className="text-sm text-muted">{video.error ?? "Something went wrong."}</p>
      {!isScript && <p className="text-sm text-muted">{video.status === "stopped" ? "Resume" : "Retry"} picks up where it stopped; finished parts are kept.</p>}
      {usage && <p className="text-sm text-muted">Spent so far ≈ {formatUsd(usage.totalUsd)} (est.)</p>}
      <Disclosure summary="Full log"><LogList events={events} /></Disclosure>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      <BottomBar><button className="btn-primary" disabled={busy} onClick={retry}>{video.status === "stopped" ? "Resume" : scriptStopped ? "Write the script again" : "Try again"}</button></BottomBar>
    </div>
  );
}
