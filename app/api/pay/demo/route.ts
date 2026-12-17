import { confirmDemo } from "@/lib/orders";
import { body, fail, json } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const { paymentId } = await body<{ paymentId: string }>(req);
    if (!/^[0-9a-f-]{36}$/.test(paymentId ?? "")) return json({ error: "Pago no válido" }, 400);
    await confirmDemo(paymentId);
    return json({ ok: true });
  } catch (e) { return fail(e); }
}
