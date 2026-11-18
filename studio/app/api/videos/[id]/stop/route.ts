import { stopAction } from "@/lib/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const r = stopAction((await ctx.params).id);
  return r.ok ? Response.json({ video: r.video }) : Response.json({ error: r.error }, { status: r.status });
}
