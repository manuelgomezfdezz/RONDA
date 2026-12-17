import { isBarAuthed } from "@/lib/auth";
import { updateProduct } from "@/lib/bar";
import { body, fail, json } from "@/lib/api";

export async function PATCH(req: Request, { params }: { params: Promise<{ bar: string; id: string }> }) {
  try {
    const { bar, id } = await params;
    if (!(await isBarAuthed(bar))) return json({ error: "Entra con el PIN" }, 401);
    const patch = await body<{ sold_out?: boolean; stock?: number | null }>(req);
    return json({ ok: await updateProduct(bar, id, patch) });
  } catch (e) { return fail(e); }
}
