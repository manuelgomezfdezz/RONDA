export const CATEGORIES = ["Bebidas", "Combinados", "Sin alcohol", "Para picar"] as const;
export type Category = (typeof CATEGORIES)[number];

export type Product = {
  id: string;
  category: Category;
  name: string;
  description: string | null;
  price_cents: number;
  vat_rate: number;
  dest: "barra" | "cocina";
  is_combo: boolean;
  stock: number | null;
  sold_out: boolean;
  sort: number;
};

export type ComboOption = { id: string; kind: "alcohol" | "refresco"; name: string; extra_cents: number };

export type Menu = {
  bar: { slug: string; name: string; tables: number };
  products: Product[];
  options: ComboOption[];
};

/** Lo que manda el móvil al pedir. Los precios siempre se recalculan en el servidor. */
export type CartLine = { productId: string; qty: number; alcoholId?: string; mixerId?: string };

export type OrderStatus = "waiting" | "new" | "preparing" | "ready" | "delivered" | "cancelled";

export type OrderItem = { name: string; detail: string | null; qty: number; unit_cents: number; vat_rate: number; dest: string };

export type PublicOrder = {
  token: string;
  number: number;
  bar: { slug: string; name: string };
  table: number;
  name: string | null;
  status: OrderStatus;
  parts: number;
  paid: number;
  total_cents: number;
  shares: number[];
  deadline: string;
  created_at: string;
  items: OrderItem[];
  mine: { paid: boolean; amount_cents: number | null; refunded: boolean; method: string | null; initiator: boolean };
  demo: boolean;
};
