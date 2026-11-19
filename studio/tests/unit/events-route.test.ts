import { describe, it, expect, beforeEach } from "vitest";
import * as db from "../../lib/db";
import { GET } from "../../app/api/videos/[id]/events/route";

beforeEach(() => db.closeDb());

/** Reads the SSE stream until `want` events have arrived, then hangs up. */
async function replay(id: string, want: number, after = 0) {
  const ctl = new AbortController();
  const res = await GET(new Request(`http://x/api/videos/${id}/events?after=${after}`, { signal: ctl.signal }), { params: Promise.resolve({ id }) });
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  const ids: number[] = [];
  let messages = 0;
  let buf = "";
  while (ids.length < want) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value);
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = frame.split("\n").find((l) => l.startsWith("data: "))!;
      ids.push(...(JSON.parse(data.slice(6)).events as { id: number }[]).map((e) => e.id));
      messages++;
    }
  }
  ctl.abort();
  await reader.cancel().catch(() => {});
  return { ids, messages };
}

describe("events stream", () => {
  it("replays a burst larger than one page, in order, with nothing dropped", async () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    for (let i = 0; i < 1300; i++) db.addEvent(v.id, "log", `line ${i}`);
    const t0 = Date.now();
    const { ids, messages } = await replay(v.id, 1300);
    expect(Date.now() - t0).toBeLessThan(800); // one tick, not one page per second
    expect(ids).toHaveLength(1300);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(1300);
    expect(messages).toBeGreaterThan(1);
  });

  it("resumes after a cursor", async () => {
    const v = db.createVideo({ format: "reel", input: "x", options: {} });
    for (let i = 0; i < 700; i++) db.addEvent(v.id, "log", `line ${i}`);
    const all = db.listEvents(v.id, 0, 1000);
    const { ids } = await replay(v.id, 200, all[499].id);
    expect(ids).toEqual(all.slice(500).map((e) => e.id));
  });
});
