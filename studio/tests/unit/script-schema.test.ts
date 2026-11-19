import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { validateScript as validate, extractScript, scriptJsonSchema } from "../../lib/script-schema";
import { getRecipe } from "../../lib/recipes";
import type { Format, RecipeId } from "../../lib/types";

const validateScript = (raw: unknown, format: Format, recipe: RecipeId = "explainer") =>
  validate(raw, { format, recipe: getRecipe(recipe) });

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/script.json"), "utf8"));
const castFixture = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/script-cast.json"), "utf8"));
const cloneCast = () => JSON.parse(JSON.stringify(castFixture));
const clone = () => JSON.parse(JSON.stringify(fixture));

describe("validateScript", () => {
  it("accepts the fixture as a reel", () => {
    const r = validateScript(fixture, "reel");
    expect(r.ok).toBe(true);
  });

  it("rejects a spoken line over 19 words", () => {
    const s = clone();
    s.scenes[0].spoken = Array(20).fill("word").join(" ");
    const r = validateScript(s, "reel");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/scenes\.0\.spoken: 20 words, max 19/);
  });

  it("rejects a voice that is not a Kokoro id", () => {
    for (const voice of ["Michael", "am michael", "am_michael; rm -rf /", ""]) {
      const s = clone();
      s.voice = voice;
      const r = validateScript(s, "reel");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.join()).toMatch(/^voice:/);
    }
    const s = clone();
    s.voice = "bf_isabella";
    expect(validateScript(s, "reel").ok).toBe(true);
  });

  it("limits on-screen words by format", () => {
    const s = clone();
    s.scenes[1].onScreen = "one two three four five six seven";
    expect(validateScript(s, "reel").ok).toBe(false);
    expect(validateScript(s, "landscape").ok).toBe(true);
  });

  it("rejects on-screen text that repeats the spoken line", () => {
    const s = clone();
    s.scenes[4].onScreen = "That is high agency.";
    s.scenes[4].spoken = "That is high agency";
    const r = validateScript(s, "reel");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/must not repeat/);
  });

  it("enforces the scene count range", () => {
    const s = clone();
    s.scenes = s.scenes.slice(0, 3);
    expect(validateScript(s, "reel").ok).toBe(false);
  });

  it("validates look colours as hex", () => {
    const s = clone();
    s.look.accent = "orange";
    const r = validateScript(s, "reel");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/look\.accent/);
    s.look.accent = "#abc";
    expect(validateScript(s, "reel").ok).toBe(true);
  });

  it("requires a recipe angle", () => {
    const s = clone();
    s.angle = "bogus";
    expect(validateScript(s, "reel").ok).toBe(false);
  });

  it("motion-graphic needs empty spoken lines and 1-6 scenes", () => {
    const s = clone();
    s.angle = "kinetic-title";
    s.scenes = s.scenes.slice(0, 3);
    const bad = validateScript(s, "reel", "motion-graphic");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.join()).toMatch(/spoken: must be empty/);
    s.scenes.forEach((sc: { spoken: string }) => { sc.spoken = ""; });
    expect(validateScript(s, "reel", "motion-graphic").ok).toBe(true);
    s.scenes = [...s.scenes, ...s.scenes];
    s.scenes.push(s.scenes[0]);
    expect(validateScript(s, "reel", "motion-graphic").ok).toBe(false);
  });

  it("uses the recipe scene bounds", () => {
    const s = clone();
    s.scenes = s.scenes.slice(0, 3);
    s.angle = "trend";
    expect(validateScript(s, "reel", "data-story").ok).toBe(true);
    s.angle = "story";
    const r = validateScript(s, "reel", "explainer");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/scenes: need 4-12/);
  });

  it("reports schema errors with paths", () => {
    const r = validateScript({ title: "x" }, "reel");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.startsWith("scenes"))).toBe(true);
  });
});

describe("extractScript", () => {
  it("prefers structured_output", () => {
    expect(extractScript({ structured_output: { a: 1 }, result: "{\"a\":2}" })).toEqual({ a: 1 });
  });
  it("falls back to the JSON inside result text", () => {
    expect(extractScript({ result: "Here it is:\n{\"a\":2}\nDone." })).toEqual({ a: 2 });
  });
  it("returns null when nothing parses", () => {
    expect(extractScript({ result: "no json" })).toBeNull();
    expect(extractScript(null)).toBeNull();
  });
});

describe("scriptJsonSchema", () => {
  it("requires the same top-level keys as the zod schema, plus the world that only new scripts must carry", () => {
    expect(scriptJsonSchema.required).toEqual(
      ["title", "idea", "angle", "voice", "look", "concept", "world", "estSeconds", "scenes", "sources", "claims"],
    );
  });
});

describe("cast and assets", () => {
  const errorsOf = (s: unknown) => {
    const r = validateScript(s, "reel");
    return r.ok ? [] : r.errors;
  };

  it("accepts a cast script and an old script without the new fields", () => {
    expect(validateScript(castFixture, "reel").ok).toBe(true);
    const old = validateScript(fixture, "reel");
    expect(old.ok).toBe(true);
    if (old.ok) {
      expect(old.script.cast).toEqual([]);
      expect(old.script.assetRequests).toEqual([]);
      expect(old.script.scenes[0].appear).toEqual([]);
    }
  });

  it("rejects more than 4 cast members and more than 8 requests", () => {
    const s = cloneCast();
    s.cast = Array.from({ length: 5 }, (_, i) => ({ ...s.cast[0], id: `person-${i}` }));
    s.scenes[0].appear = s.cast.map((c: { id: string }) => ({ ref: c.id, pose: "stand", expression: "neutral" }));
    expect(errorsOf(s).join()).toMatch(/^cast:/);
    const t = cloneCast();
    t.assetRequests = Array.from({ length: 9 }, (_, i) => ({ id: `icon-${i}`, kind: "icon", description: "lucide: star" }));
    expect(errorsOf(t).join()).toMatch(/^assetRequests:/);
  });

  it("rejects a duplicate id across cast and requests", () => {
    const s = cloneCast();
    s.assetRequests[0].id = "milo";
    expect(errorsOf(s).join()).toMatch(/"milo" is used twice/);
  });

  it("rejects an appear ref that is not a cast id", () => {
    const s = cloneCast();
    s.scenes[1].appear[0].ref = "ghost";
    expect(errorsOf(s).join()).toMatch(/scenes\.1\.appear\.0\.ref: "ghost" is not a cast id/);
  });

  it("rejects a cast member who appears in no scene", () => {
    const s = cloneCast();
    for (const sc of s.scenes) sc.appear = sc.appear.filter((a: { ref: string }) => a.ref !== "wren");
    expect(errorsOf(s).join()).toMatch(/"wren" appears in no scene/);
  });

  it("rejects a bad pose and a short hex", () => {
    const s = cloneCast();
    s.scenes[0].appear[0].pose = "dance";
    s.cast[0].skin = "#abc";
    const e = errorsOf(s).join();
    expect(e).toMatch(/scenes\.0\.appear\.0\.pose/);
    expect(e).toMatch(/cast\.0\.skin/);
  });

  it("accepts each presentation, defaults a missing one to neutral, and rejects others", () => {
    for (const presentation of ["feminine", "masculine", "neutral"]) {
      const s = cloneCast();
      s.cast[0].presentation = presentation;
      expect(validateScript(s, "reel").ok, presentation).toBe(true);
    }
    const old = cloneCast();
    delete old.cast[0].presentation;
    const r = validateScript(old, "reel");
    expect(r.ok && r.script.cast[0].presentation).toBe("neutral");
    const bad = cloneCast();
    bad.cast[1].presentation = "female";
    expect(errorsOf(bad).join()).toMatch(/cast\.1\.presentation/);
  });

  it("offers presentation as an optional enum in the JSON schema", () => {
    const member = scriptJsonSchema.properties.cast.items;
    expect(member.properties.presentation).toEqual({ type: "string", enum: ["feminine", "masculine", "neutral"] });
    expect(member.required).not.toContain("presentation");
  });

  it("describes cast, requests and appear in the JSON schema without requiring them", () => {
    expect(scriptJsonSchema.required).not.toContain("cast");
    expect(Object.keys(scriptJsonSchema.properties)).toEqual(expect.arrayContaining(["cast", "assetRequests"]));
    expect(scriptJsonSchema.properties.scenes.items.properties.appear.type).toBe("array");
  });
});

describe("world", () => {
  const world = {
    period: "pre-modern", setting: "Epic-age Ayodhya, palace and forest",
    tradition: "Raja Ravi Varma oleographs with Pahari miniature flat colour",
    motifs: ["bow", "crown", "lotus"], avoid: ["modern clothing"], research: "Popular iconography shows Rama with blue-grey skin, a crown and a bow.",
  };
  const ancient = () => {
    const s = cloneCast();
    s.world = world;
    s.cast[0].outfit = { ...s.cast[0].outfit, top: "bare", bottom: "dhoti", shoes: "barefoot" };
    s.cast[0].iconography = "Blue-grey skin, yellow dhoti, gold crown, bow in hand.";
    s.cast[0].headwear = "crown";
    s.cast.forEach((c: { glasses: boolean }) => { c.glasses = false; });
    s.cast.slice(1).forEach((c: { outfit: object; iconography?: string }) => {
      c.outfit = { top: "robe", bottom: "long-skirt", shoes: "sandals", topColor: "#E8B930", bottomColor: "#8C2F1B", shoeColor: "#5A3A22" };
      c.iconography = "Court dress of the period.";
    });
    return s;
  };
  const errorsOf = (s: unknown) => {
    const r = validateScript(s, "reel");
    return r.ok ? [] : r.errors;
  };

  it("accepts an era-appropriate cast", () => {
    expect(errorsOf(ancient())).toEqual([]);
  });

  it("rejects modern clothing, glasses and a missing iconography in a pre-modern world, naming what to use", () => {
    const s = ancient();
    Object.assign(s.cast[0].outfit, { top: "shirt", bottom: "trousers", shoes: "sneakers" });
    s.cast[0].glasses = true;
    delete s.cast[0].iconography;
    const e = errorsOf(s).join("\n");
    expect(e).toMatch(/cast\.0\.outfit\.top: "shirt" is modern clothing.*kurta, robe, tunic, bare/);
    expect(e).toMatch(/cast\.0\.outfit\.bottom: "trousers".*dhoti/);
    expect(e).toMatch(/cast\.0\.outfit\.shoes: "sneakers".*barefoot/);
    expect(e).toMatch(/cast\.0\.glasses/);
    expect(e).toMatch(/cast\.0\.iconography/);
  });

  it("lets a modern world keep modern clothes and skip the iconography", () => {
    const s = cloneCast();
    s.world = { ...world, period: "modern", setting: "A bike shop today" };
    expect(errorsOf(s)).toEqual([]);
  });

  it("still accepts a script saved before worlds existed, and the JSON schema offers the new cast fields", () => {
    expect(validateScript(castFixture, "reel").ok).toBe(true);
    const member = scriptJsonSchema.properties.cast.items;
    expect(member.properties.headwear.enum).toContain("crown");
    expect(member.properties.outfit.properties.top.enum).toEqual(expect.arrayContaining(["kurta", "bare"]));
    expect(member.required).not.toContain("headwear");
    expect(scriptJsonSchema.properties.world.properties.period.enum).toEqual(["pre-modern", "modern"]);
  });
});
