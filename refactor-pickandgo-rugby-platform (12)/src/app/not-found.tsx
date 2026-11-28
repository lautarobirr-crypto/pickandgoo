import Link from "next/link";

export const dynamic = "force-dynamic";

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        background: "linear-gradient(135deg, #071a36, #102b52)",
        color: "#ffffff",
        padding: "32px",
        textAlign: "center",
      }}
    >
      <div style={{ maxWidth: 480 }}>
        <p style={{ color: "#d6ad48", fontSize: 12, fontWeight: 800, letterSpacing: "0.2em", margin: 0 }}>ERROR 404</p>
        <h1 style={{ fontFamily: '"Oswald", "Arial Narrow", sans-serif', fontSize: 52, lineHeight: 1.05, margin: "14px 0" }}>
          Esta pelota salió de escena.
        </h1>
        <p style={{ color: "#d7e1ee", lineHeight: 1.6 }}>
          La página que buscás no existe o fue movida. Volvé a las tablas para seguir viviendo el rugby regional.
        </p>
        <Link
          href="/"
          style={{
            display: "inline-block",
            marginTop: 22,
            background: "#d6ad48",
            color: "#071a36",
            padding: "12px 22px",
            borderRadius: 10,
            fontWeight: 800,
            textDecoration: "none",
          }}
        >
          Volver a PickandGo
        </Link>
      </div>
    </main>
  );
}
