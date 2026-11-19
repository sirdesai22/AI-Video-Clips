import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as db from "../../lib/db";
import { getRecipe } from "../../lib/recipes";
import { validateScript, type Script } from "../../lib/script-schema";
import { buildScriptPrompt } from "../../worker/script-job";
import { buildBrief } from "../../worker/project";
import { runAssetStage, type AssetDeps } from "../../worker/asset-job";
import { fakeCli } from "../fixtures/fake-asset-cli";

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/script-cast.json"), "utf8"));
const world = {
  period: "pre-modern", setting: "Epic-age Ayodhya, palace and forest", tradition: "Pahari miniature flat colour",
  motifs: ["bow", "crown"], avoid: ["modern clothing"], research: "Rama is shown blue-grey with a crown and a bow.",
};
const ancient = (): Script => {
  const raw = JSON.parse(JSON.stringify(fixture));
  raw.world = world;
  for (const c of raw.cast) {
    c.glasses = false;
    c.outfit = { top: "bare", bottom: "dhoti", shoes: "barefoot", topColor: "#E8B930", bottomColor: "#E8B930", shoeColor: "#5A3A22" };
    c.headwear = "crown";
    c.iconography = `${c.id} as traditionally shown: blue-grey skin, gold crown`;
  }
  const r = validateScript(raw, { format: "reel", recipe: getRecipe("explainer") });
  if (!r.ok) throw new Error(r.errors.join());
  return r.script;
};

let dir: string;
beforeEach(() => {
  db.closeDb();
  process.env.AGENT = "fake";
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-world-"));
});
afterEach(() => {
  db.closeDb();
  delete process.env.AGENT;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the script prompt", () => {
  it("makes the writer research and fix a world first, and carries the film language", () => {
    const v = db.createVideo({ format: "reel", input: "why Lord Ram went into exile", options: {} });
    const p = buildScriptPrompt(v, null, null, []);
    expect(p).toMatch(/## World/);
    expect(p).toContain("WebSearch");
    expect(p).toContain("pre-modern");
    expect(p).toContain("`iconography`");
    expect(p).toContain("Camera is punctuation");
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });
});

describe("the brief", () => {
  it("binds the builder to the world, its avoid list, the film language and the catalog", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    const brief = buildBrief(v, ancient(), "renders/v1.mp4");
    expect(brief).toContain("## World (binding)");
    expect(brief).toContain("Epic-age Ayodhya");
    expect(brief).toContain("Pahari miniature flat colour");
    expect(brief).toContain("BANNED line: modern clothing");
    expect(brief).toContain("Camera is punctuation");
    expect(brief).toContain("npx hyperframes catalog");
    expect(brief).not.toMatch(/\{\{\w+\}\}/);
  });

  it("leaves the world section out for a script saved before worlds existed", () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    expect(buildBrief(v, fixture, "renders/v1.mp4")).not.toContain("## World (binding)");
  });
});

describe("the asset agent's prompt", () => {
  it("lists each figure's wardrobe and traditional look, the world, and an AI prompt anchored in it", async () => {
    db.setSetting("asset_ai", "1");
    const script = ancient();
    script.assetRequests = [{ id: "crown", kind: "prop", description: "A golden crown, ornate" }];
    fs.writeFileSync(path.join(dir, "SCRIPT.json"), JSON.stringify(script));
    let prompt = "";
    const runAgent: AssetDeps["runAgent"] = async (o) => { prompt = o.prompt; return { code: 0, timedOut: false, stdout: "", stderr: "" }; };
    await runAssetStage({} as never, script, dir, { runCli: fakeCli().runCli, runAgent });
    expect(prompt).toContain("World: pre-modern");
    expect(prompt).toContain("wears bare, dhoti, barefoot, crown");
    expect(prompt).toContain("should look like: ");
    expect(prompt).toContain("blue-grey skin, gold crown");
    expect(prompt).toContain("AI prompt if `generate` is needed");
    expect(prompt).toContain("in the visual tradition of Pahari miniature flat colour");
    expect(prompt).not.toMatch(/\{\{\w+\}\}/);
  });
});
