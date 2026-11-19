"use client";
import { useVideo } from "./useVideo";
import ScriptReview from "./ScriptReview";
import BuildProgress from "./BuildProgress";
import ResultView from "./ResultView";
import FailedView from "./FailedView";

export default function VideoView({ id }: { id: string }) {
  const { detail, events, refresh, error } = useVideo(id);
  if (error) return <p className="py-10 text-center text-muted">{error}</p>;
  if (!detail) return <p className="py-10 text-center text-muted">Loading…</p>;
  const { video } = detail;
  switch (video.status) {
    case "script_ready":
      return <ScriptReview detail={detail} onChange={refresh} />;
    case "ready":
      return <ResultView detail={detail} events={events} onChange={refresh} />;
    case "failed":
    case "interrupted":
    case "stopped":
    case "script_failed":
      return <FailedView video={video} events={events} usage={detail.usage} onChange={refresh} />;
    default: {
      const script = detail.script?.script;
      return (
        <BuildProgress video={video} events={events} scenes={script?.scenes.map((s) => s.onScreen) ?? []}
          hasAssets={script ? script.cast.length > 0 || script.assetRequests.length > 0 : true}
          narrated={script ? script.scenes.some((s) => s.spoken.trim() !== "") : true} />
      );
    }
  }
}
