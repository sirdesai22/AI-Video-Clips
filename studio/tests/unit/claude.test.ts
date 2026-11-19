import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runClaude, claudeCommand, modelArgs } from "../../worker/claude";
import { closeDb } from "../../lib/db";
import { fixturesDir } from "../../lib/paths";

let dir: string;
beforeEach(() => {
  closeDb();
  process.env.AGENT = "fake";
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-claude-"));
});
afterEach(() => {
  delete process.env.AGENT;
  delete process.env.FAKE_HANG;
  delete process.env.FAKE_GRANDCHILD;
  delete process.env.FAKE_FAIL;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("claudeCommand", () => {
  it("uses node + the fake script when AGENT=fake", () => {
    const c = claudeCommand();
    expect(c.cmd).toBe(process.execPath);
    expect(c.preArgs[0]).toMatch(/fake-claude\.mjs$/);
  });
  it("uses claude otherwise", () => {
    delete process.env.AGENT;
    expect(claudeCommand()).toEqual({ cmd: "claude", preArgs: [] });
  });
});

describe("runClaude", () => {
  it("streams lines and copies the render when RENDER_PATH is set", async () => {
    const lines: string[] = [];
    const render = path.join(dir, "renders", "v1.mp4");
    const r = await runClaude({
      cwd: dir, prompt: "build", args: ["--output-format", "stream-json"], timeoutMs: 20000,
      env: { RENDER_PATH: render }, onLine: (l) => lines.push(l),
    });
    expect(r.code).toBe(0);
    expect(r.timedOut).toBe(false);
    expect(lines).toHaveLength(fs.readFileSync(path.join(fixturesDir(), "build-stream.jsonl"), "utf8").split("\n").filter(Boolean).length);
    expect(fs.existsSync(render)).toBe(true);
  });

  it("returns the structured script in json mode", async () => {
    const r = await runClaude({ cwd: dir, prompt: "x", args: ["--output-format", "json", "--json-schema", "{}"], timeoutMs: 20000 });
    expect(JSON.parse(r.stdout).structured_output.title).toBeTruthy();
  });

  it("kills the process on timeout", async () => {
    process.env.FAKE_HANG = "1";
    const r = await runClaude({ cwd: dir, prompt: "x", args: [], timeoutMs: 500 });
    expect(r.timedOut).toBe(true);
    const pid = Number(/pid:(\d+)/.exec(r.stderr)![1]);
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it("resolves on timeout even when a grandchild holds the pipes", async () => {
    process.env.FAKE_GRANDCHILD = "1";
    const t0 = Date.now();
    const r = await runClaude({ cwd: dir, prompt: "x", args: [], timeoutMs: 500 });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(8000);
  });

  it("kills the agent promptly when shouldStop turns true and stops polling afterwards", async () => {
    process.env.FAKE_HANG = "1";
    let flag = false;
    let calls = 0;
    setTimeout(() => { flag = true; }, 300);
    const t0 = Date.now();
    const r = await runClaude({ cwd: dir, prompt: "x", args: [], timeoutMs: 20000, shouldStop: () => { calls++; return flag; } });
    expect(r.stopped).toBe(true);
    expect(r.timedOut).toBe(false);
    expect(Date.now() - t0).toBeLessThan(3000);
    const pid = Number(/pid:(\d+)/.exec(r.stderr)![1]);
    expect(() => process.kill(pid, 0)).toThrow();
    const seen = calls;
    await new Promise((res) => setTimeout(res, 1200));
    expect(calls).toBe(seen);
  });

  it("does not report a stop for a run that finishes on its own, and survives a throwing check", async () => {
    const r = await runClaude({ cwd: dir, prompt: "build", args: ["--output-format", "stream-json"], timeoutMs: 20000, shouldStop: () => { throw new Error("boom"); } });
    expect(r.code).toBe(0);
    expect(r.stopped).toBe(false);
  });

  it("streams stderr lines as they arrive, including a last line without a newline", async () => {
    const errs: string[] = [];
    const r = await runClaude({
      cwd: dir, prompt: "build", args: ["--output-format", "stream-json"], timeoutMs: 20000,
      onStderr: (l) => errs.push(l),
    });
    expect(errs).toContain("fake-claude: build warning");
    expect(errs.some((l) => l.startsWith("pid:"))).toBe(true);
    expect(errs.join("\n")).toBe(r.stderr.trim());
  });

  it("survives an onStderr that throws", async () => {
    const r = await runClaude({
      cwd: dir, prompt: "build", args: ["--output-format", "stream-json"], timeoutMs: 20000,
      onStderr: () => { throw new Error("boom"); },
    });
    expect(r.code).toBe(0);
  });

  it("survives an onLine that throws", async () => {
    const r = await runClaude({
      cwd: dir, prompt: "build", args: ["--output-format", "stream-json"], timeoutMs: 20000,
      onLine: () => { throw new Error("boom"); },
    });
    expect(r.code).toBe(0);
  });

  it("reports a non-zero exit code on failure", async () => {
    process.env.FAKE_FAIL = "1";
    const r = await runClaude({ cwd: dir, prompt: "x", args: [], timeoutMs: 20000 });
    expect(r.code).not.toBe(0);
    expect(r.timedOut).toBe(false);
  });
});

describe("modelArgs", () => {
  it("always selects Sonnet with medium effort", () => {
    expect(modelArgs()).toEqual(["--model", "sonnet", "--effort", "medium"]);
  });
});
