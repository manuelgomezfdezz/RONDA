import { sweep } from "@/lib/orders";
import { fail, json } from "@/lib/api";

// Red de seguridad: cancela y devuelve rondas divididas caducadas aunque nadie abra la app.
export async function GET(req: Request) {
  if (process.env.CRON_SECRET && req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
    return json({ error: "No autorizado" }, 401);
  try { return json({ expired: await sweep() }); } catch (e) { return fail(e); }
}
