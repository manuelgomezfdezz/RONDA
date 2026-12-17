import { confirmStripeSession } from "@/lib/orders";
import { body, fail, json } from "@/lib/api";
import { stripeEnabled } from "@/lib/stripe";

// Al volver de Stripe confirmamos el pago sin esperar al webhook (el webhook lo cubre igual).
export async function POST(req: Request) {
  try {
    const { sessionId } = await body<{ sessionId: string }>(req);
    if (!stripeEnabled() || !/^cs_[A-Za-z0-9_]+$/.test(sessionId ?? "")) return json({ ok: false });
    return json({ ok: await confirmStripeSession(sessionId) });
  } catch (e) { return fail(e); }
}
