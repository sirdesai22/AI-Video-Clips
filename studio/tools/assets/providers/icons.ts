import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { ImageAsset } from "../contract";

const hex = /^#[0-9a-fA-F]{6}$/;

function iconsDir() {
  const pkg = createRequire(import.meta.url).resolve("lucide-static/package.json");
  return path.join(path.dirname(pkg), "icons");
}

const listIcons = () => fs.readdirSync(iconsDir()).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4));

function distance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

export function suggestIcons(name: string, limit = 8): string[] {
  const tokens = name.split("-").filter((t) => t.length > 1);
  return listIcons()
    .map((n) => {
      const related = n.includes(name) || name.includes(n) || tokens.some((t) => n.includes(t));
      return { n, score: (related ? 0 : 100) + distance(name, n) };
    })
    .filter((s) => s.score < 100 + Math.max(3, name.length / 2))
    .sort((x, y) => x.score - y.score || x.n.localeCompare(y.n))
    .slice(0, limit)
    .map((s) => s.n);
}

export interface IconOptions {
  color?: string;
  size?: number;
}

export type IconResult =
  | { found: true; asset: ImageAsset }
  | { found: false; suggestions: string[] };

export function makeIcon(cwd: string, name: string, id: string, { color, size = 24 }: IconOptions = {}): IconResult {
  const source = path.join(iconsDir(), `${name}.svg`);
  if (!/^[a-z0-9-]+$/.test(name) || !fs.existsSync(source)) return { found: false, suggestions: suggestIcons(name) };
  if (color && !hex.test(color)) throw new Error(`--color must be #rrggbb, got ${color}`);
  if (!Number.isInteger(size) || size < 8 || size > 2048) throw new Error(`--size must be an integer from 8 to 2048`);

  let svg = fs.readFileSync(source, "utf8");
  if (color) svg = svg.replaceAll('stroke="currentColor"', `stroke="${color}"`);
  svg = svg.replace(/\bwidth="\d+"/, `width="${size}"`).replace(/\bheight="\d+"/, `height="${size}"`);

  const rel = `assets/icons/${id}.svg`;
  fs.mkdirSync(path.join(cwd, "assets", "icons"), { recursive: true });
  fs.writeFileSync(path.join(cwd, rel), svg);
  return {
    found: true,
    asset: {
      kind: "icon", id, description: name, provider: "icons", license: "ISC (Lucide)", status: "ready",
      file: { path: rel, width: size, height: size, format: "svg" },
    },
  };
}
