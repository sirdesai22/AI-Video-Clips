import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { agentPidFile, fixturesDir } from "../lib/paths";

export interface RunOptions {
  cwd: string;
  prompt: string;
  args: string[];
  env?: Record<string, string>;
  timeoutMs: number;
  onLine?: (line: string) => void;
  /** Called per stderr line as it arrives. */
  onStderr?: (line: string) => void;
  /** Polled every 500 ms while the agent runs; true kills it and resolves with `stopped`. */
  shouldStop?: () => boolean;
}

export interface RunResult { code: number | null; timedOut: boolean; stopped?: boolean; stdout: string; stderr: string }

export function claudeCommand(): { cmd: string; preArgs: string[] } {
  if (process.env.AGENT === "fake") {
    return { cmd: process.execPath, preArgs: [path.join(fixturesDir(), "fake-claude.mjs")] };
  }
  return { cmd: process.env.CLAUDE_BIN ?? "claude", preArgs: [] };
}

export function modelArgs(): string[] {
  return ["--model", "sonnet", "--effort", "medium"];
}

/** Runs `claude -p <args>` with the prompt on stdin. Never rejects. */
export function runClaude(o: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    const { cmd, preArgs } = claudeCommand();
    let stdout = "";
    let stderr = "";
    let buf = "";
    let errBuf = "";
    let timedOut = false;
    let stopped = false;
    let done = false;

    let child: ChildProcess;
    try {
      child = spawn(cmd, [...preArgs, "-p", ...o.args], {
        cwd: o.cwd,
        env: { ...process.env, ...o.env },
        stdio: ["pipe", "pipe", "pipe"],
        detached: true,
      });
    } catch (e) {
      resolve({ code: null, timedOut: false, stdout: "", stderr: String(e) });
      return;
    }

    try {
      if (child.pid) fs.writeFileSync(agentPidFile(), String(child.pid));
    } catch { /* best effort */ }

    const killGroup = (sig: NodeJS.Signals) => {
      try { process.kill(-child.pid!, sig); } catch { /* already gone */ }
    };
    const terminate = () => {
      killGroup("SIGTERM");
      setTimeout(() => killGroup("SIGKILL"), 5000).unref();
    };
    const onParentExit = () => killGroup("SIGKILL");
    process.once("exit", onParentExit);

    const emit = (line: string) => {
      try { o.onLine?.(line); } catch (e) { stderr += `onLine error: ${String(e)}\n`; }
    };
    const emitErr = (line: string) => {
      try { o.onStderr?.(line); } catch (e) { stderr += `onStderr error: ${String(e)}\n`; }
    };

    let exitCode: number | null = null;
    let graceTimer: NodeJS.Timeout | undefined;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(stopPoll);
      clearTimeout(graceTimer);
      process.removeListener("exit", onParentExit);
      try { fs.rmSync(agentPidFile(), { force: true }); } catch { /* best effort */ }
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (buf.trim()) emit(buf.trim());
      buf = "";
      if (errBuf.trim()) emitErr(errBuf.trim());
      errBuf = "";
      resolve({ code: exitCode, timedOut, stopped, stdout, stderr });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      clearInterval(stopPoll);
      terminate();
    }, o.timeoutMs);

    const stopPoll = o.shouldStop && setInterval(() => {
      let stop = false;
      try { stop = o.shouldStop!() === true; } catch { /* a broken check must not kill the run */ }
      if (!stop || done || timedOut) return;
      stopped = true;
      clearInterval(stopPoll);
      terminate();
    }, 500);

    child.stdout!.setEncoding("utf8");
    child.stderr!.setEncoding("utf8");
    child.stdout!.on("data", (s: string) => {
      stdout += s;
      buf += s;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) emit(line);
      }
    });
    child.stderr!.on("data", (s: string) => {
      stderr += s;
      errBuf += s;
      let i: number;
      while ((i = errBuf.indexOf("\n")) >= 0) {
        const line = errBuf.slice(0, i).trim();
        errBuf = errBuf.slice(i + 1);
        if (line) emitErr(line);
      }
    });
    child.on("error", (err) => {
      stderr += String(err);
      finish();
    });
    child.on("exit", (code) => {
      exitCode = code;
      // A grandchild holding the pipes can keep "close" from firing.
      graceTimer = setTimeout(finish, 2000);
    });
    child.on("close", (code) => {
      if (exitCode === null) exitCode = code;
      finish();
    });
    child.stdin!.on("error", () => {});
    child.stdin!.end(o.prompt);
  });
}
