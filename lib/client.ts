"use client";
import { useEffect, useRef } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Identidad anónima del móvil, guardada en el propio navegador. */
export function deviceId(): string {
  let id = localStorage.getItem("ronda_device");
  if (!id) {
    id = crypto.randomUUID().replace(/-/g, "");
    localStorage.setItem("ronda_device", id);
  }
  return id;
}

let sb: SupabaseClient | null | undefined;
function realtime() {
  if (sb !== undefined) return sb;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  return sb;
}

/** Llama a onChange cuando el servidor avisa por Supabase Realtime, y además cada `every` ms por si acaso. */
export function useLive(topic: string | null, onChange: () => void, every = 15000) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    if (!topic) return;
    const fire = () => cb.current();
    const t = setInterval(fire, every);
    const onVis = () => document.visibilityState === "visible" && fire();
    document.addEventListener("visibilitychange", onVis);
    const client = realtime();
    const ch = client?.channel(topic).on("broadcast", { event: "changed" }, fire).subscribe();
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
      if (ch) client?.removeChannel(ch);
    };
  }, [topic, every]);
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers }, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? "Algo ha fallado"), { status: res.status });
  return data as T;
}

/** Rondas de esta noche guardadas en el móvil, para "Repetir RONDA". */
export type SavedLine = { productId: string; qty: number; alcoholId?: string; mixerId?: string };
const lastKey = (bar: string) => `ronda_last_${bar}`;
export function saveLast(bar: string, lines: SavedLine[]) {
  localStorage.setItem(lastKey(bar), JSON.stringify({ at: Date.now(), lines }));
}
export function loadLast(bar: string): SavedLine[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(lastKey(bar)) ?? "null");
    if (!v || Date.now() - v.at > 12 * 3600 * 1000) return null; // solo esta noche
    return v.lines;
  } catch { return null; }
}
