import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { artPrompt } from "../../lib/art-prompt";
import type { Script } from "../../lib/script-schema";

const base = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/script-cast.json"), "utf8")) as Script;
const world = {
  period: "pre-modern" as const, setting: "Epic-age Ayodhya", tradition: "Pahari miniature flat colour",
  motifs: ["bow", "crown"], avoid: ["modern clothing", "western armour"], research: "x",
};

describe("artPrompt", () => {
  it("anchors a generated prop in the world, the palette and the avoid list", () => {
    const p = artPrompt({ ...base, world }, { id: "crown", kind: "prop", description: "A golden crown, ornate." });
    expect(p).toContain("A golden crown, ornate");
    expect(p).toContain("Epic-age Ayodhya");
    expect(p).toContain("Pahari miniature flat colour");
    expect(p).toContain(base.look.accent);
    expect(p).toContain("avoid: modern clothing, western armour");
    expect(p).toMatch(/isolated object/);
  });

  it("asks a background for no people and works for a script without a world", () => {
    const p = artPrompt(base, { id: "bg", kind: "background", description: "palace arches" });
    expect(p).toMatch(/no people/);
    expect(p).not.toMatch(/setting:|avoid:/);
  });
});
