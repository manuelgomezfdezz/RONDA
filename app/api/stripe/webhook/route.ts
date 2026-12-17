import type Stripe from "stripe";
import { confirmStripeSession } from "@/lib/orders";
import { getStripe } from "@/lib/stripe";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const sig = req.headers.get("stripe-signature");
  if (!secret || !sig) return new Response("Webhook no configurado", { status: 400 });
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(await req.text(), sig, secret);
  } catch {
    return new Response("Firma no válida", { status: 400 });
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    try {
      await confirmStripeSession((event.data.object as Stripe.Checkout.Session).id);
    } catch (e) {
      console.error(e);
      return new Response("Error", { status: 500 }); // Stripe reintenta
    }
  }
  return new Response("ok");
}
