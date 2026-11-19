export interface EditorialClip {
  name: string;
  url: string;
  start: number;
  end: number;
  sourceStart?: number;
  availableFrames?: number;
}

export interface EditorialTrack {
  name: string;
  kind: "Video" | "Audio";
  clips: EditorialClip[];
}

/** OTIO stores positions as the cumulative lengths of clips and gaps on each track. */
export function placeClip(tracks: EditorialTrack[], name: string, kind: EditorialTrack["kind"], clip: EditorialClip) {
  const lane = tracks.find((track) => (track.clips.at(-1)?.end ?? 0) <= clip.start);
  if (lane) lane.clips.push(clip);
  else tracks.push({ name: tracks.length ? `${name} ${tracks.length + 1}` : name, kind, clips: [clip] });
}

export function serializeOtio(name: string, format: { rate: number; width: number; height: number }, tracks: EditorialTrack[]) {
  const time = (value: number) => ({ OTIO_SCHEMA: "RationalTime.1", rate: format.rate, value });
  const range = (start: number, duration: number) => ({
    OTIO_SCHEMA: "TimeRange.1", start_time: time(start), duration: time(duration),
  });
  const item = { metadata: {}, effects: [], markers: [], enabled: true };
  return JSON.stringify({
    OTIO_SCHEMA: "Timeline.1", name, global_start_time: time(0), metadata: { reel_studio: format },
    tracks: {
      OTIO_SCHEMA: "Stack.1", name: "Tracks", ...item, source_range: null,
      children: tracks.map((track) => {
        let position = 0;
        const children = track.clips.flatMap((clip) => {
          const gap = clip.start > position ? [{
            OTIO_SCHEMA: "Gap.1", name: "", ...item, source_range: range(0, clip.start - position),
          }] : [];
          position = clip.end;
          const duration = clip.end - clip.start;
          return [...gap, {
            OTIO_SCHEMA: "Clip.2", name: clip.name, ...item,
            source_range: range(clip.sourceStart ?? 0, duration),
            active_media_reference_key: "DEFAULT_MEDIA",
            media_references: {
              DEFAULT_MEDIA: {
                OTIO_SCHEMA: "ExternalReference.1", name: "", metadata: {},
                target_url: clip.url.split("/").map(encodeURIComponent).join("/"),
                available_range: range(0, clip.availableFrames ?? (clip.sourceStart ?? 0) + duration),
              },
            },
          }];
        });
        return { OTIO_SCHEMA: "Track.1", name: track.name, kind: track.kind, ...item, source_range: null, children };
      }),
    },
  }, null, 2);
}
