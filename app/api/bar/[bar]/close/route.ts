import { isBarAuthed } from "@/lib/auth";
import { dailyClose } from "@/lib/bar";
import { fail, json } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ bar: string }> }) {
  try {
    const { bar } = await params;
    if (!(await isBarAuthed(bar))) return json({ error: "Entra con el PIN" }, 401);
    const data = await dailyClose(bar);
    return data ? json(data) : json({ error: "Este bar no existe" }, 404);
  } catch (e) { return fail(e); }
}
