-- RONDA · esquema de base de datos para Supabase (Postgres).
-- Pégalo entero en Supabase > SQL Editor y pulsa Run. Se puede ejecutar más de una vez.
-- Todas las tablas tienen RLS activado y sin políticas: solo el servidor (service_role)
-- puede leer y escribir. El navegador nunca toca la base de datos directamente.

create extension if not exists pgcrypto;

create table if not exists bars (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  tables int not null default 20,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  bar_id uuid not null references bars(id) on delete cascade,
  category text not null check (category in ('Bebidas','Combinados','Sin alcohol','Para picar')),
  name text not null,
  description text,
  price_cents int not null check (price_cents >= 0),
  vat_rate numeric(4,2) not null default 10 check (vat_rate in (4, 10, 21)),
  dest text not null default 'barra' check (dest in ('barra','cocina')),
  is_combo boolean not null default false,
  stock int check (stock is null or stock >= 0),   -- null = sin límite
  sold_out boolean not null default false,
  active boolean not null default true,
  sort int not null default 0
);
create index if not exists products_bar on products(bar_id);

-- Opciones de los combinados: alcohol (con suplemento) y refresco.
create table if not exists combo_options (
  id uuid primary key default gen_random_uuid(),
  bar_id uuid not null references bars(id) on delete cascade,
  kind text not null check (kind in ('alcohol','refresco')),
  name text not null,
  extra_cents int not null default 0,
  sort int not null default 0
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  number bigserial,
  token text unique not null default encode(gen_random_bytes(9), 'hex'),
  bar_id uuid not null references bars(id) on delete cascade,
  table_number int not null,
  customer_name text,
  device_id text not null,
  parts int not null default 1 check (parts between 1 and 12),
  total_cents int not null,
  -- waiting: esperando pagos · new/preparing/ready: en barra · delivered · cancelled
  status text not null default 'waiting' check (status in ('waiting','new','preparing','ready','delivered','cancelled')),
  deadline timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists orders_bar_status on orders(bar_id, status);
create index if not exists orders_bar_sent on orders(bar_id, sent_at);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  name text not null,
  detail text,
  qty int not null check (qty > 0),
  unit_cents int not null,
  vat_rate numeric(4,2) not null,
  dest text not null default 'barra'
);
create index if not exists order_items_order on order_items(order_id);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  share int not null,
  amount_cents int not null,
  status text not null default 'pending' check (status in ('pending','paid','refunded')),
  provider text not null default 'stripe' check (provider in ('stripe','demo')),
  stripe_session_id text unique,
  payment_intent text,
  method text,
  email text,
  device_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists payments_order on payments(order_id);

-- Descuenta el stock de lo que lleva una ronda cuando sale a barra.
create or replace function consume_stock(p_order uuid) returns void
language sql security definer set search_path = public as $$
  update products p
     set stock = greatest(0, p.stock - s.q),
         sold_out = p.sold_out or (p.stock - s.q) <= 0
    from (select product_id, sum(qty) q from order_items
           where order_id = p_order and product_id is not null group by product_id) s
   where p.id = s.product_id and p.stock is not null;
$$;
revoke all on function consume_stock(uuid) from public, anon, authenticated;

alter table bars enable row level security;
alter table products enable row level security;
alter table combo_options enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table payments enable row level security;

-- Carta de ejemplo: bar "La Esquina" (slug: la-esquina), 20 mesas.
-- IVA de ejemplo: 21 % alcohol, 10 % el resto. Confírmalo con la gestoría y cámbialo aquí.
do $$
declare b uuid;
begin
  if not exists (select 1 from bars where slug = 'la-esquina') then
    insert into bars (slug, name, tables) values ('la-esquina', 'La Esquina', 20) returning id into b;

    insert into products (bar_id, category, name, description, price_cents, vat_rate, dest, is_combo, stock, sold_out, sort) values
      (b, 'Bebidas', 'Caña', null, 180, 21, 'barra', false, null, false, 1),
      (b, 'Bebidas', 'Doble', null, 260, 21, 'barra', false, null, false, 2),
      (b, 'Bebidas', 'Tercio', null, 280, 21, 'barra', false, null, false, 3),
      (b, 'Bebidas', 'Vermut de grifo', null, 300, 21, 'barra', false, null, false, 4),
      (b, 'Bebidas', 'Copa de tinto', null, 280, 21, 'barra', false, null, false, 5),
      (b, 'Bebidas', 'Tinto de verano', null, 250, 21, 'barra', false, null, false, 6),
      (b, 'Combinados', 'Combinado', 'Elige alcohol y refresco', 700, 21, 'barra', true, null, false, 1),
      (b, 'Combinados', 'Chupito', null, 250, 21, 'barra', false, null, false, 2),
      (b, 'Sin alcohol', 'Refresco', null, 220, 10, 'barra', false, null, false, 1),
      (b, 'Sin alcohol', 'Cerveza 0,0', null, 250, 10, 'barra', false, null, false, 2),
      (b, 'Sin alcohol', 'Agua 50 cl', null, 150, 10, 'barra', false, null, false, 3),
      (b, 'Para picar', 'Patatas bravas', null, 550, 10, 'cocina', false, null, false, 1),
      (b, 'Para picar', 'Croquetas (6)', null, 700, 10, 'cocina', false, null, false, 2),
      (b, 'Para picar', 'Oreja a la plancha', null, 650, 10, 'cocina', false, 3, false, 3),
      (b, 'Para picar', 'Aceitunas', null, 200, 10, 'barra', false, null, false, 4);

    insert into combo_options (bar_id, kind, name, extra_cents, sort) values
      (b, 'alcohol', 'Ginebra', 0, 1), (b, 'alcohol', 'Ron', 0, 2), (b, 'alcohol', 'Whisky', 0, 3),
      (b, 'alcohol', 'Vodka', 0, 4), (b, 'alcohol', 'Ginebra premium', 200, 5),
      (b, 'refresco', 'Tónica', 0, 1), (b, 'refresco', 'Cola', 0, 2), (b, 'refresco', 'Limón', 0, 3),
      (b, 'refresco', 'Naranja', 0, 4), (b, 'refresco', 'Ginger ale', 0, 5);
  end if;
end $$;

-- Permisos explícitos para el servidor (por si el proyecto no los da por defecto).
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function consume_stock(uuid) to service_role;
