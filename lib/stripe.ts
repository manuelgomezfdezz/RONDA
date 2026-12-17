import Stripe from "stripe";

let stripe: Stripe | null = null;

export const stripeEnabled = () => !!process.env.STRIPE_SECRET_KEY;

export function getStripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("Falta STRIPE_SECRET_KEY");
  stripe ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return stripe;
}

/** "apple_pay", "google_pay", "card", "bizum"... a partir del cargo de Stripe. */
export function methodOf(pi: Stripe.PaymentIntent | null): string | null {
  const charge = pi?.latest_charge;
  if (!charge || typeof charge === "string") return pi?.payment_method_types?.[0] ?? null;
  const d = charge.payment_method_details;
  if (!d) return null;
  if (d.type === "card" && d.card?.wallet?.type) return d.card.wallet.type;
  return d.type;
}
