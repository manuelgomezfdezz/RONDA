# RONDA

Pide. Paga. Otra ronda. Complemento al TPV de bares: el cliente escanea el QR de su mesa, pide y paga desde el móvil (sin registro) y la comanda entra en vivo en la pantalla del bar, ya cobrada.

Stack: Next.js 16 · Supabase (Postgres + Realtime) · Stripe Checkout (modo prueba) · Vercel.

## Qué hay

| Ruta | Qué es |
|---|---|
| `/b/<bar>/<mesa>` | Carta de la mesa (lo que abre el QR). Combinados con alcohol + refresco, agotados y "Quedan N", pago por persona o a partes iguales, "Repetir RONDA". |
| `/r/<token>` | Estado de la ronda: pagado y en barra, o pago dividido con cuenta atrás de 10 min, QR y enlace por WhatsApp. Quien abre el enlace paga su parte. Recibo de pago (no fiscal). |
| `/bar/<bar>` | Panel del bar con PIN: comandas en vivo (Nuevas / Preparando / Listas), sello PAGADO QR, agotados y límites de stock, cierre del día con desglose de IVA, QR imprimibles de todas las mesas. |

Reglas de negocio:
- Se paga antes de pedir y sin propina. La comanda solo sale a barra cuando están pagadas todas las partes.
- Pago dividido: la primera parte (con los céntimos sobrantes) la paga quien pide. Si en 10 minutos no han pagado todos, la ronda se cancela y se devuelve lo pagado automáticamente (también si alguien paga tarde).
- Mínimo 0,50 € por parte (límite de Stripe y Bizum).
- Cliente anónimo: un identificador aleatorio guardado en su móvil.
- El recibo es un justificante de pago, no ticket ni factura: el ticket fiscal lo sigue emitiendo el TPV del bar. El cierre del día dice qué total teclear en el TPV, desglosado por IVA.
- Sin Stripe configurado, la app usa un **pago simulado** para poder probarla.

## Puesta en marcha

### 1. Supabase
1. Crea un proyecto en [supabase.com](https://supabase.com) (región Europa).
2. SQL Editor → pega `supabase/schema.sql` → Run. Crea las tablas y el bar de ejemplo **La Esquina** (`la-esquina`, 20 mesas).
3. Project Settings → API: copia la **Project URL**, la clave **anon / publishable** y la **service_role / secret**.

### 2. Stripe (modo prueba)
1. Activa el modo de prueba.
2. Settings → Payment methods: activa tarjetas, Apple Pay, Google Pay y Bizum (si te aparece).
3. Developers → API keys: copia la **Secret key** (`sk_test_...`).

### 3. Vercel
1. Add New → Project → importa este repositorio.
2. Environment Variables (ver `.env.example`):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `STRIPE_SECRET_KEY`
   - `BAR_PIN` (el PIN del panel del bar)
3. Deploy.
4. En Stripe → Developers → Webhooks → Add endpoint: `https://TU-APP.vercel.app/api/stripe/webhook`, eventos `checkout.session.completed` y `checkout.session.async_payment_succeeded`. Copia el **Signing secret** a `STRIPE_WEBHOOK_SECRET` en Vercel y vuelve a desplegar.

Prueba: abre `https://TU-APP.vercel.app/b/la-esquina/7` en el móvil y `https://TU-APP.vercel.app/bar/la-esquina` en otra pantalla. Tarjeta de prueba de Stripe: `4242 4242 4242 4242`, cualquier fecha futura y CVC.

### Desarrollo local
```bash
npm install
cp .env.example .env.local   # rellénalo
npm run dev
```

## Cambiar la carta
De momento se edita en Supabase (Table Editor → `products` y `combo_options`). Para dar de alta otro bar, inserta una fila en `bars` con su `slug` y número de mesas. Desde el panel se gestionan agotados y límites de stock.

## Pendiente (siguientes fases)
- Impresión térmica de comandas (ESC/POS).
- Editor de carta en el panel y varios locales por usuario.
- Payment Element integrado (pagar sin salir de la web) en lugar de Stripe Checkout.
- IVA: el ejemplo usa 21 % alcohol y 10 % el resto. En hostelería el servicio de bebidas suele ir al 10 % también; confirmadlo con la gestoría y ajustad `vat_rate`.
