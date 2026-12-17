/**
 * Avisos en vivo con Supabase Realtime (Broadcast). El servidor solo manda un
 * "algo ha cambiado" sin datos; el panel y el móvil vuelven a pedir los datos a la API.
 * Si falla, no pasa nada: las pantallas también refrescan cada pocos segundos.
 */
export const barTopic = (slug: string) => `ronda-bar-${slug}`;
export const orderTopic = (token: string) => `ronda-order-${token}`;

export async function ping(...topics: string[]) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !topics.length) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      // Las claves nuevas (sb_secret_...) no son JWT: van solo en "apikey". Las antiguas (eyJ...) también en Authorization.
      headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: topics.map((topic) => ({ topic, event: "changed", payload: { at: Date.now() } })),
      }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // sin tiempo real: el polling lo cubre
  }
}
