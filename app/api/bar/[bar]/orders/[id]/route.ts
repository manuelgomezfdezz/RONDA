import { isBarAuthed } from "@/lib/auth";
import { advanceOrder } from "@/lib/bar";
import { body, fail, json } from "@/lib/api";

export async function PATCH(req: Request, { params }: { params: Promise<{ bar: string; id: string }> }) {
  try {
    const { bar, id } = await params;
    if (!(await isBarAuthed(bar))) return json({ error: "Entra con el PIN" }, 401);
    const { status } = await body<{ status: string }>(req);
    return json({ ok: await advanceOrder(bar, id, String(status)) });
  } catch (e) { return fail(e); }
}
