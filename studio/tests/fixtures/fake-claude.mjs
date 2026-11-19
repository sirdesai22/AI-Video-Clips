#!/usr/bin/env node
// Stands in for `claude` when AGENT=fake. Reads the prompt from stdin like `claude -p`.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.stderr.write(`pid:${process.pid}\n`);
let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;

if (process.env.FAKE_GRANDCHILD === "1") { spawn("sleep", ["600"], { stdio: "inherit" }); await sleep(600000); }
if (process.env.FAKE_HANG === "1") { await sleep(600000); }
if (process.env.FAKE_FAIL === "1") {
  console.log(JSON.stringify({ type: "result", subtype: "error", is_error: true, result: "fake failure", session_id: "fake-session", total_cost_usd: 0.02, duration_ms: 5000, num_turns: 2, usage: { input_tokens: 10, output_tokens: 20 } }));
  process.exit(1);
}

if (args.includes("--json-schema")) {
  const script = JSON.parse(fs.readFileSync(path.join(here, "script.json"), "utf8"));
  if (process.env.FAKE_GARBAGE === "1") { console.log("not json"); process.exit(0); }
  const marker = path.join(process.cwd(), ".fake-invalid-once");
  const mode = process.env.FAKE_INVALID;
  if (mode === "always" || (mode === "once" && !fs.existsSync(marker))) {
    if (mode === "once") fs.writeFileSync(marker, "1");
    script.scenes[0].spoken = Array.from({ length: 25 }, (_, i) => `w${i}`).join(" ");
  }
  if (prompt.includes("REWRITE NOTE")) script.title = script.title + " (rewritten)";
  process.stderr.write("fake-claude: script warning\n");
  console.log(JSON.stringify({
    type: "result", subtype: "success", is_error: false, session_id: "fake-session", result: JSON.stringify(script), structured_output: script,
    total_cost_usd: 0.05, duration_ms: 12000, num_turns: 1,
    usage: { input_tokens: 800, output_tokens: 1500, cache_read_input_tokens: 0, cache_creation_input_tokens: 2000 },
  }));
  process.exit(0);
}

if (prompt.includes("ASSET STAGE")) {
  fs.appendFileSync(path.join(process.cwd(), ".fake-asset-calls.jsonl"), JSON.stringify({ argv: args, prompt, env: { ASSET_AI: process.env.ASSET_AI } }) + "\n");
  if (process.env.FAKE_ASSETS !== "none") writeFakeAssets();
  console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "fake-asset-session" }));
  console.log(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a1", content: "manifest ok" }] } }));
  console.log(JSON.stringify({
    type: "result", subtype: "success", is_error: false, result: "Assets ready", session_id: "fake-asset-session",
    total_cost_usd: 0.07, duration_ms: 20000, num_turns: 4,
    usage: { input_tokens: 300, output_tokens: 900, cache_read_input_tokens: 10000, cache_creation_input_tokens: 1000 },
  }));
  process.exit(0);
}

fs.appendFileSync(path.join(process.cwd(), ".fake-calls.jsonl"), JSON.stringify({ argv: args, prompt }) + "\n");
process.stderr.write("fake-claude: build warning\n");
const delay = Number(process.env.FAKE_DELAY_MS ?? 0);
for (const line of fs.readFileSync(path.join(here, "build-stream.jsonl"), "utf8").split("\n").filter(Boolean)) {
  if (line.includes('"type":"result"') && process.env.RENDER_PATH) {
    fs.mkdirSync(path.dirname(process.env.RENDER_PATH), { recursive: true });
    fs.copyFileSync(path.join(here, "sample.mp4"), process.env.RENDER_PATH);
  }
  console.log(line);
  if (delay) await sleep(delay);
}

function writeFakeAssets() {
  const script = JSON.parse(fs.readFileSync(path.join(process.cwd(), "SCRIPT.json"), "utf8"));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
  const file = (rel) => {
    fs.mkdirSync(path.dirname(path.join(process.cwd(), rel)), { recursive: true });
    fs.writeFileSync(path.join(process.cwd(), rel), svg);
    return { path: rel, width: 10, height: 10, format: "svg" };
  };
  const assets = [];
  for (const c of script.cast ?? []) {
    const uses = script.scenes.flatMap((sc) => (sc.appear ?? []).filter((a) => a.ref === c.id));
    const poses = [...new Set(uses.map((u) => u.pose))];
    const expressions = [...new Set(uses.map((u) => u.expression))];
    assets.push({
      kind: "character", id: c.id, spec: { ...c, poses, expressions }, rig: file(`assets/characters/${c.id}/rig.json`).path,
      variants: uses.map((u) => ({
        pose: u.pose, expression: u.expression,
        file: file(`assets/characters/${c.id}/${u.pose}-${u.expression}.svg`), anchors: { feet: { x: 5, y: 10 } },
      })),
    });
  }
  for (const r of script.assetRequests ?? []) {
    assets.push({ kind: r.kind, id: r.id, description: r.description, provider: "icons", license: "ISC", status: "ready", file: file(`assets/${r.kind}s/${r.id}.svg`) });
  }
  fs.mkdirSync(path.join(process.cwd(), "assets"), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), "assets", "manifest.json"), JSON.stringify({ version: 1, assets }, null, 2));
}
