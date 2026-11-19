import { test, expect, type Page } from "@playwright/test";

const base = {
  id: "progdemo01", format: "reel", recipe: "explainer", input: "x", options: {}, title: "Demo", stage: "scenes",
  progress: 44, sessionId: "s1", error: null, stopRequested: false, scriptVersion: 1, renderVersion: 0, status: "building",
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};
const scene = { onScreen: "Hello", spoken: "Hello there" };
const script = (extra = {}) => ({ version: 1, note: null, script: { cast: [], assetRequests: [], scenes: [scene], ...extra } });

let n = 0;
const ev = (kind: string, text: string) => ({ id: ++n, videoId: base.id, ts: "2026-01-01T10:00:00Z", kind, text });

/** Serves a video and the events the test chooses, so the loading screen can be checked without racing a build. */
async function serve(page: Page, video: object, events: object[], detail: object = {}) {
  await page.route("**/api/videos/progdemo01/events", (route) =>
    route.fulfill({ contentType: "text/event-stream", body: `retry: 60000\ndata: ${JSON.stringify({ video, events })}\n\n` }));
  await page.route("**/api/videos/progdemo01", (route) =>
    route.fulfill({ json: { video, script: script(), scripts: [], renders: [], usage: null, ...detail } }));
}

test("loading screen: progress bar, stage checklist, next stage, Now line and the whole log", async ({ page }) => {
  n = 0;
  const long = Array.from({ length: 12 }, (_, i) => `row ${i}`).join("\n");
  const events = [
    ev("log", "build new → renders/v1.mp4"),
    ev("log", "assets skipped: nothing to make"),
    ev("stage", "voice"),
    ev("agent", "STAGE: voice\nskipped (no narration)"),
    ev("system", 'hook_started {"hook_name":"x"}'),
    ev("thinking", "planning the scenes"),
    ev("tool", "Bash: npx hyperframes check"),
    ev("tool_result", long),
    ev("stderr", "a warning on stderr"),
    ev("raw", "stray stdout"),
    ev("tool", "Write: /p/compositions/a.html"),
    ev("result", "done: ok"),
    ev("error", "something odd"),
  ];
  await serve(page, base, events);
  await page.goto("/v/progdemo01");

  const bar = page.getByRole("progressbar", { name: "Progress" });
  await expect(bar).toHaveAttribute("aria-valuenow", "44");
  await expect(page.getByText("Building scenes…")).toBeVisible();
  const stages = page.getByRole("list", { name: "Stages" });
  const item = (name: string) => stages.getByRole("listitem").filter({ hasText: name });
  await expect(item("Script")).toContainText("done");
  await expect(item("Assets")).toContainText("skipped");
  await expect(item("Voice")).toContainText("skipped");
  await expect(item("Scenes")).toContainText("current");
  await expect(item("Scenes")).toHaveAttribute("aria-current", "step");
  await expect(item("Check")).toContainText("next");
  await expect(item("Render")).toContainText("upcoming");
  await expect(item("Done")).toContainText("upcoming");
  await expect(page.getByText("Next: Checking frames")).toBeVisible();
  await expect(page.getByLabel("Current action")).toContainText("Write: /p/compositions/a.html");

  const log = page.getByRole("log", { name: "Full log" });
  await expect(page.getByText("13 lines")).toBeVisible();
  for (const t of ["assets skipped: nothing to make", "planning the scenes", "Bash: npx hyperframes check", "a warning on stderr", "stray stdout", "hook_started", "done: ok", "something odd"]) {
    await expect(log).toContainText(t);
  }
  // A long output is collapsed to a few lines but stays whole in the page, and expands.
  await expect(log).toContainText("row 11");
  await expect(log.getByRole("button", { name: "Show all" })).toHaveCount(1);
  await log.getByRole("button", { name: "Show all" }).click();
  await expect(log.getByRole("button", { name: "Show less" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
});

test("queued and scripting screens name what comes next", async ({ page }) => {
  await serve(page, { ...base, status: "scripting", stage: null, progress: 0, scriptVersion: 0 }, [], { script: null });
  await page.goto("/v/progdemo01");
  await expect(page.getByText("Writing the script…")).toBeVisible();
  await expect(page.getByText("Next: you review the script")).toBeVisible();
  await expect(page.getByRole("list", { name: "Stages" }).getByRole("listitem").filter({ hasText: "Script" })).toContainText("current");
  await expect(page.getByText("Nothing yet.")).toBeVisible();
  await page.unrouteAll();

  await serve(page, { ...base, status: "queued", stage: null, progress: 0 }, []);
  await page.goto("/v/progdemo01");
  await expect(page.getByText("Waiting for the previous video…")).toBeVisible();
  await expect(page.getByText("Next: Voice")).toHaveCount(0);
  await expect(page.getByText("Next: Making characters and assets")).toBeHidden();
  await expect(page.getByText("Next: Recording voice")).toBeVisible();
});

test("a log of more than 500 lines shows every line; the full log is also on the failed and finished screens", async ({ page }) => {
  n = 0;
  const events = Array.from({ length: 1200 }, (_, i) => ev("log", `line ${i}`));
  await serve(page, { ...base, status: "failed", error: "boom" }, events);
  await page.goto("/v/progdemo01");
  await expect(page.getByRole("heading", { name: "This video didn't finish" })).toBeVisible();
  await page.getByText("Full log", { exact: true }).click();
  await expect(page.getByText("1200 lines")).toBeVisible();
  await expect(page.getByRole("log", { name: "Full log" })).toContainText("line 1199");
  await expect(page.getByRole("log", { name: "Full log" })).toContainText("line 0");
});

test("the finished screen shows cost and time, and nothing for a video made before they were tracked", async ({ page }) => {
  n = 0;
  const render = { version: 1, url: "/x.mp4", posterUrl: null, durationS: 30, costUsd: 0.4, buildSeconds: 751 };
  const usage = {
    scriptUsd: 0.05, totalUsd: 0.45, inputTokens: 1000, outputTokens: 2000, cacheReadTokens: 30000, cacheCreationTokens: 0,
    byKind: { script: { costUsd: 0.05, durationMs: 1, runs: 1 }, assets: { costUsd: 0, durationMs: 0, runs: 0 }, build: { costUsd: 0.4, durationMs: 1, runs: 1 } },
  };
  const ready = { ...base, status: "ready", renderVersion: 1, progress: 100 };
  await serve(page, ready, [ev("log", "build new → renders/v1.mp4")], { renders: [render], usage });
  await page.goto("/v/progdemo01");
  const stats = page.getByRole("list", { name: "Cost and time" });
  await expect(stats).toContainText("Cost ≈ $0.45 (est.)");
  await expect(stats).toContainText("Made in 12m 31s");
  await page.getByText("Details", { exact: true }).click();
  await expect(page.getByText("Cost breakdown")).toBeVisible();
  await expect(page.getByText("$0.05 · 1 run")).toBeVisible();
  await page.unrouteAll();

  await serve(page, ready, [], { renders: [{ ...render, costUsd: null, buildSeconds: null }], usage: null });
  await page.goto("/v/progdemo01");
  await expect(page.getByRole("heading", { name: "Demo" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Cost and time" })).toHaveCount(0);
});
