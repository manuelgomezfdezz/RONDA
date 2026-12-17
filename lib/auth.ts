import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE = "ronda_bar";

function secret() {
  const pin = process.env.BAR_PIN;
  if (!pin) throw new Error("Falta BAR_PIN");
  return `${pin}:${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}`;
}

const sign = (slug: string) => createHmac("sha256", secret()).update(`bar:${slug}`).digest("hex");

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function checkPin(pin: string) {
  return !!process.env.BAR_PIN && same(pin, process.env.BAR_PIN);
}

export async function login(slug: string) {
  (await cookies()).set(COOKIE, `${slug}.${sign(slug)}`, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30,
  });
}

export async function isBarAuthed(slug: string) {
  const v = (await cookies()).get(COOKIE)?.value;
  if (!v || !process.env.BAR_PIN) return false;
  const i = v.lastIndexOf(".");
  return v.slice(0, i) === slug && same(v.slice(i + 1), sign(slug));
}
