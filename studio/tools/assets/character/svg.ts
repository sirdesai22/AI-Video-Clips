export interface Pt { x: number; y: number }

export const CANVAS = { width: 600, height: 1000, centerX: 300, baseline: 960 } as const;

export const num = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? "0" : String(r);
};

/** Path data template: every interpolated number is rounded the same way, which keeps output byte-stable. */
export function d(strings: TemplateStringsArray, ...values: number[]): string {
  return strings.reduce((out, s, i) => out + s + (i < values.length ? num(values[i]) : ""), "");
}

export type Attrs = Record<string, string | number | undefined>;

export function el(tag: string, attrs: Attrs, children?: string[]): string {
  const a = Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${typeof v === "number" ? num(v) : v}"`)
    .join("");
  return children ? `<${tag}${a}>${children.join("")}</${tag}>` : `<${tag}${a}/>`;
}

export const fill = (dd: string, color: string, extra: Attrs = {}): string =>
  el("path", { d: dd, fill: color, ...extra });

export const line = (dd: string, color: string, width: number, extra: Attrs = {}): string =>
  el("path", { d: dd, fill: "none", stroke: color, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round", ...extra });

export const circle = (c: Pt, r: number, color: string, extra: Attrs = {}): string =>
  el("circle", { cx: c.x, cy: c.y, r, fill: color, ...extra });

export const ellipse = (c: Pt, rx: number, ry: number, color: string, extra: Attrs = {}): string =>
  el("ellipse", { cx: c.x, cy: c.y, rx, ry, fill: color, ...extra });

export const group = (id: string | undefined, children: string[], transform?: string): string =>
  el("g", { id, transform }, children);

export const place = (p: Pt, deg = 0): string => `translate(${num(p.x)} ${num(p.y)}) rotate(${num(deg)})`;

export const pt = (x: number, y: number): Pt => ({ x, y });

export function rotate(p: Pt, deg: number): Pt {
  const a = (deg * Math.PI) / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}

export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });

/** Catmull-Rom spline through the points, as cubic Beziers. */
export function spline(pts: Pt[], closed = true): string {
  const n = pts.length;
  const p = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let out = d`M${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    out += d`C${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6} ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6} ${p2.x} ${p2.y}`;
  }
  return closed ? out + "Z" : out;
}

/** A limb segment along +y from the origin. `flatEnd` cuts the far end square (a sleeve or trouser hem). */
export function capsule(len: number, r0: number, r1: number, flatEnd = false): string {
  const end = flatEnd ? d`L${-r1} ${len}` : d`A${r1} ${r1} 0 0 1 ${-r1} ${len}`;
  return d`M${-r0} 0A${r0} ${r0} 0 0 1 ${r0} 0L${r1} ${len}` + end + "Z";
}

/** A band across a limb segment between two distances from the origin. */
export function band(y0: number, y1: number, r0: number, r1: number): string {
  return d`M${-r0} ${y0}L${r0} ${y0}L${r1} ${y1}L${-r1} ${y1}Z`;
}

export type Uid = () => string;

export function clipped(uid: Uid, clipD: string, children: string[]): string {
  const id = uid();
  return el("clipPath", { id }, [el("path", { d: clipD })]) + el("g", { "clip-path": `url(#${id})` }, children);
}
