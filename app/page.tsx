import Link from "next/link";

export default function Home() {
  return (
    <main className="app" style={{ justifyContent: "center", padding: 24, gap: 16 }}>
      <h1 style={{ fontSize: "clamp(40px,12vw,64px)" }}>
        Pide. Paga.<br /><span style={{ color: "var(--blue)" }}>Otra ronda.</span>
      </h1>
      <p className="note" style={{ fontSize: 17 }}>
        RONDA: los clientes piden y pagan desde la mesa con un QR y la comanda entra en vivo en la barra.
      </p>
      <div className="stack2" style={{ marginTop: 12 }}>
        <Link className="big pri btnlink" href="/b/la-esquina/7">Probar como cliente · Mesa 7</Link>
        <Link className="big btnlink" href="/bar/la-esquina">Panel del bar</Link>
      </div>
    </main>
  );
}
