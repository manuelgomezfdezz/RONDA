import { db, must } from "./db";
import { barTopic, orderTopic, ping } from "./realtime";
import { getBar, sweep } from "./orders";
import { vatOf } from "./money";

export type PanelOrder = {
  id: string; number: number; table: number; name: string | null; status: string; parts: number; paid: number;
  total_cents: number; created_at: string; sent_at: string | null; deadline: string;
  items: { name: string; detail: string | null; qty: number; dest: string }[];
};

/** Inicio del "día de bar" (a las 6:00, hora de Madrid), para que la noche cuente como un día. */
export function businessDayStart(now = new Date()) {
  const madrid = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Madrid" }));
  const offset = now.getTime() - madrid.getTime();
  const start = new Date(madrid);
  start.setHours(6, 0, 0, 0);
  if (madrid.getHours() < 6) start.setDate(start.getDate() - 1);
  return new Date(start.getTime() + offset);
}

export async function panelOrders(slug: string) {
  const bar = await getBar(slug);
  if (!bar) return null;
  await sweep(bar.id);
  const since = businessDayStart().toISOString();
  const rows = must(await db().from("orders")
    .select("id, number, table_number, customer_name, status, parts, total_cents, created_at, sent_at, deadline, order_items(name, detail, qty, dest), payments(status)")
    .eq("bar_id", bar.id).gte("created_at", since).in("status", ["waiting", "new", "preparing", "ready", "delivered"])
    .order("created_at", { ascending: true })) as any[];
  const orders: PanelOrder[] = rows.map((r) => ({
    id: r.id, number: r.number, table: r.table_number, name: r.customer_name, status: r.status, parts: r.parts,
    paid: (r.payments ?? []).filter((p: any) => p.status === "paid").length, total_cents: r.total_cents,
    created_at: r.created_at, sent_at: r.sent_at, deadline: r.deadline, items: r.order_items ?? [],
  }));
  return { bar: { slug: bar.slug, name: bar.name, tables: bar.tables }, orders };
}

const NEXT: Record<string, string> = { new: "preparing", preparing: "ready", ready: "delivered" };

export async function advanceOrder(slug: string, orderId: string, to: string) {
  const bar = await getBar(slug);
  if (!bar) return false;
  const from = Object.keys(NEXT).find((k) => NEXT[k] === to);
  if (!from) return false;
  const rows = must(await db().from("orders").update({ status: to }).eq("id", orderId).eq("bar_id", bar.id).eq("status", from).select("token")) as { token: string }[];
  if (rows.length) await ping(barTopic(slug), orderTopic(rows[0].token));
  return rows.length > 0;
}

export async function updateProduct(slug: string, productId: string, patch: { sold_out?: boolean; stock?: number | null }) {
  const bar = await getBar(slug);
  if (!bar) return false;
  const upd: Record<string, unknown> = {};
  if (typeof patch.sold_out === "boolean") upd.sold_out = patch.sold_out;
  if (patch.stock === null || (typeof patch.stock === "number" && patch.stock >= 0 && patch.stock <= 999)) {
    upd.stock = patch.stock === null ? null : Math.trunc(patch.stock);
    if (typeof patch.stock === "number" && patch.stock > 0 && patch.sold_out === undefined) upd.sold_out = false;
  }
  if (!Object.keys(upd).length) return false;
  must(await db().from("products").update(upd).eq("id", productId).eq("bar_id", bar.id));
  await ping(barTopic(slug));
  return true;
}

export async function dailyClose(slug: string) {
  const bar = await getBar(slug);
  if (!bar) return null;
  const since = businessDayStart();
  const rows = must(await db().from("orders")
    .select("id, total_cents, order_items(qty, unit_cents, vat_rate, name), payments(status, amount_cents, method)")
    .eq("bar_id", bar.id).gte("sent_at", since.toISOString()).not("sent_at", "is", null)
    .neq("status", "cancelled")) as any[];
  const byRate = new Map<number, number>();
  const byMethod = new Map<string, number>();
  const byProduct = new Map<string, number>();
  let total = 0;
  for (const o of rows) {
    total += o.total_cents;
    for (const i of o.order_items) {
      const r = Number(i.vat_rate);
      byRate.set(r, (byRate.get(r) ?? 0) + i.qty * i.unit_cents);
      byProduct.set(i.name, (byProduct.get(i.name) ?? 0) + i.qty);
    }
    for (const p of o.payments) if (p.status === "paid") byMethod.set(p.method ?? "otro", (byMethod.get(p.method ?? "otro") ?? 0) + p.amount_cents);
  }
  const vat = [...byRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate, gross]) => ({ rate, gross, ...vatOf(gross, rate) }));
  return {
    bar: { name: bar.name },
    since: since.toISOString(),
    orders: rows.length,
    total,
    vat,
    methods: [...byMethod.entries()].map(([method, amount]) => ({ method, amount })),
    top: [...byProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, qty]) => ({ name, qty })),
  };
}
