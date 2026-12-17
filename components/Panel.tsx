"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, useLive } from "@/lib/client";
import { eur } from "@/lib/money";
import type { Product } from "@/lib/types";
import type { PanelOrder } from "@/lib/bar";
import { Qr } from "./Qr";

type Data = { bar: { slug: string; name: string; tables: number }; orders: PanelOrder[]; products: Product[] };
type Close = {
  since: string; orders: number; total: number;
  vat: { rate: number; gross: number; base: number; cuota: number }[];
  methods: { method: string; amount: number }[]; top: { name: string; qty: number }[];
};
const METHOD: Record<string, string> = { apple_pay: "Apple Pay", google_pay: "Google Pay", card: "Tarjeta", bizum: "Bizum", demo: "Simulado" };
const COLS = [["new", "Nuevas", "Empezar", "preparing"], ["preparing", "Preparando", "Lista", "ready"], ["ready", "Listas", "Entregada", "delivered"]] as const;
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });

function beep() {
  try {
    const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.15, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.4);
  } catch {}
}

export function Panel({ slug }: { slug: string }) {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<"comandas" | "agotados" | "cierre" | "mesas">("comandas");
  const [close, setClose] = useState<Close | null>(null);
  const [err, setErr] = useState("");
  const [pin, setPin] = useState("");
  const [copied, setCopied] = useState("");
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const d = await api<Data>(`/api/bar/${slug}/orders`);
      const sent = d.orders.filter((o) => o.status === "new");
      if (seen.current) {
        const nuevos = sent.filter((o) => !seen.current!.has(o.id));
        if (nuevos.length) { beep(); setFresh((f) => new Set([...f, ...nuevos.map((o) => o.id)])); }
      }
      seen.current = new Set([...(seen.current ?? []), ...sent.map((o) => o.id)]);
      setData(d); setAuthed(true); setErr("");
    } catch (e) {
      if ((e as { status?: number }).status === 401) setAuthed(false); else setErr((e as Error).message);
    }
  }, [slug]);
  useEffect(() => { load(); }, [load]);
  useLive(authed ? `ronda-bar-${slug}` : null, load, 10000);

  const loadClose = useCallback(() => { api<Close>(`/api/bar/${slug}/close`).then(setClose, (e) => setErr(e.message)); }, [slug]);
  useEffect(() => { if (tab === "cierre" && authed) loadClose(); }, [tab, authed, loadClose, data]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    try { await api(`/api/bar/${slug}/login`, { method: "POST", body: JSON.stringify({ pin }) }); setPin(""); load(); }
    catch (e) { setErr((e as Error).message); }
  }
  async function advance(o: PanelOrder, to: string) {
    setData((d) => d && { ...d, orders: d.orders.map((x) => (x.id === o.id ? { ...x, status: to } : x)) });
    setFresh((f) => { const n = new Set(f); n.delete(o.id); return n; });
    await api(`/api/bar/${slug}/orders/${o.id}`, { method: "PATCH", body: JSON.stringify({ status: to }) }).catch((e) => setErr(e.message));
    load();
  }
  async function patchProduct(p: Product, patch: { sold_out?: boolean; stock?: number | null }) {
    setData((d) => d && { ...d, products: d.products.map((x) => (x.id === p.id ? { ...x, ...patch } : x)) });
    await api(`/api/bar/${slug}/products/${p.id}`, { method: "PATCH", body: JSON.stringify(patch) }).catch((e) => setErr(e.message));
    load();
  }

  if (authed === false)
    return (
      <form className="login" onSubmit={login}>
        <h1 style={{ fontSize: 34 }}>Panel del bar</h1>
        <p className="note">Entra con el PIN del local.</p>
        <input type="password" inputMode="numeric" autoComplete="current-password" placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
        {err && <p className="err" role="alert">{err}</p>}
        <button className="big pri" disabled={!pin}>Entrar</button>
      </form>
    );
  if (!data) return <main className="panel">{err ? <p className="err">{err}</p> : <div className="spin" />}</main>;

  const inBar = data.orders.filter((o) => o.status !== "waiting");
  const waiting = data.orders.filter((o) => o.status === "waiting");
  const live = inBar.filter((o) => o.status !== "delivered");
  const total = inBar.reduce((s, o) => s + o.total_cents, 0);
  const origin = typeof location !== "undefined" ? location.origin : "";

  return (
    <main className="panel">
      <div className="ptop noprint">
        <div><h1>{data.bar.name}</h1><div className="note">Panel del bar · servicio de hoy · en vivo</div></div>
      </div>
      <div className="kpis noprint">
        <div className="kpi a"><b>{eur(total)}</b><span>Ventas QR hoy</span></div>
        <div className="kpi"><b>{inBar.length}</b><span>Rondas pagadas</span></div>
        <div className="kpi"><b>{eur(inBar.length ? Math.round(total / inBar.length) : 0)}</b><span>Ticket medio</span></div>
        <div className="kpi"><b>{live.length}</b><span>En curso</span></div>
      </div>
      <nav className="ptabs noprint" aria-label="Secciones">
        {([["comandas", "Comandas"], ["agotados", "Agotados"], ["cierre", "Cierre del día"], ["mesas", "QR de mesas"]] as const).map(([k, t]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>
        ))}
      </nav>
      {err && <p className="err noprint" role="alert">{err}</p>}

      {tab === "comandas" && <>
        {waiting.length > 0 && (
          <div className="wait">
            {waiting.map((o) => <div key={o.id}>Mesa {o.table}: ronda dividida esperando pagos ({o.paid}/{o.parts}), caduca a las {hhmm(o.deadline)}. No prepares nada todavía.</div>)}
          </div>
        )}
        <div className="kan">
          {COLS.map(([k, title, action, to]) => {
            const list = live.filter((o) => o.status === k);
            return (
              <section className="col" key={k} aria-label={title}>
                <h2><span>{title}</span><span>{list.length}</span></h2>
                {list.length ? list.map((o) => (
                  <article className={`tk ${fresh.has(o.id) && k === "new" ? "new" : ""}`} key={o.id}>
                    <div className="row"><b>Mesa {o.table}{o.name ? ` · ${o.name}` : ""}</b><span className="note">{hhmm(o.sent_at ?? o.created_at)}</span></div>
                    <ul>{o.items.map((i, n) => <li key={n}>{i.qty} × {i.name}{i.detail ? <small> · {i.detail}</small> : null}</li>)}</ul>
                    <div className="row">
                      <span className="stamp">PAGADO QR</span>
                      <span className="dest">#{o.number} · {[...new Set(o.items.map((i) => i.dest))].join(" + ")} · {eur(o.total_cents)}</span>
                    </div>
                    <div className="act"><button onClick={() => advance(o, to)}>{action}</button></div>
                  </article>
                )) : <p className="note" style={{ margin: 4 }}>Nada por aquí</p>}
              </section>
            );
          })}
        </div>
        <p className="note">Las rondas entran ya cobradas. El ticket fiscal lo sigue emitiendo vuestro TPV.</p>
      </>}

      {tab === "agotados" && (
        <div className="card">
          <h2 style={{ fontSize: 22, marginBottom: 6 }}>Marca lo que se acaba</h2>
          <p className="note" style={{ marginTop: 0 }}>Lo agotado sale en gris en la carta y no se puede pedir. Con límite, la carta enseña "Quedan N" y se agota sola.</p>
          {data.products.map((p) => (
            <div className="srow" key={p.id}>
              <div><b>{p.name}</b> <span className="note">{p.category}</span></div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {p.stock === null ? (
                  <button onClick={() => patchProduct(p, { stock: 10 })}>Poner límite</button>
                ) : (
                  <span className="qty">
                    <button aria-label="Menos" onClick={() => patchProduct(p, { stock: Math.max(0, (p.stock ?? 0) - 1) })}>−</button>
                    <b style={{ minWidth: "4ch" }}>{p.stock}</b>
                    <button aria-label="Más" onClick={() => patchProduct(p, { stock: (p.stock ?? 0) + 1, sold_out: false })}>+</button>
                    <button style={{ width: "auto", padding: "0 12px", fontSize: 14 }} onClick={() => patchProduct(p, { stock: null })}>Sin límite</button>
                  </span>
                )}
                <button className="tog" aria-pressed={p.sold_out} onClick={() => patchProduct(p, { sold_out: !p.sold_out })}>{p.sold_out ? "Agotado" : "Disponible"}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "cierre" && (close ? (() => {
        const txt = [`Cierre ventas QR RONDA · ${data.bar.name}`, `Desde ${new Date(close.since).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })}`, `Rondas: ${close.orders}`,
          ...close.vat.map((v) => `IVA ${v.rate} %: base ${eur(v.base)} · cuota ${eur(v.cuota)} · total ${eur(v.gross)}`), `Total: ${eur(close.total)}`].join("\n");
        const mx = Math.max(1, ...close.methods.map((m) => m.amount));
        return <>
          <div className="card">
            <h2 style={{ fontSize: 24, marginBottom: 6 }}>Teclea {eur(close.total)} en el TPV como ventas QR</h2>
            <p className="note" style={{ marginTop: 0 }}>{close.orders} rondas pagadas por QR desde las 6:00. El ticket fiscal lo sigue emitiendo vuestro TPV.</p>
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead><tr><th>Tipo de IVA</th><th>Base</th><th>Cuota</th><th>Total</th></tr></thead>
                <tbody>{close.vat.map((v) => <tr key={v.rate}><td>{v.rate} %</td><td>{eur(v.base)}</td><td>{eur(v.cuota)}</td><td>{eur(v.gross)}</td></tr>)}</tbody>
                <tfoot><tr><td>Total</td><td>{eur(close.vat.reduce((s, v) => s + v.base, 0))}</td><td>{eur(close.vat.reduce((s, v) => s + v.cuota, 0))}</td><td>{eur(close.total)}</td></tr></tfoot>
              </table>
            </div>
            <button style={{ marginTop: 12, background: "var(--ink)", color: "#000" }} onClick={() => navigator.clipboard?.writeText(txt).then(() => setCopied("Copiado"), () => setCopied("No se pudo copiar"))}>Copiar cierre</button>{" "}
            <span className="note">{copied}</span>
          </div>
          <div className="grid2">
            <div className="card">
              <h2 style={{ fontSize: 18, marginBottom: 8 }}>Por medio de pago</h2>
              {close.methods.length ? close.methods.map((m) => (
                <div key={m.method} style={{ display: "grid", gridTemplateColumns: "7.5em 1fr 6em", gap: 8, alignItems: "center", margin: "8px 0" }}>
                  <span>{METHOD[m.method] ?? m.method}</span><i style={{ display: "block", height: 12, borderRadius: 6, background: "var(--blue)", width: `${(m.amount / mx) * 100}%` }} /><span style={{ textAlign: "right" }}>{eur(m.amount)}</span>
                </div>
              )) : <p className="note">Aún no hay cobros hoy.</p>}
            </div>
            <div className="card">
              <h2 style={{ fontSize: 18, marginBottom: 8 }}>Lo que más sale</h2>
              {close.top.map((t) => <div key={t.name} className="srow" style={{ padding: "6px 0" }}><span>{t.name}</span><b>{t.qty}</b></div>)}
            </div>
          </div>
        </>;
      })() : <div className="spin" />)}

      {tab === "mesas" && <>
        <div className="noprint" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="pri" onClick={() => print()}>Imprimir QR</button>
          <span className="note">Un QR por mesa. Pégalo en la mesa; al escanearlo se abre la carta con su número.</span>
        </div>
        <div className="qrs">
          {Array.from({ length: data.bar.tables }, (_, i) => i + 1).map((n) => {
            const url = `${origin}/b/${data.bar.slug}/${n}`;
            return <figure key={n}><Qr value={url} label={`QR de la mesa ${n}`} /><b>Mesa {n}</b><small>Pide y paga aquí · RONDA</small></figure>;
          })}
        </div>
      </>}
    </main>
  );
}
