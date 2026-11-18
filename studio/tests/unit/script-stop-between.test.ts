import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as db from "../../lib/db";

const agent = vi.hoisted(() => ({ runs: 0, stopAfterFirst: (): void => {} }));
vi.mock("../../worker/claude", async (orig) => {
  const real = await orig<typeof import("../../worker/claude")>();
  return {
    ...real,
    runClaude: async (o: Parameters<typeof real.runClaude>[0]) => {
      agent.runs++;
      const r = await real.runClaude(o);
      if (agent.runs === 1) agent.stopAfterFirst();
      return r;
    },
  };
});
import { runScriptJob } from "../../worker/script-job";

beforeEach(() => {
  db.closeDb();
  agent.runs = 0;
  process.env.AGENT = "fake";
  process.env.FAKE_INVALID = "always";
  process.env.VIDEOS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rs-videos-"));
});
afterEach(() => { delete process.env.AGENT; delete process.env.FAKE_INVALID; });

describe("a stop between the two script attempts", () => {
  it("is not retried and is not treated as an invalid script", async () => {
    const v = db.createVideo({ format: "reel", input: "topic", options: {} });
    agent.stopAfterFirst = () => db.requestStop(v.id);
    expect(await runScriptJob(db.enqueueJob(v.id, "script", {}))).toBe("stopped");
    expect(agent.runs).toBe(1);
    expect(db.getVideo(v.id)).toMatchObject({ status: "script_failed", error: "Stopped by you", stopRequested: false });
  });
});
