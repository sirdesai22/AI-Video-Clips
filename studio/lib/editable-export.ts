import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Parser } from "htmlparser2";
import { z } from "zod";
import { placeClip, serializeOtio, type EditorialTrack } from "./otio";

const run = promisify(execFile);
const timelineRow = z.object({
  kind: z.string(),
  id: z.string().nullish(),
  file: z.string().optional(),
  hfId: z.string().nullish(),
  trackKind: z.string().nullish(),
  label: z.string().nullish(),
  src: z.string().nullish(),
  absStart: z.number(),
  absEnd: z.number(),
  mediaStart: z.number().nonnegative().nullish(),
  playbackRate: z.number().positive().nullish(),
  volume: z.number().nonnegative().nullish(),
  role: z.string().nullish(),
  audioGroup: z.string().nullish(),
});
type TimelineRow = z.infer<typeof timelineRow>;
const timelineResult = z.object({ timeline: z.object({ tracks: z.array(z.object({ rows: z.array(timelineRow) })) }) });
const probeResult = z.object({
  streams: z.array(z.object({
    codec_type: z.string(),
    width: z.number().optional(),
    height: z.number().optional(),
    avg_frame_rate: z.string().optional(),
    nb_frames: z.coerce.number().positive().catch(0),
    duration: z.coerce.number().nonnegative().catch(0),
  })),
});

const mediaExtensions = /\.(aac|aif|aiff|avif|bmp|flac|gif|jpeg|jpg|m4a|m4v|mkv|mov|mp3|mp4|ogg|opus|png|srt|svg|tif|tiff|vtt|wav|webm|webp|lottie|glb|gltf|obj)$/i;
const ffmpegOptions = ["-nostdin", "-v", "error", "-y"];
const safeName = (name: string) => name.replace(/[^a-z0-9-]+/gi, "-").slice(0, 64) || "clip";

export async function readExportTimeline(project: string) {
  const { stdout } = await run("npx", ["--yes", "hyperframes@0.9.69", "timeline", "--json"], {
    cwd: project, timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
  });
  return timelineResult.parse(JSON.parse(stdout)).timeline.tracks.flatMap(({ rows }) => rows);
}

async function probe(file: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_streams", "-of", "json", file], { timeout: 30_000 });
  return probeResult.parse(JSON.parse(stdout)).streams;
}

async function localFile(project: string, src: string, declaringFile = "index.html") {
  let pathname: string;
  try {
    pathname = decodeURIComponent(src.split(/[?#]/, 1)[0]).replaceAll("\\", "/");
  } catch {
    return null;
  }
  if (/^(?:[\w+.-]+:|\/\/)/.test(pathname)) return null;
  const candidates = pathname.startsWith("/")
    ? [path.resolve(project, pathname.slice(1))]
    : [path.resolve(project, path.dirname(declaringFile), pathname), path.resolve(project, pathname)];
  for (const file of new Set(candidates)) {
    if (!file.startsWith(project + path.sep)) continue;
    const real = await fs.realpath(file).catch(() => null);
    if (real?.startsWith(project + path.sep) && (await fs.stat(real)).isFile()) return file;
  }
  return null;
}

async function videoAudioTags(project: string, declaringFile: string) {
  const file = await localFile(project, declaringFile);
  const tags = new Set<string>();
  if (!file) return tags;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name !== "video" || attrs["data-has-audio"] !== "true") return;
      tags.add(attrs.id ? `id:${attrs.id}` : attrs["data-hf-id"] ? `hf:${attrs["data-hf-id"]}` : `src:${attrs.src}`);
    },
  });
  parser.end(await fs.readFile(/* turbopackIgnore: true */ file, "utf8"));
  return tags;
}

async function copyOriginals(project: string, destination: string) {
  const source = path.join(/* turbopackIgnore: true */ project, "assets");
  if (!(await fs.lstat(source).catch(() => null))?.isDirectory()) return;
  await fs.cp(source, path.join(destination, "assets"), {
    recursive: true,
    async filter(file) {
      if (path.basename(file).startsWith(".")) return false;
      const stat = await fs.lstat(file);
      return stat.isDirectory() || (stat.isFile() && mediaExtensions.test(file));
    },
  });
}

function audioRole(row: TimelineRow) {
  const role = [row.role, row.audioGroup, row.id, row.src].join(" ");
  if (/(voice|narrat|dialog)/i.test(role)) return "Narration";
  if (/(music|score|bed)/i.test(role)) return "Music";
  if (/(sfx|effects?|foley)/i.test(role)) return "Sound effects";
  return "Audio";
}

function speedFilters(speed: number) {
  const filters: string[] = [];
  while (speed < 0.5) { filters.push("atempo=0.5"); speed *= 2; }
  while (speed > 2) { filters.push("atempo=2"); speed /= 2; }
  if (speed !== 1) filters.push(`atempo=${speed}`);
  return filters;
}

export async function writeEditablePackage({ project, render, archive, name, timeline }: {
  project: string; render: string; archive: string; name: string; timeline: TimelineRow[];
}) {
  project = await fs.realpath(project);
  const streams = await probe(render);
  const video = streams.find((stream) => stream.codec_type === "video");
  const [numerator, denominator] = (video?.avg_frame_rate ?? "").split("/").map(Number);
  const rate = numerator / denominator;
  if (!video?.width || !video.height || !Number.isFinite(rate) || rate <= 0) {
    throw new Error("The rendered video does not have a supported frame rate and size.");
  }
  const format = { rate, width: video.width, height: video.height };
  const total = video.nb_frames || Math.round(video.duration * rate);
  if (!total) throw new Error("The rendered video has no frames.");
  const frame = (seconds: number) => Math.max(0, Math.min(total, Math.round(seconds * rate)));
  const ordered = [...timeline].sort((a, b) => a.absStart - b.absStart);
  const scenes = ordered.filter((row) => row.file === "index.html" && row.src?.endsWith(".html")
    && row.trackKind !== "captions" && !/caption|subtitle/i.test([row.id, row.src].join(" ")));
  const sceneNames = new Map(scenes.map((scene) => [frame(scene.absStart), scene.label || scene.id || path.basename(scene.src ?? "", ".html")]));
  const cuts = [...new Set([0, ...scenes.map((scene) => frame(scene.absStart)), total])].sort((a, b) => a - b);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reel-otio-"));
  const picture: EditorialTrack = { name: "Picture", kind: "Video", clips: [] };
  const audioTracks = new Map<string, EditorialTrack[]>();
  const sourceTracks: EditorialTrack[] = [];
  const notes: string[] = [];
  try {
    await fs.mkdir(path.join(dir, "media/picture"), { recursive: true });
    await fs.mkdir(path.join(dir, "media/audio"), { recursive: true });
    await copyOriginals(project, path.join(dir, "sources"));
    await fs.mkdir(path.join(dir, "sources"), { recursive: true });
    for (const [index, start] of cuts.slice(0, -1).entries()) {
      const end = cuts[index + 1];
      const label = sceneNames.get(start) || `Scene ${index + 1}`;
      const url = `media/picture/${String(index + 1).padStart(3, "0")}-${safeName(label)}.mov`;
      await run("ffmpeg", [...ffmpegOptions, "-ss", String(start / rate), "-i", render, "-map", "0:v:0",
        "-frames:v", String(end - start), "-c:v", "prores_ks", "-profile:v", "2", "-pix_fmt", "yuv422p10le",
        path.join(dir, url)], { timeout: 120_000 });
      picture.clips.push({ name: label, start, end, url });
    }

    let audioIndex = 0;
    const videoTagsByFile = new Map<string, Set<string>>();
    for (const row of ordered) {
      if (!row.src || !["audio", "video", "img"].includes(row.kind)) continue;
      const start = frame(row.absStart);
      const end = frame(row.absEnd);
      if (end <= start) continue;
      const source = await localFile(project, row.src, row.file);
      const label = row.label || row.id || path.basename(row.src);
      if (!source) {
        notes.push(`Skipped unavailable or non-local asset: ${label}`);
        continue;
      }

      const originalUrl = "sources/" + path.relative(project, source).split(path.sep).join("/");
      const original = path.join(dir, originalUrl);
      await fs.mkdir(path.dirname(original), { recursive: true });
      await fs.copyFile(source, original);

      if (row.kind !== "audio") {
        const sourceStart = Math.round((row.mediaStart ?? 0) * rate);
        const sourceStreams = row.kind === "video" ? await probe(source) : [];
        const stream = sourceStreams.find((item) => item.codec_type === "video");
        const availableFrames = Math.max(1, stream?.duration ? Math.round(stream.duration * rate) : sourceStart + end - start);
        const sourceEnd = start + Math.min(end - start, availableFrames - sourceStart);
        if (sourceEnd > start) placeClip(sourceTracks, "Source picture", "Video", {
          name: label, start, end: sourceEnd, url: originalUrl, sourceStart, availableFrames,
        });
        if (!sourceStreams.some((item) => item.codec_type === "audio")) continue;
        const declaringFile = row.file ?? "index.html";
        let tags = videoTagsByFile.get(declaringFile);
        if (!tags) {
          tags = await videoAudioTags(project, declaringFile);
          videoTagsByFile.set(declaringFile, tags);
        }
        const key = row.id ? `id:${row.id}` : row.hfId ? `hf:${row.hfId}` : `src:${row.src}`;
        if (!tags.has(key)) continue;
      }

      const role = row.kind === "video" ? "Footage audio" : audioRole(row);
      const tracks = audioTracks.get(role) ?? [];
      const url = `media/audio/${String(++audioIndex).padStart(3, "0")}-${safeName(label)}.wav`;
      const speed = row.playbackRate ?? 1;
      const offset = (row.mediaStart ?? 0) + Math.max(0, -row.absStart) * speed;
      const duration = (end - start) / rate;
      const filters = [
        `atrim=start=${offset}`, "asetpts=PTS-STARTPTS", ...speedFilters(speed),
        `volume=${row.volume ?? 1}`, "apad", `atrim=duration=${duration}`,
      ];
      await run("ffmpeg", [...ffmpegOptions, "-i", source, "-map", "0:a:0", "-af", filters.join(","),
        "-ar", "48000", "-c:a", "pcm_s24le", path.join(dir, url)], { timeout: 120_000 });
      placeClip(tracks, role, "Audio", { name: label, start, end, url });
      audioTracks.set(role, tracks);
    }

    if (!audioTracks.size && streams.some((stream) => stream.codec_type === "audio")) {
      const url = "media/audio/original-mix.wav";
      await run("ffmpeg", [...ffmpegOptions, "-i", render, "-map", "0:a:0", "-af", `apad,atrim=duration=${total / rate}`,
        "-ar", "48000", "-c:a", "pcm_s24le", path.join(dir, url)], { timeout: 120_000 });
      audioTracks.set("Original mix", [{ name: "Original mix", kind: "Audio", clips: [{ name: "Original mix", start: 0, end: total, url }] }]);
      notes.push("The MP4 audio was included as a single mix because no individual audio clips were available.");
    }

    const tracks = [picture, ...audioTracks.values()].flat();
    await fs.writeFile(path.join(dir, "timeline.otio"), serializeOtio(name, format, tracks));
    if (sourceTracks.length) {
      await fs.writeFile(path.join(dir, "source-assets.otio"), serializeOtio(`${name} — source assets`, format, sourceTracks));
    }
    await fs.copyFile(render, path.join(dir, "reference.mp4"));
    await fs.writeFile(path.join(dir, "READ ME.txt"), [
      "Extract the ZIP, then import timeline.otio into Premiere Pro or DaVinci Resolve.",
      "If asked to relink, point the editor at the extracted media or sources folder for the timeline you imported.",
      "For After Effects, save the timeline as a Premiere project and import its sequence.",
      "Picture clips retain rendered animation, captions, and transitions. Audio clips can be edited individually.",
      "Original media is under sources. source-assets.otio, when present, places the original timed visual media at its edit positions.",
      "Original SRT or VTT files in sources can be imported separately when the project contains them.",
      "The source timeline is for reuse and does not reconstruct web layouts, effects, or speed changes.",
      "reference.mp4 contains the original picture and mix.",
      ...notes,
    ].join("\n") + "\n");
    await run("zip", ["-q", "-0", "-r", archive, "."], { cwd: dir, timeout: 120_000 });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
