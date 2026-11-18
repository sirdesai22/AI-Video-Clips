import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { main, createCommands } from "../../tools/assets/cli";
import type { Exec, ExecResult } from "../../tools/assets/providers/exec";
import { addAsset, readManifest, validateManifest } from "../../tools/assets/manifest";
import type { ImageAsset } from "../../tools/assets/contract";

let cwd: string;
let out: string[];

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "assets-cli-"));
  out = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(cwd, { recursive: true, force: true });
});

const pngBytes = (w: number, h: number) => {
  const buf = Buffer.alloc(32);
  buf.write("\x89PNG\r\n\x1a\n", 0, "latin1");
  buf.writeUInt32BE(w, 16);
  buf.writeUInt32BE(h, 20);
  return buf;
};

interface FakeOptions {
  signedIn?: boolean;
  resolveFile?: { rel: string; bytes: Buffer };
}

function fakeExec({ signedIn = true, resolveFile }: FakeOptions = {}) {
  const calls: string[][] = [];
  const exec: Exec = async (_cmd, args, opts) => {
    calls.push(args);
    const ok = (stdout = ""): ExecResult => ({ code: 0, stdout, stderr: "" });
    if (args[1] === "auth") return signedIn ? ok("signed in") : { code: 1, stdout: "", stderr: "not signed in" };
    if (args[2] === "resolve" && resolveFile) {
      fs.mkdirSync(path.dirname(path.join(opts.cwd, resolveFile.rel)), { recursive: true });
      fs.writeFileSync(path.join(opts.cwd, resolveFile.rel), resolveFile.bytes);
      return ok(JSON.stringify({ ok: true, path: resolveFile.rel }));
    }
    if (args[2] === "generate") {
      const target = args[args.indexOf("--out") + 1];
      fs.mkdirSync(path.dirname(path.join(opts.cwd, target)), { recursive: true });
      fs.writeFileSync(path.join(opts.cwd, target), pngBytes(1024, 1024));
      return ok();
    }
    return { code: 1, stdout: "", stderr: "no match" };
  };
  return { exec, calls };
}

async function run(argv: string[], exec: Exec = fakeExec().exec, env: Record<string, string> = {}) {
  out = [];
  const code = await main(argv, { cwd, env: env as NodeJS.ProcessEnv, log: () => {} }, createCommands({ exec }));
  expect(out).toHaveLength(1);
  return { code, json: JSON.parse(out[0]) };
}

describe("icon", () => {
  it("copies a Lucide icon and records it in the manifest", async () => {
    const { code, json } = await run(["icon", "rocket"]);
    expect(code).toBe(0);
    expect(json).toMatchObject({ kind: "icon", id: "rocket", provider: "icons", license: "ISC (Lucide)", status: "ready" });
    expect(fs.readFileSync(path.join(cwd, "assets/icons/rocket.svg"), "utf8")).toContain("<svg");
    expect(readManifest(cwd).assets.map((a) => a.id)).toEqual(["rocket"]);
  });

  it("suggests close names on a miss and writes nothing", async () => {
    const { code, json } = await run(["icon", "rockt"]);
    expect(code).toBe(1);
    expect(json.suggestions).toContain("rocket");
    expect(json.suggestions.length).toBeLessThanOrEqual(8);
    expect(fs.existsSync(path.join(cwd, "assets"))).toBe(false);
  });

  it("recolours the stroke and resizes", async () => {
    const { json } = await run(["icon", "rocket", "--color", "#ff0000", "--size", "96"]);
    const svg = fs.readFileSync(path.join(cwd, "assets/icons/rocket.svg"), "utf8");
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).not.toContain("currentColor");
    expect(svg).toContain('width="96"');
    expect(json.file).toMatchObject({ width: 96, height: 96 });
  });
});

describe("background", () => {
  it("is deterministic for the same theme and options", async () => {
    await run(["background", "paper"]);
    const first = fs.readFileSync(path.join(cwd, "assets/backgrounds/bg-paper.svg"), "utf8");
    fs.rmSync(path.join(cwd, "assets"), { recursive: true });
    await run(["background", "paper"]);
    expect(fs.readFileSync(path.join(cwd, "assets/backgrounds/bg-paper.svg"), "utf8")).toBe(first);
  });

  it("defaults to 1080x1920, honours colours, and rejects unknown themes", async () => {
    const { json } = await run(["background", "gradient", "--colors", "#112233,#445566"]);
    expect(json.file).toMatchObject({ width: 1080, height: 1920, format: "svg" });
    const svg = fs.readFileSync(path.join(cwd, json.file.path), "utf8");
    expect(svg).toContain("#112233");
    expect(svg).toContain("#445566");
    expect((await run(["background", "plaid"])).code).toBe(1);
  });
});

describe("logo", () => {
  it("adopts the media-use result into assets/logos", async () => {
    const { exec, calls } = fakeExec({ resolveFile: { rel: ".media/images/logo_001.png", bytes: pngBytes(200, 100) } });
    const { code, json } = await run(["logo", "www.stripe.com", "--id", "www-stripe-com"], exec);
    expect(code).toBe(0);
    expect(json).toMatchObject({ id: "www-stripe-com", provider: "logo-cascade", status: "ready" });
    expect(json.file).toMatchObject({ path: "assets/logos/www-stripe-com.png", width: 200, height: 100 });
    expect(calls[0]).toEqual(expect.arrayContaining(["--type", "logo", "--entity", "stripe.com"]));
  });

  it("records a favicon-only result as unavailable", async () => {
    const { exec } = fakeExec({ resolveFile: { rel: ".media/images/logo_001.ico", bytes: Buffer.from("ico") } });
    const { code, json } = await run(["logo", "example.com", "--id", "example-com"], exec);
    expect(code).toBe(0);
    expect(json.status).toBe("unavailable");
  });
});

describe("find and generate", () => {
  it("find with an unsigned session records unavailable and returns 0", async () => {
    const { exec, calls } = fakeExec({ signedIn: false });
    const { code, json } = await run(["find", "prop", "red toolbox", "--id", "red-toolbox"], exec);
    expect(code).toBe(0);
    expect(json).toMatchObject({ status: "unavailable", reason: "not signed in to HeyGen", provider: "heygen-search" });
    expect(calls).toHaveLength(1);
    expect(readManifest(cwd).assets[0]).toMatchObject({ id: "red-toolbox", status: "unavailable" });
  });

  it("find places a match under assets/props", async () => {
    const { exec } = fakeExec({ resolveFile: { rel: ".media/images/image_001.png", bytes: pngBytes(640, 480) } });
    const { json } = await run(["find", "prop", "red toolbox", "--id", "red-toolbox"], exec);
    expect(json).toMatchObject({ status: "ready", file: { path: "assets/props/red-toolbox.png", width: 640, height: 480 } });
  });

  it("find refuses to pass off an existing project file as a HeyGen result", async () => {
    const { exec } = fakeExec({ resolveFile: { rel: "assets/icons/rocket.svg", bytes: Buffer.from("<svg/>") } });
    const { json } = await run(["find", "icon", "rocket", "--id", "rocket-find"], exec);
    expect(json.status).toBe("unavailable");
  });

  it("generate refuses without ASSET_AI and never calls generate", async () => {
    const { exec, calls } = fakeExec();
    const { code, json } = await run(["generate", "prop", "a red toolbox", "--id", "red-toolbox"], exec, {});
    expect(code).toBe(0);
    expect(json).toMatchObject({ status: "unavailable", reason: "AI image generation is off" });
    expect(calls.some((a) => a[2] === "generate")).toBe(false);
  });

  it("generate runs with ASSET_AI=1", async () => {
    const { exec } = fakeExec();
    const { json } = await run(["generate", "background", "sunny office", "--id", "office"], exec, { ASSET_AI: "1" });
    expect(json).toMatchObject({ status: "ready", provider: "heygen-generate", file: { path: "assets/backgrounds/office.png" } });
  });

  it("generate not signed in is unavailable even with ASSET_AI=1", async () => {
    const { json } = await run(["generate", "prop", "a red toolbox", "--id", "red-toolbox"], fakeExec({ signedIn: false }).exec, { ASSET_AI: "1" });
    expect(json.reason).toBe("not signed in to HeyGen");
  });

  it("find, generate and logo refuse to guess an id", async () => {
    for (const args of [["find", "prop", "red toolbox"], ["generate", "prop", "red toolbox"], ["logo", "stripe.com"]]) {
      const { code, json } = await run(args, fakeExec().exec, { ASSET_AI: "1" });
      expect(code).toBe(1);
      expect(json.error).toMatch(/--id/);
    }
    expect(readManifest(cwd).assets).toHaveLength(0);
  });

  it("rejects a kind the provider cannot serve", async () => {
    const { code, json } = await run(["generate", "logo", "stripe", "--id", "stripe"], fakeExec().exec, { ASSET_AI: "1" });
    expect(code).toBe(1);
    expect(json.error).toMatch(/cannot serve/);
  });
});

describe("manifest", () => {
  const icon = (id: string, description = "x"): ImageAsset => ({
    kind: "icon", id, description, provider: "icons", license: "ISC (Lucide)", status: "ready",
    file: { path: `assets/icons/${id}.svg`, width: 24, height: 24, format: "svg" },
  });

  it("reads an empty manifest when none exists", () => {
    expect(readManifest(cwd)).toEqual({ version: 1, assets: [] });
  });

  it("replaces an asset with the same id and leaves no temp files", () => {
    addAsset(cwd, icon("rocket", "first"));
    addAsset(cwd, icon("star"));
    addAsset(cwd, icon("rocket", "second"));
    const assets = readManifest(cwd).assets as ImageAsset[];
    expect(assets.map((a) => [a.id, a.description])).toEqual([["star", "x"], ["rocket", "second"]]);
    expect(fs.readdirSync(path.join(cwd, "assets"))).toEqual(["manifest.json"]);
  });

  it("rejects an invalid asset and keeps the previous manifest intact", () => {
    addAsset(cwd, icon("rocket"));
    const before = fs.readFileSync(path.join(cwd, "assets/manifest.json"), "utf8");
    expect(() => addAsset(cwd, { ...icon("star"), status: "ready", file: undefined })).toThrow();
    expect(fs.readFileSync(path.join(cwd, "assets/manifest.json"), "utf8")).toBe(before);
  });

  it("validate fails on a missing or empty file and passes once fixed", async () => {
    addAsset(cwd, icon("rocket"));
    expect(validateManifest(cwd).errors).toEqual(["rocket: missing file assets/icons/rocket.svg"]);
    fs.mkdirSync(path.join(cwd, "assets/icons"), { recursive: true });
    fs.writeFileSync(path.join(cwd, "assets/icons/rocket.svg"), "");
    expect(validateManifest(cwd).errors[0]).toMatch(/empty file/);
    fs.writeFileSync(path.join(cwd, "assets/icons/rocket.svg"), "<svg/>");
    const { code, json } = await run(["manifest", "validate"]);
    expect(code).toBe(0);
    expect(json).toEqual({ ok: true, assets: 1, errors: [] });
  });

  it("manifest add reads a JSON file and manifest show prints the result", async () => {
    fs.writeFileSync(path.join(cwd, "a.json"), JSON.stringify(icon("rocket")));
    expect((await run(["manifest", "add", "a.json"])).code).toBe(0);
    const { json } = await run(["manifest", "show"]);
    expect(json.assets).toHaveLength(1);
  });

  it("validate exits 1 when files are missing", async () => {
    addAsset(cwd, icon("rocket"));
    expect((await run(["manifest", "validate"])).code).toBe(1);
  });
});

describe("dispatcher", () => {
  it("returns 2 for an unknown command", async () => {
    const { code, json } = await run(["frobnicate"]);
    expect(code).toBe(2);
    expect(json.error).toMatch(/unknown command/);
  });
});
