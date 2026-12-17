import { isBarAuthed } from "@/lib/auth";
import { panelOrders } from "@/lib/bar";
import { getMenu } from "@/lib/orders";
import { fail, json } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ bar: string }> }) {
  try {
    const { bar } = await params;
    if (!(await isBarAuthed(bar))) return json({ error: "Entra con el PIN" }, 401);
    const [data, menu] = await Promise.all([panelOrders(bar), getMenu(bar)]);
    return data && menu ? json({ ...data, products: menu.products }) : json({ error: "Este bar no existe" }, 404);
  } catch (e) { return fail(e); }
}
