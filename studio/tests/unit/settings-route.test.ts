import { describe, it, expect, beforeEach } from "vitest";
import * as db from "../../lib/db";
import { GET, POST } from "../../app/api/settings/route";

const get = async () => (await GET(new Request("http://x/api/settings?heygen=0"))).json();
const post = (body: object) => POST(new Request("http://x/api/settings", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => db.closeDb());

describe("settings route", () => {
  it("defaults assetAi to off", async () => {
    expect((await get()).assetAi).toBe(false);
  });

  it("round-trips assetAi and leaves other settings alone", async () => {
    await post({ model: "sonnet" });
    await post({ assetAi: true });
    expect(await get()).toMatchObject({ assetAi: true });
    expect(await get()).not.toHaveProperty("model");
    expect(db.getSetting("model")).toBeNull();
    expect(db.getSetting("asset_ai")).toBe("1");
    await post({ assetAi: false });
    expect((await get()).assetAi).toBe(false);
  });

  it("ignores a non-boolean assetAi", async () => {
    await post({ assetAi: true });
    await post({ assetAi: "no" });
    expect((await get()).assetAi).toBe(true);
  });
});
