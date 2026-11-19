import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { writeEditablePackage } from "../../lib/editable-export";

it("packages separate scene, overlapping audio, and original asset clips", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reel-otio-test-"));
  try {
    const project = path.join(dir, "project");
    await fs.mkdir(path.join(project, "assets"), { recursive: true });
    const render = path.join(dir, "render.mp4");
    const tone = path.join(project, "assets", "tone.wav");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=red:s=64x96:r=30:d=2", "-c:v", "libx264", render]);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=d=2", tone]);
    await fs.mkdir(path.join(project, "compositions"));
    await fs.writeFile(path.join(project, "compositions", "first.html"),
      '<template><video id="footage" src="../assets/footage.mp4" data-has-audio="true"></video></template>');
    execFileSync("ffmpeg", ["-v", "error", "-i", render, "-i", tone, "-c:v", "copy", "-c:a", "aac",
      path.join(project, "assets", "footage.mp4")]);
    const archive = path.join(dir, "export.zip");
    await writeEditablePackage({
      project, render, archive, name: "Example",
      timeline: [
        { kind: "div", id: "first", file: "index.html", src: "compositions/first.html", absStart: 0, absEnd: 1.01 },
        { kind: "div", id: "second", file: "index.html", src: "compositions/second.html", absStart: 1.01, absEnd: 2 },
        { kind: "audio", id: "voice-1", src: "assets/tone.wav", absStart: 0, absEnd: 1, volume: 0.5 },
        { kind: "audio", id: "voice-2", src: "assets/tone.wav", absStart: 0.5, absEnd: 1.5, mediaStart: 0.25 },
        { kind: "video", id: "footage", file: "compositions/first.html", src: "../assets/footage.mp4", absStart: 0.25, absEnd: 0.75 },
      ],
    });
    const read = (file: string) => execFileSync("unzip", ["-p", archive, file], { encoding: "utf8" });
    const timeline = JSON.parse(read("timeline.otio"));
    expect(timeline.tracks.children.map((track: { name: string }) => track.name)).toEqual(["Picture", "Narration", "Narration 2", "Footage audio"]);
    const [picture, narration, overlap] = timeline.tracks.children;
    expect(picture.children.map((clip: { source_range: { duration: { value: number } } }) => clip.source_range.duration.value)).toEqual([30, 30]);
    expect(narration.children[0].media_references.DEFAULT_MEDIA.target_url).toBe("media/audio/001-voice-1.wav");
    expect(overlap.children[0].source_range.duration.value).toBe(15);
    const sources = JSON.parse(read("source-assets.otio"));
    expect(sources.tracks.children[0].children[1].media_references.DEFAULT_MEDIA.target_url).toBe("sources/assets/footage.mp4");
    for (const media of ["media/picture/001-first.mov", "media/audio/003-voice-2.wav", "media/audio/002-footage.wav", "sources/assets/tone.wav", "reference.mp4"]) {
      expect(execFileSync("unzip", ["-p", archive, media]).length).toBeGreaterThan(0);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it("keeps the same source snapshot after concurrent requests and later edits", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reel-otio-revision-test-"));
  const previous = process.env.VIDEOS_DIR;
  process.env.VIDEOS_DIR = dir;
  const id = "example000";
  try {
    const project = path.join(dir, id, "project");
    await fs.mkdir(path.join(project, "renders"), { recursive: true });
    await fs.writeFile(path.join(project, "index.html"), "first render");
    await fs.writeFile(path.join(project, "renders", "v1.mp4"), "already stored");
    const { exportSource, hasExportSource, saveExportSource } = await import("../../lib/export-revision");
    await Promise.all([saveExportSource(id, 1), saveExportSource(id, 1)]);
    await fs.writeFile(path.join(project, "index.html"), "second render");
    await saveExportSource(id, 1);
    await saveExportSource(id, 2);
    expect(await hasExportSource(id, 1)).toBe(true);
    expect(await fs.readFile(path.join(exportSource(id, 1), "index.html"), "utf8")).toBe("first render");
    expect(await fs.readFile(path.join(exportSource(id, 2), "index.html"), "utf8")).toBe("second render");
    await fs.writeFile(path.join(project, "index.html"), "retried second render");
    await saveExportSource(id, 2, { replaceUnpublished: true });
    expect(await fs.readFile(path.join(exportSource(id, 2), "index.html"), "utf8")).toBe("retried second render");
    await expect(fs.stat(path.join(exportSource(id, 1), "renders"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    if (previous === undefined) delete process.env.VIDEOS_DIR;
    else process.env.VIDEOS_DIR = previous;
    await fs.rm(dir, { recursive: true, force: true });
  }
});
