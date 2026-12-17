import { getPublicOrder } from "@/lib/orders";
import { fail, json } from "@/lib/api";

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const device = new URL(req.url).searchParams.get("device") ?? "";
    const order = await getPublicOrder(token, device);
    return order ? json(order) : json({ error: "Esta ronda no existe" }, 404);
  } catch (e) { return fail(e); }
}
