import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { catalogPath, queryFor, writeCatalogShortlist, type CatalogItem } from "../../worker/catalog";
import type { Script } from "../../lib/script-schema";

const script = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/script.json"), "utf8")) as Script;
const item = (name: string, tags: string[] = []): CatalogItem => ({ name, type: "block", title: name, description: `${name} does a thing`, tags });

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-catalog-")); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("queryFor", () => {
  it("keeps the first few content words in English, without stop words or punctuation", () => {
    expect(queryFor("The envelope flies out of the screen, into the next frame!")).toBe("envelope flies screen next frame");
    expect(queryFor(undefined, "")).toBe("");
  });
});

describe("writeCatalogShortlist", () => {
  it("lists the best fits per scene and for the film, shows a heavy shader last, and reuses an item at most twice", async () => {
    const asked: string[] = [];
    const n = await writeCatalogShortlist(script, dir, {
      search: async (q) => { asked.push(q); return [item("sun-burst", ["webgpu"]), item("grain-overlay"), item(`fit-${asked.length}`)]; },
    });
    expect(asked.length).toBeGreaterThan(script.scenes.length);
    expect(n).toBeGreaterThan(0);
    const text = fs.readFileSync(catalogPath(dir), "utf8");
    expect(text).toMatch(/## The whole film/);
    expect(text).toMatch(/## Scene 1:/);
    expect(text).toContain("npx hyperframes add <name>");
    expect(text.indexOf("grain-overlay")).toBeLessThan(text.indexOf("sun-burst"));
    expect((text.match(/`grain-overlay`/g) ?? []).length).toBeLessThanOrEqual(2);
  });

  it("writes nothing and says so when the catalog returns nothing", async () => {
    const logs: string[] = [];
    expect(await writeCatalogShortlist(script, dir, { search: async () => [] }, (l) => logs.push(l))).toBe(0);
    expect(fs.existsSync(catalogPath(dir))).toBe(false);
    expect(logs.join()).toMatch(/builder will search it itself/);
  });

  it("stops searching as soon as the owner stops the video", async () => {
    let calls = 0;
    await writeCatalogShortlist(script, dir, { search: async () => { calls++; return [item("a")]; } }, () => {}, () => calls >= 2);
    expect(calls).toBe(2);
  });
});
