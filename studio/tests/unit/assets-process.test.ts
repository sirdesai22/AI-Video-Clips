import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AssetManifestSchema, CharacterAssetSchema } from "../../tools/assets/contract";

const cli = path.resolve(__dirname, "../../tools/assets/cli.ts");
const specFile = path.resolve(__dirname, "../../tools/assets/character/qa-specs/senior-woman.json");

function run(args: string[], cwd: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile("npx", ["tsx", cli, ...args], { cwd, timeout: 120_000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr });
    });
  });
}

describe("the asset CLI run as a separate process, as the worker runs it", () => {
  it("prints each result as one JSON object on stdout", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asset-process-"));
    fs.mkdirSync(path.join(dir, "assets", "_spec"), { recursive: true });
    fs.copyFileSync(specFile, path.join(dir, "assets/_spec/ruth.json"));

    const character = await run(["character", "assets/_spec/ruth.json"], dir);
    expect(character.code).toBe(0);
    const asset = CharacterAssetSchema.parse(JSON.parse(character.stdout));
    expect(asset.id).toBe("ruth");

    fs.writeFileSync(path.join(dir, "assets/_spec/ruth.asset.json"), JSON.stringify(asset));
    const added = await run(["manifest", "add", "assets/_spec/ruth.asset.json"], dir);
    expect(added.code).toBe(0);
    expect(() => JSON.parse(added.stdout)).not.toThrow();

    const validated = JSON.parse((await run(["manifest", "validate"], dir)).stdout);
    expect(validated.ok).toBe(true);
    const manifest = AssetManifestSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, "assets/manifest.json"), "utf8")));
    expect(manifest.assets).toHaveLength(1);

    const sheet = await run(["sheet", "--all"], dir);
    expect(sheet.code).toBe(0);
    expect(JSON.parse(sheet.stdout).sheet).toBe("assets/_qa/characters.png");
    expect(fs.statSync(path.join(dir, "assets/_qa/characters.png")).size).toBeGreaterThan(1000);

    fs.rmSync(dir, { recursive: true, force: true });
  }, 180_000);

  it("prints an error object on stdout and exits non-zero for a bad spec", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asset-process-"));
    fs.writeFileSync(path.join(dir, "bad.json"), "{}");
    const r = await run(["character", "bad.json"], dir);
    expect(r.code).toBe(1);
    expect(JSON.parse(r.stdout).error).toMatch(/invalid character spec/);
    fs.rmSync(dir, { recursive: true, force: true });
  }, 60_000);
});
