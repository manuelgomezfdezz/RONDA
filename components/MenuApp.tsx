"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, deviceId, loadLast, saveLast, useLive, type SavedLine } from "@/lib/client";
import { eur, MIN_SHARE_CENTS, splitShares } from "@/lib/money";
import { CATEGORIES, type Menu, type Product } from "@/lib/types";

type Line = SavedLine & { key: string; label: string; unit: number };

export function MenuApp({ bar, table }: { bar: string; table: number }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [err, setErr] = useState("");
  const [cat, setCat] = useState<string>(CATEGORIES[0]);
  const [cart, setCart] = useState<Line[]>([]);
  const [scr, setScr] = useState<"menu" | "cart" | "paying">("menu");
  const [split, setSplit] = useState(1);
  const [name, setName] = useState("");
  const [sheet, setSheet] = useState<{ p: Product; a?: string; m?: string } | null>(null);
  const [last, setLast] = useState<SavedLine[] | null>(null);

  const load = useCallback(() => {
    api<Menu>(`/api/menu?bar=${encodeURIComponent(bar)}`).then(setMenu, (e) => setErr(e.message));
  }, [bar]);
  useEffect(load, [load]);
  useLive(`ronda-bar-${bar}`, load, 30000);
  useEffect(() => {
    setLast(loadLast(bar));
    setName(localStorage.getItem("ronda_name") ?? "");
  }, [bar]);

  const byId = useMemo(() => new Map(menu?.products.map((p) => [p.id, p])), [menu]);
  const opts = useMemo(() => new Map(menu?.options.map((o) => [o.id, o])), [menu]);
  const qOf = (id: string) => cart.filter((l) => l.productId === id).reduce((s, l) => s + l.qty, 0);
  const out = (p: Product) => p.sold_out || p.stock === 0;
  const left = (p: Product) => (p.stock === null ? Infinity : p.stock - qOf(p.id));
  const count = cart.reduce((s, l) => s + l.qty, 0);
  const total = cart.reduce((s, l) => s + l.qty * l.unit, 0);

  /** Convierte una línea guardada en línea de carrito con el precio actual (o null si ya no se puede pedir). */
  const toLine = (s: SavedLine): Line | null => {
    const p = byId.get(s.productId);
    if (!p || out(p)) return null;
    let unit = p.price_cents, label = p.name;
    if (p.is_combo) {
      const a = s.alcoholId ? opts.get(s.alcoholId) : undefined, m = s.mixerId ? opts.get(s.mixerId) : undefined;
      if (!a || !m) return null;
      unit += a.extra_cents;
      label = `${a.name} + ${m.name}`;
    }
    return { ...s, key: [s.productId, s.alcoholId, s.mixerId].filter(Boolean).join("|"), label, unit };
  };

  function add(s: SavedLine) {
    const p = byId.get(s.productId);
    if (!p || left(p) <= 0) return;
    const l = toLine({ ...s, qty: 1 });
    if (!l) return;
    setCart((c) => {
      const e = c.find((x) => x.key === l.key);
      return e ? c.map((x) => (x === e ? { ...x, qty: x.qty + 1 } : x)) : [...c, l];
    });
  }
  function dec(key: string) {
    setCart((c) => {
      const next = c.map((x) => (x.key === key ? { ...x, qty: x.qty - 1 } : x)).filter((x) => x.qty > 0);
      if (!next.length) setScr("menu");
      return next;
    });
  }
  function repeat() {
    if (!last) return;
    const lines = last.map(toLine).filter((l): l is Line => !!l);
    if (!lines.length) return setErr("Lo de tu última ronda está agotado");
    setErr(lines.length < last.length ? "Algo de tu última ronda está agotado y lo hemos quitado" : "");
    setCart(lines);
    setSplit(1);
    setScr("cart");
  }
  // Viene de "Repetir RONDA" en la pantalla de pagado
  useEffect(() => {
    if (menu && last && new URLSearchParams(location.search).get("repeat") === "1") {
      history.replaceState(null, "", location.pathname);
      repeat();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, last]);

  async function pay() {
    setErr("");
    setScr("paying");
    localStorage.setItem("ronda_name", name);
    const lines: SavedLine[] = cart.map(({ productId, qty, alcoholId, mixerId }) => ({ productId, qty, alcoholId, mixerId }));
    try {
      const r = await api<{ token: string; payUrl: string }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({ bar, table, lines, parts: split, name, deviceId: deviceId() }),
      });
      saveLast(bar, lines);
      location.href = r.payUrl;
    } catch (e) {
      setErr((e as Error).message);
      setScr("cart");
      load();
    }
  }

  if (!menu)
    return <main className="app"><div className="ph-b">{err ? <p className="err">{err}</p> : <div className="spin" aria-label="Cargando" />}</div></main>;

  const shares = splitShares(total, split);
  const tooSmall = Math.min(...shares) < MIN_SHARE_CENTS;
  const head = (
    <header className="ph-h"><b>{menu.bar.name}</b><span className="pill">Mesa {table}</span></header>
  );

  if (scr === "paying")
    return <main className="app">{head}<div className="ph-b"><div className="spin" /><p className="center">Abriendo el pago…</p></div></main>;

  if (scr === "cart")
    return (
      <main className="app">
        {head}
        <div className="ph-b">
          <button onClick={() => setScr("menu")} style={{ minHeight: 36, marginBottom: 6 }}>← Carta</button>
          <h1 className="ttl">Tu ronda</h1>
          {err && <p className="err" role="alert">{err}</p>}
          {cart.map((l) => {
            const p = byId.get(l.productId)!;
            return (
              <div className="item" key={l.key}>
                <div><div className="nm">{p.is_combo ? l.label : p.name}</div><small>{eur(l.unit * l.qty)}</small></div>
                <div className="qty">
                  <button onClick={() => dec(l.key)} aria-label={`Quitar ${l.label}`}>−</button><b>{l.qty}</b>
                  <button className="add" onClick={() => add(l)} disabled={left(p) <= 0} aria-label={`Añadir ${l.label}`}>+</button>
                </div>
              </div>
            );
          })}
          <div className="box">
            <div className="split">
              <button onClick={() => setSplit((s) => Math.max(1, s - 1))} disabled={split <= 1} aria-label="Menos personas">−</button>
              <div className="center"><div className="n">{split}</div><div className="note">{split === 1 ? "pago yo" : "pagamos a partes iguales"}</div></div>
              <button onClick={() => setSplit((s) => Math.min(12, s + 1))} aria-label="Más personas">+</button>
            </div>
          </div>
          <div className="sum">
            <span className="note">{split > 1 ? `Total ${eur(total)} · tu parte` : "Total"}</span><b>{eur(shares[0])}</b>
          </div>
          {split > 1 && <p className="note" style={{ marginTop: -6 }}>Pagas tu parte y compartes un enlace. Tenéis 10 minutos; si no pagan todos, se devuelve el dinero.</p>}
          {tooSmall && <p className="err">Cada parte tiene que ser de al menos 0,50 €</p>}
          <input placeholder="Tu nombre para la barra (opcional)" autoComplete="given-name" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="ph-f">
          <button className="big wht" onClick={pay} disabled={tooSmall || !count}>
            <span className="bar2"><span>Pagar</span><span>{eur(shares[0])}</span></span>
          </button>
          <p className="note center" style={{ margin: "8px 0 0" }}>Apple Pay, Google Pay, tarjeta o Bizum</p>
        </div>
      </main>
    );

  const cats = CATEGORIES.filter((c) => menu.products.some((p) => p.category === c));
  const alc = menu.options.filter((o) => o.kind === "alcohol"), mix = menu.options.filter((o) => o.kind === "refresco");
  return (
    <main className="app">
      {head}
      <div className="ph-b">
        <h1 className="ttl">¿Qué os pongo?</h1>
        {err && <p className="err" role="alert">{err}</p>}
        <nav className="chips" aria-label="Categorías">
          {cats.map((c) => <button key={c} aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}
        </nav>
        {menu.products.filter((p) => p.category === cat).map((p) => {
          const q = qOf(p.id), o = out(p);
          return (
            <div className={`item ${o ? "off" : ""}`} key={p.id}>
              <div>
                <div className="nm">{p.name}{o ? <span className="tag out">Agotado</span> : p.stock !== null && p.stock <= 5 ? <span className="tag low">Quedan {p.stock}</span> : null}</div>
                <small>{p.description ? `${p.description} · desde ` : ""}{eur(p.price_cents)}</small>
              </div>
              <div className="qty">
                {q > 0 && !p.is_combo && <><button onClick={() => dec([...cart].reverse().find((l) => l.productId === p.id)!.key)} aria-label={`Quitar ${p.name}`}>−</button></>}
                {q > 0 && <b>{q}</b>}
                <button className="add" disabled={o || left(p) <= 0} aria-label={`Añadir ${p.name}`}
                  onClick={() => (p.is_combo ? setSheet({ p }) : add({ productId: p.id, qty: 1 }))}>+</button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="ph-f">
        {count > 0 ? (
          <button className="big pri" onClick={() => { setErr(""); setScr("cart"); }}>
            <span className="bar2"><span>Ver ronda · {count}</span><span>{eur(total)}</span></span>
          </button>
        ) : last ? (
          <button className="big wht" onClick={repeat}>↻ Repetir RONDA</button>
        ) : null}
      </div>
      {sheet && (
        <div className="sheet" onClick={(e) => e.target === e.currentTarget && setSheet(null)}>
          <div role="dialog" aria-label="Elige tu combinado">
            <h2 style={{ fontSize: 28, marginBottom: 12 }}>Tu combinado</h2>
            <div className="note">Alcohol</div>
            <div className="opts">{alc.map((a) => <button key={a.id} aria-pressed={sheet.a === a.id} onClick={() => setSheet({ ...sheet, a: a.id })}>{a.name}{a.extra_cents ? ` +${eur(a.extra_cents)}` : ""}</button>)}</div>
            <div className="note">Refresco</div>
            <div className="opts">{mix.map((m) => <button key={m.id} aria-pressed={sheet.m === m.id} onClick={() => setSheet({ ...sheet, m: m.id })}>{m.name}</button>)}</div>
            <button className="big pri" disabled={!sheet.a || !sheet.m}
              onClick={() => { add({ productId: sheet.p.id, qty: 1, alcoholId: sheet.a, mixerId: sheet.m }); setSheet(null); }}>
              {sheet.a && sheet.m ? `Añadir ${opts.get(sheet.a)!.name} + ${opts.get(sheet.m)!.name} · ${eur(sheet.p.price_cents + opts.get(sheet.a)!.extra_cents)}` : "Elige alcohol y refresco"}
            </button>
            <button className="big ghost" style={{ marginTop: 8 }} onClick={() => setSheet(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </main>
  );
}
