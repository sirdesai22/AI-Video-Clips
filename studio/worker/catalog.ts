import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import type { Script } from "../lib/script-schema";
import { oneLine } from "./project";

export interface CatalogItem { name: string; type: string; title: string; description: string; tags: string[] }
export interface CatalogDeps { search: (query: string, cwd: string) => Promise<CatalogItem[]> }

const SEARCH_TIMEOUT_MS = 60_000;
const PER_QUERY = 3;
const MAX_WORDS = 6;
const STOP = new Set(("a an and are as at be but by for from has have in into is it its of on onto or over so that the their then " +
  "there these this to up while with without when where which who each every one two three then out off down again").split(" "));
const HEAVY_TAG = "webgpu";

export const catalogPath = (dir: string) => path.join(dir, "CATALOG.md");

/** A short English "what should this beat do" query: the first few content words of the given texts. */
export function queryFor(...texts: (string | undefined)[]): string {
  const words: string[] = [];
  for (const w of texts.join(" ").toLowerCase().replace(/[^a-z\s-]/g, " ").split(/\s+/)) {
    if (w.length > 2 && !STOP.has(w) && !words.includes(w)) words.push(w);
    if (words.length === MAX_WORDS) break;
  }
  return words.join(" ");
}

const realSearch: CatalogDeps["search"] = (query, cwd) =>
  new Promise((resolve) => {
    execFile("npx", ["hyperframes", "catalog", "--query", query, "--json"], {
      cwd, timeout: SEARCH_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024,
    }, (err, stdout) => {
      if (err) return resolve([]);
      try {
        const results = JSON.parse(String(stdout)).results;
        resolve(Array.isArray(results) ? results.filter((r): r is CatalogItem => typeof r?.name === "string") : []);
      } catch { resolve([]); }
    });
  });

/** Best fits first; WebGPU shaders last, since they are the likeliest to differ between preview and render. */
const rank = (items: CatalogItem[]) =>
  [...items].sort((a, b) => Number(a.tags?.includes(HEAVY_TAG)) - Number(b.tags?.includes(HEAVY_TAG)));

const line = (i: CatalogItem) => `- \`${i.name}\` (${i.type}): ${oneLine(i.title, 60)}. ${oneLine(i.description ?? "", 140)}`;

/**
 * Searches the HyperFrames catalog for each scene and for the film as a whole, and writes the best fits to
 * CATALOG.md so the builder starts from ready-made blocks and components. Returns the number of distinct items, 0
 * when the catalog could not be searched. Never throws: the build works without it.
 */
export async function writeCatalogShortlist(
  script: Script, dir: string, deps: Partial<CatalogDeps> = {}, log: (line: string) => void = () => {},
  shouldStop: () => boolean = () => false,
): Promise<number> {
  const search = deps.search ?? realSearch;
  const used = new Map<string, number>();
  const pick = async (query: string): Promise<CatalogItem[]> => {
    if (!query || shouldStop()) return [];
    const fresh = rank(await search(query, dir)).filter((i) => (used.get(i.name) ?? 0) < 2).slice(0, PER_QUERY);
    for (const i of fresh) used.set(i.name, (used.get(i.name) ?? 0) + 1);
    return fresh;
  };

  const sections: string[] = [];
  const world = script.world;
  const film = [
    ...await pick(queryFor(world?.tradition, world?.motifs.join(" "), "background texture")),
    ...await pick(queryFor("camera move")),
    ...await pick(queryFor(script.look.type, "title text")),
  ];
  if (film.length) sections.push(`## The whole film\n${film.map(line).join("\n")}`);

  for (const [i, sc] of script.scenes.entries()) {
    const items = [
      ...await pick(queryFor(sc.transition)),
      ...await pick(queryFor(sc.motion, sc.visual)),
    ].filter((it, k, all) => all.findIndex((o) => o.name === it.name) === k);
    if (items.length) sections.push(`## Scene ${i + 1}: ${oneLine(sc.onScreen, 60)}\n${items.map(line).join("\n")}`);
  }
  if (!sections.length) {
    log("catalog: no matches (or the catalog could not be searched); the builder will search it itself");
    return 0;
  }
  fs.writeFileSync(catalogPath(dir),
    "# Catalog shortlist\nReady-made HyperFrames blocks and components found with `npx hyperframes catalog`, best fit first. " +
    "Install one with `npx hyperframes add <name> --json`, wire it as the hyperframes-registry skill says, and restyle it to the look's hexes and the world. " +
    "Hand-build a visual only when nothing here or in a fresh `catalog --query` fits.\n\n" + sections.join("\n\n") + "\n");
  log(`catalog: shortlisted ${used.size} ready-made items into CATALOG.md`);
  return used.size;
}
