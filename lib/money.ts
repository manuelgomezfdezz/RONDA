export const eur = (cents: number) =>
  (cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });

/** Reparte un total en partes iguales. La primera parte se queda con los céntimos sobrantes. */
export function splitShares(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, i) => (i === 0 ? total - base * (parts - 1) : base));
}

/** Base imponible y cuota de IVA de un importe con IVA incluido. */
export function vatOf(gross: number, rate: number) {
  const base = Math.round(gross / (1 + rate / 100));
  return { base, cuota: gross - base };
}

export const MIN_SHARE_CENTS = 50; // mínimo de Stripe (y de Bizum) por pago
export const SPLIT_WINDOW_MS = 10 * 60 * 1000;
export const SINGLE_WINDOW_MS = 30 * 60 * 1000;
