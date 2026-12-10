import { parsePatch } from "@/lib/choices";
import { choicesStore } from "@/lib/choices-store";
import { isUnlocked } from "@/lib/require-auth";
import { UNIVERSITIES } from "@/data/universities";

const IDS = new Set(UNIVERSITIES.map((u) => u.id));

/** Update one school: any of `favorite`, `ruledOut` (reason key or null), `notes`. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/choices/[id]">) {
  if (!(await isUnlocked())) return Response.json({ error: "locked" }, { status: 401 });
  const { id } = await ctx.params;
  if (!IDS.has(id)) return Response.json({ error: "unknown university" }, { status: 404 });
  const patch = parsePatch(await request.json().catch(() => null));
  if (!patch) return Response.json({ error: "bad request" }, { status: 400 });
  await choicesStore().update(id, patch);
  return new Response(null, { status: 204 });
}
