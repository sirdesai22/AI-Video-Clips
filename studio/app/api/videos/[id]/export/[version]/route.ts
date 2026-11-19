import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { getVideo, listRenders } from "@/lib/db";
import { readExportTimeline, writeEditablePackage } from "@/lib/editable-export";
import { exportDir, exportSource, hasExportSource, saveExportSource } from "@/lib/export-revision";
import { rendersDir } from "@/lib/paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; version: string }> };
const pending = new Map<string, Promise<void>>();

async function locate(ctx: Context) {
  const { id, version: rawVersion } = await ctx.params;
  if (!/^[0-9a-z]{10}$/.test(id) || !/^[1-9]\d*$/.test(rawVersion)) return null;
  const version = Number(rawVersion);
  const video = getVideo(id);
  const render = video && listRenders(id).find((item) => item.version === version);
  if (!video || !render) return null;
  const title = video.title || "video";
  const stem = title.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "video";
  const dir = exportDir(id, version);
  return {
    video, version, id, title, dir,
    renderPath: path.join(rendersDir(id), `v${version}.mp4`),
    archive: path.join(dir, "timeline.zip"), filename: `${stem}-v${version}-otio.zip`,
  };
}

export async function POST(_req: Request, ctx: Context) {
  const target = await locate(ctx);
  if (!target) return Response.json({ error: "Render not found." }, { status: 404 });
  const { video, renderPath, version, id, title, dir, archive } = target;
  const url = `/api/videos/${id}/export/${version}`;
  if (await fs.stat(/* turbopackIgnore: true */ archive).catch(() => null)) return Response.json({ url });

  let job = pending.get(archive);
  if (!job) {
    if (!await hasExportSource(id, version) && (version !== video.renderVersion || video.status !== "ready")) {
      return Response.json({ error: "The editable source for this render is unavailable. Select the latest finished render." }, { status: 409 });
    }
    job = pending.get(archive);
    if (!job) {
      job = (async () => {
        if (!await hasExportSource(id, version)) {
          // Older projects have no snapshot. Use the current files only for a ready, latest render.
          const current = getVideo(id);
          if (current?.status !== "ready" || current.renderVersion !== version) {
            throw new Error("A new render has started. Try exporting after it finishes.");
          }
          await saveExportSource(id, version);
        }
        const project = exportSource(id, version);
        const timeline = await readExportTimeline(project);
        const temp = await fs.mkdtemp(path.join(dir, "archive-"));
        const output = path.join(temp, "timeline.zip");
        try {
          await writeEditablePackage({ project, render: renderPath, archive: output, name: title, timeline });
          await fs.rename(output, archive);
        } finally {
          await fs.rm(temp, { recursive: true, force: true });
        }
      })().finally(() => pending.delete(archive));
      pending.set(archive, job);
    }
  }

  try {
    await job;
    return Response.json({ url });
  } catch (error) {
    console.error("Editable timeline export failed", { id, version, error });
    const message = error instanceof Error && error.message.startsWith("A new render")
      ? error.message : "Couldn't create the editable timeline. Check that the project and its media are available, then try again.";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function GET(_req: Request, ctx: Context) {
  const target = await locate(ctx);
  const stat = target && await fs.stat(/* turbopackIgnore: true */ target.archive).catch(() => null);
  if (!target || !stat) return new Response("Export not found.", { status: 404 });
  return new Response(Readable.toWeb(createReadStream(/* turbopackIgnore: true */ target.archive)) as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${target.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
