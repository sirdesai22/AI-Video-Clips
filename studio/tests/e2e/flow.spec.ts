import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

test("reel: script → edit → approve → result → change", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("radio", { name: /Reel/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Audience", { exact: true })).toBeHidden();
  await expect(page.getByRole("radio", { name: /Explainer/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: /Explainer/ }).click();
  await page.getByText("More options").click();
  await expect(page.getByText("Audience", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: /about/ }).fill("https://www.highagency.com/");
  await page.getByRole("button", { name: "Write script" }).click();

  await expect(page.getByRole("heading", { name: "The 59 seconds that made flight" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Scene 1 · hook")).toBeVisible();
  await expect(page.getByRole("region", { name: "Look" }).getByTestId("swatch")).toHaveCount(3);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Scene 5 on screen").fill("You can learn it");
  await page.getByLabel("Accent").fill("#112233");
  await page.getByRole("button", { name: "Save edits" }).click();
  await expect(page.getByText(/· v2$/)).toBeVisible();
  await expect(page.getByText("#112233", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Approve & make video" }).click();
  // The HeyGen auth check can take many seconds: wait for the warning card or the progress screen.
  const noMusic = page.getByRole("button", { name: "Build without music" });
  const progress = page.getByText(/Recording voice|Building scenes|Rendering|Waiting|Writing/).first();
  await expect(noMusic.or(progress)).toBeVisible({ timeout: 60_000 });
  if (await noMusic.isVisible()) {
    await noMusic.click();
    await expect(progress).toBeVisible({ timeout: 30_000 });
  }
  // The loading screen shows the stage checklist and the live log while the fake build runs.
  await expect(page.getByRole("list", { name: "Stages" })).toBeVisible();
  await expect(page.getByRole("log", { name: "Full log" })).toContainText("build new");
  await expect(page.locator("video")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute("href", /\/api\/media\/\w+\/v1\.mp4/);
  const stats = page.getByRole("list", { name: "Cost and time" });
  await expect(stats).toContainText(/Cost ≈ \$0\.\d\d \(est\.\)/);
  await expect(stats).toContainText(/Made in (\d+s|\d+m \d+s)/);
  await page.getByText("Full log", { exact: true }).click();
  await expect(page.getByRole("log", { name: "Full log" })).toContainText("Generated 4.1s of speech");

  await page.getByPlaceholder(/slower ending/).fill("slower ending");
  await page.getByRole("button", { name: "Make this change" }).click();
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute("href", /v2\.mp4/, { timeout: 60_000 });
  await expect(page.getByRole("list", { name: "Cost and time" })).toContainText(/This version ≈ \$0\.\d\d \(est\.\)/);
  await expect(page.getByRole("list", { name: "Cost and time" })).toContainText(/Total ≈ \$0\.\d\d incl\. script \(est\.\)/);
});

test("cast script shows a Cast panel and old scripts still render", async ({ page, request }) => {
  const cast = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/script-cast.json"), "utf8"));
  const make = async () => {
    const r = await request.post("/api/videos", { data: { format: "reel", recipe: "explainer", input: "https://www.highagency.com/" } });
    const { video } = await r.json();
    await expect.poll(async () => (await (await request.get(`/api/videos/${video.id}`)).json()).video.status, { timeout: 30_000 }).toBe("script_ready");
    return video.id as string;
  };

  const plainId = await make();
  await page.goto(`/v/${plainId}`);
  await expect(page.getByRole("heading", { name: "The 59 seconds that made flight" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Look" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Cast" })).toHaveCount(0);

  const castId = await make();
  await page.route(`**/api/videos/${castId}`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.script.script = cast;
    await route.fulfill({ response: res, json: body });
  });
  await page.goto(`/v/${castId}`);
  const panel = page.getByRole("region", { name: "Cast" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("bike mechanic · adult · average · masculine")).toBeVisible();
  await expect(panel.getByTestId("swatch")).toHaveCount(6);
  await expect(page.getByText("milo · point · determined")).toBeVisible();
});
