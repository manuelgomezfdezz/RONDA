import { NextResponse } from "next/server";
import { UserError } from "./orders";

export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export function fail(e: unknown) {
  if (e instanceof UserError) return json({ error: e.message }, 400);
  console.error(e);
  return json({ error: "Algo ha fallado. Inténtalo otra vez." }, 500);
}

export async function body<T>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { throw new UserError("Petición no válida"); }
}
