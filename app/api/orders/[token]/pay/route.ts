import { payShare } from "@/lib/orders";
import { body, fail, json } from "@/lib/api";
import { originOf } from "@/lib/origin";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const { deviceId } = await body<{ deviceId: string }>(req);
    return json({ payUrl: await payShare(token, String(deviceId ?? ""), originOf(req)) });
  } catch (e) { return fail(e); }
}
