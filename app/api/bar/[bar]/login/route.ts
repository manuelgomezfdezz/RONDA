import { checkPin, login } from "@/lib/auth";
import { body, fail, json } from "@/lib/api";
import { getBar } from "@/lib/orders";

export async function POST(req: Request, { params }: { params: Promise<{ bar: string }> }) {
  try {
    const { bar } = await params;
    const { pin } = await body<{ pin: string }>(req);
    if (!process.env.BAR_PIN) return json({ error: "Falta configurar BAR_PIN en el servidor" }, 500);
    await new Promise((r) => setTimeout(r, 400)); // frena intentos a lo bruto
    if (!checkPin(String(pin ?? "")) || !(await getBar(bar))) return json({ error: "PIN incorrecto" }, 401);
    await login(bar);
    return json({ ok: true });
  } catch (e) { return fail(e); }
}
