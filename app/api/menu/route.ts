import { getMenu } from "@/lib/orders";
import { fail, json } from "@/lib/api";

export async function GET(req: Request) {
  try {
    const slug = new URL(req.url).searchParams.get("bar") ?? "";
    const menu = await getMenu(slug);
    return menu ? json(menu) : json({ error: "Este bar no existe" }, 404);
  } catch (e) { return fail(e); }
}
