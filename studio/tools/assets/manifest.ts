import fs from "node:fs";
import path from "node:path";
import { AssetManifestSchema, AssetSchema, type Asset, type AssetManifest } from "./contract";

const manifestPath = (cwd: string) => path.join(cwd, "assets", "manifest.json");

export function readManifest(cwd: string): AssetManifest {
  const file = manifestPath(cwd);
  if (!fs.existsSync(file)) return { version: 1, assets: [] };
  return AssetManifestSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
}

function writeAtomic(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

export function addAsset(cwd: string, input: unknown): Asset {
  const asset = AssetSchema.parse(input);
  const manifest = readManifest(cwd);
  const assets = manifest.assets.filter((a) => a.id !== asset.id);
  assets.push(asset);
  writeAtomic(manifestPath(cwd), JSON.stringify({ version: 1, assets }, null, 2) + "\n");
  return asset;
}

export function referencedFiles(asset: Asset): string[] {
  if (asset.kind === "character") return [asset.rig, ...asset.variants.map((v) => v.file.path)];
  return asset.file ? [asset.file.path] : [];
}

export interface ManifestReport {
  ok: boolean;
  assets: number;
  errors: string[];
}

export function validateManifest(cwd: string): ManifestReport {
  let manifest: AssetManifest;
  try {
    manifest = readManifest(cwd);
  } catch (e) {
    return { ok: false, assets: 0, errors: [`manifest unreadable: ${(e as Error).message}`] };
  }
  const errors: string[] = [];
  for (const asset of manifest.assets) {
    for (const rel of referencedFiles(asset)) {
      const stat = fs.statSync(path.join(cwd, rel), { throwIfNoEntry: false });
      if (!stat) errors.push(`${asset.id}: missing file ${rel}`);
      else if (stat.size === 0) errors.push(`${asset.id}: empty file ${rel}`);
    }
  }
  return { ok: errors.length === 0, assets: manifest.assets.length, errors };
}
