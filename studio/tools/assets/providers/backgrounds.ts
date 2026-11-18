import fs from "node:fs";
import path from "node:path";
import type { ImageAsset } from "../contract";

const hex = /^#[0-9a-fA-F]{6}$/;

interface Frame {
  w: number;
  h: number;
  a: string;
  b: string;
}

const svg = (f: Frame, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${f.w}" height="${f.h}" viewBox="0 0 ${f.w} ${f.h}">${body}</svg>\n`;
const fill = (color: string) => `<rect width="100%" height="100%" fill="${color}"/>`;
const pattern = (id: string, size: number, inner: string, extra = "") =>
  `<pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse" ${extra}>${inner}</pattern>`;

const THEMES: Record<string, { colors: [string, string]; render: (f: Frame) => string }> = {
  gradient: {
    colors: ["#4f46e5", "#ec4899"],
    render: (f) => svg(f,
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${f.a}"/><stop offset="1" stop-color="${f.b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`),
  },
  paper: {
    colors: ["#f5efe2", "#8a7f6a"],
    render: (f) => svg(f,
      `<defs><filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.09 0"/></filter></defs>${fill(f.a)}<rect width="100%" height="100%" filter="url(#n)" fill="${f.b}"/>`),
  },
  blueprint: {
    colors: ["#0b3d91", "#ffffff"],
    render: (f) => svg(f,
      `<defs>${pattern("m", 20, `<path d="M20 0H0V20" fill="none" stroke="${f.b}" stroke-opacity="0.18" stroke-width="1"/>`)}${pattern("M", 100, `<path d="M100 0H0V100" fill="none" stroke="${f.b}" stroke-opacity="0.4" stroke-width="2"/>`)}</defs>${fill(f.a)}<rect width="100%" height="100%" fill="url(#m)"/><rect width="100%" height="100%" fill="url(#M)"/>`),
  },
  grid: {
    colors: ["#111827", "#374151"],
    render: (f) => svg(f,
      `<defs>${pattern("p", 60, `<path d="M60 0H0V60" fill="none" stroke="${f.b}" stroke-width="2"/>`)}</defs>${fill(f.a)}<rect width="100%" height="100%" fill="url(#p)"/>`),
  },
  dots: {
    colors: ["#fafaf9", "#d6d3d1"],
    render: (f) => svg(f,
      `<defs>${pattern("p", 48, `<circle cx="24" cy="24" r="4" fill="${f.b}"/>`)}</defs>${fill(f.a)}<rect width="100%" height="100%" fill="url(#p)"/>`),
  },
  stripes: {
    colors: ["#fde68a", "#fbbf24"],
    render: (f) => svg(f,
      `<defs>${pattern("p", 80, `<rect width="40" height="80" fill="${f.b}"/>`, 'patternTransform="rotate(45)"')}</defs>${fill(f.a)}<rect width="100%" height="100%" fill="url(#p)"/>`),
  },
  spotlight: {
    colors: ["#0f172a", "#38bdf8"],
    render: (f) => svg(f,
      `<defs><radialGradient id="s" cx="0.5" cy="0.35" r="0.7"><stop offset="0" stop-color="${f.b}"/><stop offset="1" stop-color="${f.a}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#s)"/>`),
  },
};

export const BACKGROUND_THEMES = Object.keys(THEMES);

export interface BackgroundOptions {
  colors?: string[];
  width?: number;
  height?: number;
}

export function makeBackground(cwd: string, theme: string, id: string, opts: BackgroundOptions = {}): ImageAsset {
  const spec = THEMES[theme];
  if (!spec) throw new Error(`unknown theme "${theme}". Themes: ${BACKGROUND_THEMES.join(", ")}`);
  const [a, b] = [opts.colors?.[0] ?? spec.colors[0], opts.colors?.[1] ?? spec.colors[1]];
  for (const c of [a, b]) if (!hex.test(c)) throw new Error(`colors must be #rrggbb, got ${c}`);
  const w = opts.width ?? 1080;
  const h = opts.height ?? 1920;
  if (![w, h].every((n) => Number.isInteger(n) && n >= 16 && n <= 8192)) throw new Error("--width and --height must be integers from 16 to 8192");

  const rel = `assets/backgrounds/${id}.svg`;
  fs.mkdirSync(path.join(cwd, "assets", "backgrounds"), { recursive: true });
  fs.writeFileSync(path.join(cwd, rel), spec.render({ w, h, a, b }));
  return {
    kind: "background", id, description: `${theme} background`, provider: "procedural", license: "generated",
    status: "ready", file: { path: rel, width: w, height: h, format: "svg" },
  };
}
