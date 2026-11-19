"use client";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EventKind, VideoEvent } from "@/lib/types";

const TONE: Record<EventKind, string> = {
  stage: "font-semibold text-accent",
  log: "text-ink",
  error: "font-semibold text-danger",
  agent: "text-ink",
  thinking: "italic text-muted",
  tool: "text-accent",
  tool_result: "text-muted",
  system: "text-muted opacity-80",
  result: "font-semibold text-warn",
  stderr: "text-warn",
  raw: "text-muted",
};
const TAG: Record<EventKind, string> = {
  stage: "stage", log: "log", error: "error", agent: "agent", thinking: "think", tool: "tool",
  tool_result: "output", system: "system", result: "result", stderr: "stderr", raw: "raw",
};

const clock = (ts: string) => new Date(ts).toLocaleTimeString([], { hour12: false });
const isLong = (t: string) => t.length > 240 || t.split("\n").length > 3;

const Row = memo(function Row({ e }: { e: VideoEvent }) {
  const [open, setOpen] = useState(false);
  const long = isLong(e.text);
  return (
    <li className={`flex flex-col gap-0.5 sm:flex-row sm:gap-2 ${TONE[e.kind]}`}>
      <span className="flex shrink-0 gap-2 text-[11px] text-muted sm:w-[8.5rem]">
        <time dateTime={e.ts}>{clock(e.ts)}</time>
        <span className="uppercase tracking-wide">{TAG[e.kind]}</span>
      </span>
      <div className="min-w-0 flex-1">
        <div className={`whitespace-pre-wrap break-words ${long && !open ? "line-clamp-3" : ""}`}>
          {e.kind === "stage" ? `— ${e.text} —` : e.text}
        </div>
        {long && (
          <button type="button" className="cursor-pointer text-[11px] text-muted underline" onClick={() => setOpen(!open)}>
            {open ? "Show less" : "Show all"}
          </button>
        )}
      </div>
    </li>
  );
});

/** Every event, oldest first, following the newest line until the reader scrolls up. */
export default function LogList({ events, className = "" }: { events: VideoEvent[]; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const toEnd = () => { if (box.current) box.current.scrollTop = box.current.scrollHeight; };

  useLayoutEffect(() => { if (stick.current) toEnd(); }, [events.length]);
  // A log inside a closed disclosure has no height until it opens.
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (stick.current) toEnd(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function onScroll() {
    const el = box.current!;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    stick.current = atEnd;
    setAway(!atEnd);
  }

  async function copy() {
    let msg = "Copied";
    try {
      await navigator.clipboard.writeText(events.map((e) => `${e.ts} [${e.kind}] ${e.text}`).join("\n"));
    } catch { msg = "Couldn't copy"; }
    setCopied(msg);
    setTimeout(() => setCopied(null), 2000);
  }

  return (
    <section className={`flex flex-col gap-2 ${className}`} aria-label="Log">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">Log <span className="font-normal text-muted">· {events.length} {events.length === 1 ? "line" : "lines"}</span></span>
        <button type="button" className="cursor-pointer rounded-lg border border-line px-3 py-1 text-xs hover:border-muted disabled:opacity-50"
          disabled={!events.length} onClick={copy}>{copied ?? "Copy log"}</button>
      </div>
      <div className="relative">
        <div ref={box} onScroll={onScroll} role="log" aria-live="off" aria-label="Full log"
          className="max-h-[26rem] min-h-40 overflow-y-auto rounded-xl border border-line bg-surface p-3 font-mono text-xs leading-relaxed">
          {events.length ? (
            <ol className="flex flex-col gap-1.5">{events.map((e) => <Row key={e.id} e={e} />)}</ol>
          ) : <p className="text-muted">Nothing yet.</p>}
        </div>
        {away && (
          <button type="button" className="btn-secondary absolute bottom-3 right-5 !px-3 !py-1.5 text-xs shadow"
            onClick={() => { stick.current = true; toEnd(); setAway(false); }}>Jump to latest</button>
        )}
      </div>
    </section>
  );
}
