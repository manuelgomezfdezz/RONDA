import { createOrder } from "@/lib/orders";
import { body, fail, json } from "@/lib/api";
import { originOf } from "@/lib/origin";
import type { CartLine } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const b = await body<{ bar: string; table: number; lines: CartLine[]; parts: number; name?: string; deviceId: string }>(req);
    const res = await createOrder({ ...b, bar: String(b.bar ?? ""), table: Number(b.table), parts: Number(b.parts) || 1, origin: originOf(req) });
    return json(res);
  } catch (e) { return fail(e); }
}
