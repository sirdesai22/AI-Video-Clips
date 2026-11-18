import { test, expect, type Page } from "@playwright/test";

const base = {
  id: "stopdemo01", format: "reel", recipe: "explainer", input: "x", options: {}, title: "Demo", stage: "voice",
  progress: 20, sessionId: "s1", error: null, stopRequested: false, scriptVersion: 1, renderVersion: 0,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};

/** Serves a video whose state the test controls, so no real build has to be raced. */
async function serve(page: Page, initial: Record<string, unknown>) {
  const state = { video: { ...base, ...initial }, stopPosts: 0, stopStatus: 200 };
  await page.route("**/api/videos/stopdemo01/events", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: `retry: 200\ndata: ${JSON.stringify({ video: state.video, events: [] })}\n\n`,
    }));
  await page.route("**/api/videos/stopdemo01", (route) =>
    route.fulfill({ json: { video: state.video, script: null, scripts: [], renders: [] } }));
  await page.route("**/api/videos/stopdemo01/stop", (route) => {
    state.stopPosts++;
    if (state.stopStatus !== 200) return route.fulfill({ status: state.stopStatus, json: { error: "Nothing to stop" } });
    state.video = { ...state.video, stopRequested: true };
    return route.fulfill({ json: { video: state.video } });
  });
  return state;
}

test("Stop shows while building, asks first, and ends in Stopping…", async ({ page }) => {
  const state = await serve(page, { status: "building" });
  await page.goto("/v/stopdemo01");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByText("Stop making this video?")).toBeVisible();
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(page.getByText("Stop making this video?")).toBeHidden();
  expect(state.stopPosts).toBe(0);

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByRole("group", { name: "Stop making this video?" }).getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopping…")).toBeVisible();
  expect(state.stopPosts).toBe(1);
});

test("a failed stop shows a message and leaves the button usable", async ({ page }) => {
  const state = await serve(page, { status: "building" });
  state.stopStatus = 409;
  await page.goto("/v/stopdemo01");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByRole("group", { name: "Stop making this video?" }).getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Nothing to stop")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep going" })).toBeEnabled();
});

test("Stop shows for a queued video and not for a ready or failed one", async ({ page }) => {
  await serve(page, { status: "queued", stage: null, progress: 0 });
  await page.goto("/v/stopdemo01");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await page.unrouteAll();
  await serve(page, { status: "failed", error: "boom" });
  await page.goto("/v/stopdemo01");
  await expect(page.getByRole("heading", { name: "This video didn't finish" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
});

test("a stopped video offers Resume", async ({ page }) => {
  await serve(page, { status: "stopped", error: "Stopped by you" });
  await page.goto("/v/stopdemo01");
  await expect(page.getByRole("heading", { name: "You stopped this video" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await expect(page.getByText("Show details")).toBeVisible();
});

test("Stop shows while a script is being written and asks about the script", async ({ page }) => {
  const state = await serve(page, { status: "scripting", stage: null, progress: 0, scriptVersion: 0 });
  await page.goto("/v/stopdemo01");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByText("Stop writing this script?")).toBeVisible();
  await page.getByRole("group", { name: "Stop writing this script?" }).getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopping…")).toBeVisible();
  expect(state.stopPosts).toBe(1);
});

test("a stopped script offers Write the script again", async ({ page }) => {
  await serve(page, { status: "script_failed", error: "Stopped by you", scriptVersion: 0 });
  await page.goto("/v/stopdemo01");
  await expect(page.getByRole("heading", { name: "You stopped the script" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Write the script again" })).toBeVisible();
});

test("other script failures keep their look", async ({ page }) => {
  await serve(page, { status: "script_failed", error: "Couldn't write a script: timed out", scriptVersion: 0 });
  await page.goto("/v/stopdemo01");
  await expect(page.getByRole("heading", { name: "Couldn't write a script" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});
