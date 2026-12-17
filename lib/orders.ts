import { db, must } from "./db";
import { barTopic, orderTopic, ping } from "./realtime";
import { getStripe, methodOf, stripeEnabled } from "./stripe";
import { MIN_SHARE_CENTS, SINGLE_WINDOW_MS, SPLIT_WINDOW_MS, splitShares } from "./money";
import type { CartLine, ComboOption, Menu, Product, PublicOrder } from "./types";

export class UserError extends Error {}

type Bar = { id: string; slug: string; name: string; tables: number };
type OrderRow = {
  id: string; number: number; token: string; bar_id: string; table_number: number; customer_name: string | null;
  device_id: string; parts: number; total_cents: number; status: PublicOrder["status"]; deadline: string;
  sent_at: string | null; created_at: string;
};
type PaymentRow = {
  id: string; order_id: string; share: number; amount_cents: number; status: "pending" | "paid" | "refunded";
  provider: "stripe" | "demo"; stripe_session_id: string | null; payment_intent: string | null; method: string | null;
  device_id: string | null; created_at: string;
};

export async function getBar(slug: string): Promise<Bar | null> {
  return must(await db().from("bars").select("id, slug, name, tables").eq("slug", slug).maybeSingle()) as Bar | null;
}

export async function getMenu(slug: string): Promise<Menu | null> {
  const bar = await getBar(slug);
  if (!bar) return null;
  const [products, options] = await Promise.all([
    db().from("products").select("id, category, name, description, price_cents, vat_rate, dest, is_combo, stock, sold_out, sort")
      .eq("bar_id", bar.id).eq("active", true).order("sort"),
    db().from("combo_options").select("id, kind, name, extra_cents").eq("bar_id", bar.id).order("sort"),
  ]);
  return {
    bar: { slug: bar.slug, name: bar.name, tables: bar.tables },
    products: (must(products) as Product[]).map((p) => ({ ...p, vat_rate: Number(p.vat_rate) })),
    options: must(options) as ComboOption[],
  };
}

/* ---------- Crear una ronda ---------- */

export async function createOrder(input: {
  bar: string; table: number; lines: CartLine[]; parts: number; name?: string; deviceId: string; origin: string;
}) {
  const menu = await getMenu(input.bar);
  if (!menu) throw new UserError("Este bar no existe");
  const bar = (await getBar(input.bar))!;
  const table = Math.trunc(input.table);
  if (!(table >= 1 && table <= bar.tables)) throw new UserError("Mesa no válida");
  const parts = Math.trunc(input.parts);
  if (!(parts >= 1 && parts <= 12)) throw new UserError("Entre 1 y 12 personas");
  if (!input.deviceId || input.deviceId.length > 64) throw new UserError("Falta el identificador del móvil");
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 40) throw new UserError("La ronda está vacía");

  const byId = new Map(menu.products.map((p) => [p.id, p]));
  const opt = new Map(menu.options.map((o) => [o.id, o]));
  const wanted = new Map<string, number>();
  const items = input.lines.map((l) => {
    const p = byId.get(l.productId);
    const qty = Math.trunc(l.qty);
    if (!p) throw new UserError("Hay algo en tu ronda que ya no está en la carta");
    if (!(qty >= 1 && qty <= 30)) throw new UserError("Cantidad no válida");
    if (p.sold_out || p.stock === 0) throw new UserError(`${p.name} está agotado`);
    wanted.set(p.id, (wanted.get(p.id) ?? 0) + qty);
    let unit = p.price_cents, detail: string | null = null;
    if (p.is_combo) {
      const a = l.alcoholId ? opt.get(l.alcoholId) : undefined;
      const m = l.mixerId ? opt.get(l.mixerId) : undefined;
      if (a?.kind !== "alcohol" || m?.kind !== "refresco") throw new UserError("Elige alcohol y refresco");
      unit += a.extra_cents;
      detail = `${a.name} + ${m.name}`;
    }
    return { product_id: p.id, name: p.name, detail, qty, unit_cents: unit, vat_rate: p.vat_rate, dest: p.dest };
  });
  for (const [id, q] of wanted) {
    const p = byId.get(id)!;
    if (p.stock !== null && q > p.stock) throw new UserError(`De ${p.name} solo quedan ${p.stock}`);
  }

  const total = items.reduce((s, i) => s + i.unit_cents * i.qty, 0);
  const shares = splitShares(total, parts);
  if (Math.min(...shares) < MIN_SHARE_CENTS) throw new UserError("Cada parte tiene que ser de al menos 0,50 €");

  const deadline = new Date(Date.now() + (parts > 1 ? SPLIT_WINDOW_MS : SINGLE_WINDOW_MS)).toISOString();
  const order = must(await db().from("orders").insert({
    bar_id: bar.id, table_number: table, customer_name: input.name?.trim().slice(0, 30) || null,
    device_id: input.deviceId, parts, total_cents: total, status: "waiting", deadline,
  }).select("*").single()) as OrderRow;
  must(await db().from("order_items").insert(items.map((i) => ({ ...i, order_id: order.id }))));

  const url = await startPayment(order, bar, 1, shares[0], input.deviceId, input.origin);
  return { token: order.token, payUrl: url };
}

/* ---------- Pagar una parte ---------- */

async function startPayment(order: OrderRow, bar: Bar, share: number, amount: number, deviceId: string, origin: string) {
  const provider = stripeEnabled() ? "stripe" : "demo";
  const pay = must(await db().from("payments").insert({
    order_id: order.id, share, amount_cents: amount, provider, device_id: deviceId,
  }).select("id").single()) as { id: string };

  if (provider === "demo") return `${origin}/r/${order.token}?demo=${pay.id}`;

  const label = order.parts > 1 ? `Ronda mesa ${order.table_number} · tu parte (${share}/${order.parts})` : `Ronda mesa ${order.table_number}`;
  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    locale: "es",
    line_items: [{ quantity: 1, price_data: { currency: "eur", unit_amount: amount, product_data: { name: label, description: bar.name } } }],
    success_url: `${origin}/r/${order.token}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/r/${order.token}`,
    // Stripe no deja caducar el checkout antes de 30 min; si se paga tarde, se devuelve solo.
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    metadata: { payment_id: pay.id, order_token: order.token },
    payment_intent_data: {
      description: `RONDA ${bar.name} · mesa ${order.table_number} · #${order.number}`,
      metadata: { payment_id: pay.id, order_token: order.token },
    },
  });
  must(await db().from("payments").update({ stripe_session_id: session.id }).eq("id", pay.id));
  return session.url!;
}

export async function payShare(token: string, deviceId: string, origin: string) {
  const order = await orderByToken(token);
  if (!order) throw new UserError("Esta ronda no existe");
  await expireIfLate(order);
  if (order.status !== "waiting") throw new UserError(order.status === "cancelled" ? "Esta ronda ha caducado" : "Esta ronda ya está pagada");
  const pays = await paymentsOf(order.id);
  const paid = pays.filter((p) => p.status === "paid");
  if (paid.some((p) => p.device_id === deviceId)) throw new UserError("Ya has pagado tu parte");
  if (paid.length >= order.parts) throw new UserError("Esta ronda ya está pagada");
  const bar = must(await db().from("bars").select("id, slug, name, tables").eq("id", order.bar_id).single()) as Bar;
  const shares = splitShares(order.total_cents, order.parts);
  const share = Math.min(order.parts, paid.length + 1);
  // La parte 1 (con los céntimos sobrantes) es la de quien pide; el resto paga la parte base.
  return startPayment(order, bar, share, shares[order.parts > 1 ? 1 : 0], deviceId, origin);
}

/* ---------- Confirmar pagos ---------- */

/** Llamado por el webhook de Stripe o al volver de Stripe. Idempotente. */
export async function confirmStripeSession(sessionId: string) {
  const s = await getStripe().checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] });
  if (s.payment_status !== "paid") return false;
  const paymentId = s.metadata?.payment_id;
  if (!paymentId) return false;
  const pi = typeof s.payment_intent === "object" ? s.payment_intent : null;
  await markPaid(paymentId, {
    payment_intent: pi?.id ?? (typeof s.payment_intent === "string" ? s.payment_intent : null),
    method: methodOf(pi),
    email: s.customer_details?.email ?? null,
  });
  return true;
}

export async function confirmDemo(paymentId: string) {
  if (stripeEnabled()) throw new UserError("El pago simulado está desactivado");
  await markPaid(paymentId, { payment_intent: null, method: "demo", email: null });
}

async function markPaid(paymentId: string, info: { payment_intent: string | null; method: string | null; email: string | null }) {
  const updated = must(await db().from("payments")
    .update({ status: "paid", paid_at: new Date().toISOString(), ...info })
    .eq("id", paymentId).eq("status", "pending").select("*")) as PaymentRow[];
  if (!updated.length) return; // ya procesado
  const payment = updated[0];
  const order = must(await db().from("orders").select("*").eq("id", payment.order_id).single()) as OrderRow;
  const slug = await slugOf(order.bar_id);

  await expireIfLate(order);
  if (order.status === "cancelled") {
    await refund(payment); // llegó tarde: se devuelve
    await ping(orderTopic(order.token), barTopic(slug));
    return;
  }
  const paid = (await paymentsOf(order.id)).filter((p) => p.status === "paid");
  if (paid.length > order.parts || order.status !== "waiting") {
    await refund(payment); // alguien pagó de más a la vez
  } else if (paid.length === order.parts) {
    const sent = must(await db().from("orders").update({ status: "new", sent_at: new Date().toISOString() })
      .eq("id", order.id).eq("status", "waiting").select("id")) as { id: string }[];
    if (sent.length) must(await db().rpc("consume_stock", { p_order: order.id }));
  }
  await ping(orderTopic(order.token), barTopic(slug));
}

async function refund(p: PaymentRow) {
  if (p.status !== "paid" && p.status !== "pending") return;
  if (p.provider === "stripe" && p.payment_intent) {
    await getStripe().refunds.create({ payment_intent: p.payment_intent, reason: "requested_by_customer" }, { idempotencyKey: `refund-${p.id}` });
  }
  must(await db().from("payments").update({ status: "refunded" }).eq("id", p.id).eq("status", "paid"));
}

/* ---------- Caducidad del pago dividido ---------- */

/** Si la ronda sigue esperando y ha pasado el plazo, se cancela y se devuelve lo pagado. */
async function expireIfLate(order: OrderRow) {
  if (order.status !== "waiting" || new Date(order.deadline).getTime() > Date.now()) return;
  const cancelled = must(await db().from("orders").update({ status: "cancelled" })
    .eq("id", order.id).eq("status", "waiting").select("id")) as { id: string }[];
  order.status = "cancelled";
  if (!cancelled.length) return;
  for (const p of await paymentsOf(order.id)) if (p.status === "paid") await refund({ ...p, status: "paid" });
  await ping(orderTopic(order.token), barTopic(await slugOf(order.bar_id)));
}

export async function sweep(barId?: string) {
  let q = db().from("orders").select("*").eq("status", "waiting").lt("deadline", new Date().toISOString()).limit(50);
  if (barId) q = q.eq("bar_id", barId);
  const late = must(await q) as OrderRow[];
  for (const o of late) await expireIfLate(o);
  return late.length;
}

/* ---------- Lecturas ---------- */

async function orderByToken(token: string) {
  if (!/^[a-f0-9]{8,40}$/.test(token)) return null;
  return must(await db().from("orders").select("*").eq("token", token).maybeSingle()) as OrderRow | null;
}
async function paymentsOf(orderId: string) {
  return must(await db().from("payments").select("*").eq("order_id", orderId).order("created_at")) as PaymentRow[];
}
const slugCache = new Map<string, string>();
async function slugOf(barId: string) {
  if (!slugCache.has(barId)) slugCache.set(barId, (must(await db().from("bars").select("slug").eq("id", barId).single()) as { slug: string }).slug);
  return slugCache.get(barId)!;
}

export async function getPublicOrder(token: string, deviceId: string): Promise<PublicOrder | null> {
  const order = await orderByToken(token);
  if (!order) return null;
  await expireIfLate(order);
  const [items, pays, bar] = await Promise.all([
    db().from("order_items").select("name, detail, qty, unit_cents, vat_rate, dest").eq("order_id", order.id),
    paymentsOf(order.id),
    db().from("bars").select("slug, name").eq("id", order.bar_id).single(),
  ]);
  const mineList = pays.filter((p) => p.device_id === deviceId && p.status !== "pending");
  const mine = mineList.find((p) => p.status === "paid") ?? mineList[0];
  return {
    token: order.token,
    number: order.number,
    bar: must(bar) as { slug: string; name: string },
    table: order.table_number,
    name: order.customer_name,
    status: order.status,
    parts: order.parts,
    paid: pays.filter((p) => p.status === "paid").length,
    total_cents: order.total_cents,
    shares: splitShares(order.total_cents, order.parts),
    deadline: order.deadline,
    created_at: order.created_at,
    items: (must(items) as PublicOrder["items"]).map((i) => ({ ...i, vat_rate: Number(i.vat_rate) })),
    mine: {
      paid: mine?.status === "paid" || (mine?.status === "refunded"),
      refunded: mine?.status === "refunded",
      amount_cents: mine?.amount_cents ?? null,
      method: mine?.method ?? null,
      initiator: order.device_id === deviceId,
    },
    demo: !stripeEnabled(),
  };
}
