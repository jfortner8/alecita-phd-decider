import { choicesStore } from "@/lib/choices-store";
import { isUnlocked } from "@/lib/require-auth";

/** Every choice she has made, keyed by university id. */
export async function GET() {
  if (!(await isUnlocked())) return Response.json({ error: "locked" }, { status: 401 });
  return Response.json(await choicesStore().getAll(), {
    headers: { "Cache-Control": "no-store" },
  });
}
