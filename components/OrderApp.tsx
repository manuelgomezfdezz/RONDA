"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, deviceId, useLive } from "@/lib/client";
import { eur, vatOf } from "@/lib/money";
import type { PublicOrder } from "@/lib/types";
import { Qr } from "./Qr";

const METHOD: Record<string, string> = {
  apple_pay: "Apple Pay", google_pay: "Google Pay", card: "Tarjeta", bizum: "Bizum", demo: "Pago simulado", link: "Link",
};
const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function OrderApp({ token }: { token: string }) {
  const [o, setO] = useState<PublicOrder | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [receipt, setReceipt] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    api<PublicOrder>(`/api/orders/${token}?device=${deviceId()}`).then((x) => { setO(x); setErr(""); }, (e) => setErr(e.message));
  }, [token]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const paid = q.get("paid"), d = q.get("demo");
    if (d) setDemo(d);
    if (paid) {
      setConfirming(true);
      history.replaceState(null, "", location.pathname);
      api("/api/pay/confirm", { method: "POST", body: JSON.stringify({ sessionId: paid }) })
        .catch(() => {}).finally(() => { setConfirming(false); load(); });
    } else load();
  }, [load]);

  useLive(`ronda-order-${token}`, load, o?.status === "waiting" ? 4000 : 20000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  // Al llegar a 0, pedimos el estado: el servidor cancela y devuelve.
  const left = o ? new Date(o.deadline).getTime() - now : 0;
  useEffect(() => { if (o?.status === "waiting" && left <= 0) load(); }, [o?.status, left <= 0, load]); // eslint-disable-line react-hooks/exhaustive-deps

  async function payDemo() {
    if (!demo) return;
    setBusy(true);
    try {
      await api("/api/pay/demo", { method: "POST", body: JSON.stringify({ paymentId: demo }) });
      setDemo(null);
      history.replaceState(null, "", location.pathname);
      load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function payMine() {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ payUrl: string }>(`/api/orders/${token}/pay`, { method: "POST", body: JSON.stringify({ deviceId: deviceId() }) });
      if (r.payUrl.includes("?demo=")) { setDemo(new URL(r.payUrl).searchParams.get("demo")); setBusy(false); }
      else location.href = r.payUrl;
    } catch (e) { setErr((e as Error).message); setBusy(false); load(); }
  }

  if (!o || confirming)
    return <main className="app"><div className="ph-b">{err && !confirming ? <p className="err">{err}</p> : <><div className="spin" /><p className="center">{confirming ? "Confirmando el pago…" : ""}</p></>}</div></main>;

  const head = <header className="ph-h"><b>{o.bar.name}</b><span className="pill">Mesa {o.table}</span></header>;
  const menuUrl = `/b/${o.bar.slug}/${o.table}`;
  const shareUrl = typeof location !== "undefined" ? `${location.origin}/r/${o.token}` : "";
  const myShare = o.mine.amount_cents ?? o.shares[o.parts > 1 ? 1 : 0];
  const items = (
    <ul className="lines">
      {o.items.map((i, n) => <li key={n}><span>{i.qty} × {i.detail ? `${i.name} · ${i.detail}` : i.name}</span><span>{eur(i.qty * i.unit_cents)}</span></li>)}
      <li><b>Total{o.parts > 1 ? ` · ${o.parts} partes` : ""}</b><b>{eur(o.total_cents)}</b></li>
    </ul>
  );

  // Pago simulado (solo cuando no hay Stripe configurado)
  if (demo && o.status === "waiting")
    return (
      <main className="app">{head}
        <div className="ph-b">
          <h1 className="ttl">Pagar {eur(o.mine.amount_cents ?? myShare)}</h1>
          <p className="note">Modo prueba sin Stripe: no se cobra nada.</p>
          {items}
          {err && <p className="err">{err}</p>}
        </div>
        <div className="ph-f stack2">
          <button className="big wht" disabled={busy} onClick={payDemo}>Pagar (simulado)</button>
          <button className="big ghost" onClick={() => { setDemo(null); history.replaceState(null, "", location.pathname); }}>Cancelar</button>
        </div>
      </main>
    );

  if (o.status === "waiting") {
    const urgent = left < 120000;
    if (o.mine.paid)
      return (
        <main className="app">{head}
          <div className="ph-b">
            <h1 className="ttl" style={{ marginBottom: 6 }}>Faltan {o.parts - o.paid} por pagar</h1>
            <p className="note" style={{ margin: "0 0 10px" }}>Tu parte está pagada. La ronda sale a barra cuando paguen todos.</p>
            <div className={`timer ${urgent ? "urg" : ""}`} role="timer">{fmt(left)}</div>
            <div className="dots" aria-label={`${o.paid} de ${o.parts} pagados`}>
              {Array.from({ length: o.parts }, (_, i) => <span key={i} className={i < o.paid ? "p" : ""}>{i < o.paid ? "✓" : i + 1}</span>)}
            </div>
            <div className="qr"><Qr value={shareUrl} label="Código QR para pagar una parte" /></div>
            <p className="note center" style={{ margin: 0 }}>Que lo escaneen o abran el enlace. Cada parte: {eur(o.shares[1] ?? o.shares[0])}</p>
          </div>
          <div className="ph-f stack2">
            <a className="big pri btnlink" href={`https://wa.me/?text=${encodeURIComponent(`Paga tu parte de la ronda (${eur(o.shares[1] ?? o.shares[0])}): ${shareUrl}`)}`} target="_blank" rel="noopener">Enviar por WhatsApp</a>
            <button className="big" onClick={() => navigator.clipboard?.writeText(shareUrl).then(() => setCopied(true))}>{copied ? "Enlace copiado" : "Copiar enlace"}</button>
          </div>
        </main>
      );
    return (
      <main className="app">{head}
        <div className="ph-b">
          <h1 className="ttl" style={{ marginBottom: 6 }}>{o.mine.initiator ? "Termina tu pago" : o.name ? `${o.name} te invita a pagar` : "Paga tu parte"}</h1>
          <p className="note" style={{ margin: "0 0 14px" }}>Ronda a partes iguales. Sale a barra cuando paguen todos.</p>
          <div className={`timer ${urgent ? "urg" : ""}`} role="timer">{fmt(left)}</div>
          <div className="dots">{Array.from({ length: o.parts }, (_, i) => <span key={i} className={i < o.paid ? "p" : ""}>{i < o.paid ? "✓" : i + 1}</span>)}</div>
          <div style={{ marginTop: 14 }}>{items}</div>
          {err && <p className="err">{err}</p>}
        </div>
        <div className="ph-f">
          <button className="big wht" disabled={busy} onClick={payMine}><span className="bar2"><span>Pagar mi parte</span><span>{eur(myShare)}</span></span></button>
          <p className="note center" style={{ margin: "8px 0 0" }}>Apple Pay, Google Pay, tarjeta o Bizum</p>
        </div>
      </main>
    );
  }

  if (o.status === "cancelled")
    return (
      <main className="app">{head}
        <div className="ph-b center">
          <div className="okc bad">✕</div>
          <h1 className="ttl">Ronda cancelada</h1>
          <p>{o.mine.paid ? `No pagaron todos a tiempo. Te devolvemos tus ${eur(o.mine.amount_cents ?? 0)} y no ha salido nada a barra.` : "Esta ronda ha caducado y no ha salido a barra."}</p>
          <p className="note">La devolución puede tardar unos días en verse en tu banco.</p>
        </div>
        <div className="ph-f"><Link className="big pri btnlink" href={menuUrl}>Volver a la carta</Link></div>
      </main>
    );

  // Ya en barra
  if (!o.mine.paid && !o.mine.initiator)
    return (
      <main className="app">{head}
        <div className="ph-b center"><div className="okc">✓</div><h1 className="ttl">Ronda pagada</h1><p>Esta ronda ya está pagada por todos.</p></div>
        <div className="ph-f"><Link className="big pri btnlink" href={menuUrl}>Ver la carta</Link></div>
      </main>
    );

  const amount = o.mine.amount_cents ?? 0;
  if (receipt) {
    const groups = new Map<number, number>();
    for (const i of o.items) groups.set(i.vat_rate, (groups.get(i.vat_rate) ?? 0) + i.qty * i.unit_cents);
    const vatLines = [...groups.entries()].map(([rate, gross]) => {
      const part = Math.round((gross * amount) / o.total_cents);
      const v = vatOf(part, rate);
      return `Base ${eur(v.base)} + IVA ${rate} % ${eur(v.cuota)}`;
    });
    const t = new Date(o.created_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
    return (
      <main className="app">{head}
        <div className="ph-b">
          <button onClick={() => setReceipt(false)} style={{ minHeight: 36, marginBottom: 8 }}>← Volver</button>
          <div className="rcpt">{`RECIBO DE PAGO
${o.bar.name} · Mesa ${o.table}
#${o.number} · ${t}${o.name ? " · " + o.name : ""}
──────────────────────────
${o.items.map((i) => `${i.qty} x ${i.detail ? `${i.name} · ${i.detail}` : i.name}  ${eur(i.qty * i.unit_cents)}`).join("\n")}
──────────────────────────
Total ronda   ${eur(o.total_cents)}
${o.parts > 1 ? `Tu parte      ${eur(amount)}\n` : ""}${METHOD[o.mine.method ?? ""] ?? o.mine.method ?? ""}
${vatLines.join("\n")}

Justificante de pago, no es
factura ni ticket fiscal. El
ticket lo emite el TPV del bar.`}</div>
          <p className="note">{o.demo ? "En modo prueba no se envían correos." : "Si pusiste tu correo al pagar, te llega también el recibo de Stripe."}</p>
        </div>
      </main>
    );
  }

  const label = o.status === "new" ? "Recibido en barra" : o.status === "preparing" ? "Preparando tu ronda" : "¡Salud!";
  return (
    <main className="app">{head}
      <div className="ph-b">
        <div className="okc">✓</div>
        <h1 className="ttl center" style={{ marginBottom: 4 }}>Pagado</h1>
        <p className="note center" style={{ margin: 0 }}>
          #{o.number}{o.mine.method ? ` · ${METHOD[o.mine.method] ?? o.mine.method}` : ""}{amount ? ` · ${eur(amount)}` : ""}{o.parts > 1 ? ` · ${o.parts} partes` : ""}
        </p>
        <p className="center" style={{ fontWeight: 700, fontSize: 20, margin: "18px 0 18px" }}>{label}</p>
        {items}
      </div>
      <div className="ph-f stack2">
        {o.mine.initiator && <Link className="big wht btnlink" href={`${menuUrl}?repeat=1`}>↻ Repetir RONDA</Link>}
        <div className="seg">
          <Link className="btnlink" href={menuUrl}>Pedir otra cosa</Link>
          <button onClick={() => setReceipt(true)}>Recibo</button>
        </div>
      </div>
    </main>
  );
}
