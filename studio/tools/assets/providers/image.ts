import fs from "node:fs";
import path from "node:path";
import type { ImageAsset } from "../contract";

type AssetFile = NonNullable<ImageAsset["file"]>;

const FORMATS: Record<string, AssetFile["format"]> = {
  ".svg": "svg", ".png": "png", ".jpg": "jpg", ".jpeg": "jpg", ".webp": "webp",
};

export const formatOf = (file: string) => FORMATS[path.extname(file).toLowerCase()];

function svgSize(text: string) {
  const box = /viewBox="\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(text);
  if (box) return { width: Math.round(+box[1]), height: Math.round(+box[2]) };
  const w = /\bwidth="([\d.]+)/.exec(text);
  const h = /\bheight="([\d.]+)/.exec(text);
  return w && h ? { width: Math.round(+w[1]), height: Math.round(+h[1]) } : undefined;
}

function jpgSize(buf: Buffer) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return undefined;
}

function webpSize(buf: Buffer) {
  const kind = buf.toString("ascii", 12, 16);
  if (kind === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (kind === "VP8L") {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  return undefined;
}

/** Describes a file as an `AssetFile`; throws when its format or size cannot be read. */
export function describeFile(cwd: string, rel: string): AssetFile {
  const format = formatOf(rel);
  if (!format) throw new Error(`unsupported image format: ${rel}`);
  const buf = fs.readFileSync(path.join(cwd, rel));
  const size =
    format === "svg" ? svgSize(buf.toString("utf8"))
    : format === "png" ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
    : format === "jpg" ? jpgSize(buf)
    : webpSize(buf);
  if (!size || !size.width || !size.height) throw new Error(`could not read image size: ${rel}`);
  return { path: rel, format, ...size };
}

export function unavailable(
  base: Pick<ImageAsset, "kind" | "id" | "description" | "provider">,
  reason: string,
): ImageAsset {
  return { ...base, license: "none", status: "unavailable", reason };
}
