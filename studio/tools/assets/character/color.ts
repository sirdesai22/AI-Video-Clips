type Rgb = [number, number, number];

const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const format = (rgb: Rgb): string =>
  "#" + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");

export function mix(a: string, b: string, t: number): string {
  const [pa, pb] = [parse(a), parse(b)];
  return format(pa.map((v, i) => v + (pb[i] - v) * t) as Rgb);
}

export function luminance(hex: string): number {
  const [r, g, b] = parse(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

const SHADOW = "#2b1d4f";
const LIGHT = "#fff4e0";

export interface Tones {
  base: string;
  /** The second tone, for the side away from the light. */
  shade: string;
  deep: string;
  light: string;
  /** Fold and seam lines. Lighter than the base on dark cloth, where a darker line would vanish. */
  seam: string;
}

export function tones(base: string): Tones {
  const dark = luminance(base) < 0.2;
  return {
    base,
    shade: mix(base, SHADOW, dark ? 0.35 : 0.2),
    deep: mix(base, SHADOW, 0.45),
    light: mix(base, LIGHT, dark ? 0.2 : 0.35),
    seam: dark ? mix(base, LIGHT, 0.22) : mix(base, SHADOW, 0.3),
  };
}
