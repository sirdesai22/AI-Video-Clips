import fs from "node:fs/promises";
import path from "node:path";
import { projectDir, videoDir } from "./paths";

export const exportDir = (id: string, version: number) => path.join(videoDir(id), "edit-exports", `v${version}`);
export const exportSource = (id: string, version: number) => path.join(exportDir(id, version), "project");

export async function hasExportSource(id: string, version: number) {
  return fs.access(path.join(exportSource(id, version), "index.html")).then(() => true, () => false);
}

/** Capture composition and assets before another render can change the shared project. */
export async function saveExportSource(id: string, version: number, options?: { replaceUnpublished: true }) {
  const destination = exportSource(id, version);
  if (options?.replaceUnpublished) await fs.rm(destination, { recursive: true, force: true });
  else if (await hasExportSource(id, version)) return;
  const parent = path.dirname(destination);
  await fs.mkdir(parent, { recursive: true });
  const temp = await fs.mkdtemp(path.join(parent, "snapshot-"));
  const source = projectDir(id);
  try {
    await fs.cp(source, temp, {
      recursive: true,
      async filter(file) {
        const parts = path.relative(source, file).split(path.sep);
        return !parts.some((part) => part.startsWith(".") || part === "renders" || part === "node_modules")
          && !(await fs.lstat(file)).isSymbolicLink();
      },
    });
    await fs.access(path.join(temp, "index.html"));
    try {
      await fs.rename(temp, destination);
    } catch (error) {
      if (!await hasExportSource(id, version)) throw error;
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
