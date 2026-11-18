import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CastPanel } from "../../components/ScriptReview";
import { validateScript } from "../../lib/script-schema";
import { getRecipe } from "../../lib/recipes";

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/script-cast.json"), "utf8"));

describe("Cast panel", () => {
  it("shows each person's presentation in their chip", () => {
    const r = validateScript(raw, { format: "reel", recipe: getRecipe("explainer") });
    if (!r.ok) throw new Error(r.errors.join("; "));
    const html = renderToStaticMarkup(createElement(CastPanel, { cast: r.script.cast }));
    expect(html).toContain("bike mechanic · adult · average · masculine");
    expect(html).toContain("his sister and partner · adult · slim · feminine");
  });
});
