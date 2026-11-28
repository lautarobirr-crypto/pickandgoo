import Link from "next/link";

export const dynamic = "force-dynamic";

export default function AccesoPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "linear-gradient(135deg, #071a36, #102b52)",
        color: "#ffffff",
        padding: "40px 20px",
        fontFamily: '"Plus Jakarta Sans", Inter, Arial, sans-serif',
      }}
    >
      <div style={{ maxWidth: 680, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 28 }}>
          <div style={{ width: 64, height: 64, background: "#ffffff", borderRadius: 14, border: "2px solid #d6ad48", display: "grid", placeItems: "center", padding: 6 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/pickandgo-logo.png" alt="Logo PickandGo" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </div>
          <div>
            <div style={{ fontFamily: '"Oswald", "Arial Narrow", sans-serif', fontSize: 30, letterSpacing: ".08em", fontWeight: 700 }}>PICKANDGO</div>
            <div style={{ color: "#aebdd2", fontSize: 11, letterSpacing: ".16em" }}>RUGBY · TABLAS · CLUBES · COMUNIDAD</div>
          </div>
        </div>

        <h1 style={{ fontFamily: '"Oswald", "Arial Narrow", sans-serif', fontSize: 40, lineHeight: 1.05, margin: "0 0 12px", textTransform: "uppercase" }}>
          Cómo acceder a la página
        </h1>
        <p style={{ color: "#d7e1ee", lineHeight: 1.6, marginBottom: 24 }}>
          Si el link no abre, seguí estos pasos. La app funciona en cualquier navegador (Chrome, Safari, Firefox) desde PC o celular.
        </p>

        <section style={card}>
          <h2 style={h2}>1. Abrir la página principal</h2>
          <p style={p}>
            Tocá el botón de abajo. Si el navegador muestra un aviso de “sitio no seguro” o “403”, probá abrirlo en una pestaña nueva (no dentro de otra app como Instagram o WhatsApp), o copiá el link y pegalo directamente en Chrome o Safari.
          </p>
          <Link href="/" style={btnGold}>Abrir PickandGo</Link>
        </section>

        <section style={card}>
          <h2 style={h2}>2. Instalar como aplicación en el teléfono</h2>
          <p style={p}>
            <strong>Android (Chrome):</strong> menú ⋮ → “Instalar aplicación” o “Agregar a pantalla de inicio”.<br />
            <strong>iPhone (Safari):</strong> botón Compartir → “Agregar a inicio”.<br />
            Queda como una app con el logo de PickandGo, a pantalla completa y con actualización en vivo.
          </p>
        </section>

        <section style={card}>
          <h2 style={h2}>3. Link permanente y gratis (Netlify)</h2>
          <p style={p}>
            El proyecto está listo para publicarse gratis en <strong>Netlify</strong> con base de datos PostgreSQL gratuita en <strong>Neon</strong>, obteniendo un link fijo como <strong>pickandgosantafe.netlify.app</strong> o tu dominio propio. Los pasos completos están en el archivo <code style={code}>DESPLIEGUE.md</code> del proyecto: crear la base en Neon, subir la carpeta a GitHub, importarla en app.netlify.com y cargar <code style={code}>DATABASE_URL</code>, <code style={code}>ADMIN_PASSWORD</code>, <code style={code}>SESSION_SECRET</code> y <code style={code}>ADMIN_ALLOWED_EMAIL</code>.
          </p>
          <p style={{ ...p, color: "#d6ad48", fontWeight: 700 }}>
            Podés descargar un respaldo completo de tus datos en cualquier momento desde Administración → Respaldo, o directamente en <code style={code}>/api/export?format=zip</code>.
          </p>
        </section>

        <section style={card}>
          <h2 style={h2}>4. Acceso privado (administración)</h2>
          <p style={p}>
            En la página principal tocá <strong>“Acceso privado”</strong>, ingresá tu cuenta de Gmail autorizada y la clave de verificación. La sesión queda guardada 30 días en ese dispositivo.
          </p>
        </section>

        <p style={{ color: "#8fa2bd", fontSize: 12, marginTop: 28, textAlign: "center" }}>
          PICKANDGO · Una comunidad que vive el deporte. · @pickandgosantafe
        </p>
      </div>
    </main>
  );
}

const card: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(214,173,72,0.35)",
  borderRadius: 14,
  padding: "18px 20px",
  marginBottom: 14,
};
const h2: React.CSSProperties = {
  fontFamily: '"Oswald", "Arial Narrow", sans-serif',
  fontSize: 20,
  margin: "0 0 8px",
  color: "#d6ad48",
  textTransform: "uppercase",
  letterSpacing: ".04em",
};
const p: React.CSSProperties = { color: "#e8edf5", lineHeight: 1.65, margin: "0 0 10px", fontSize: 14 };
const code: React.CSSProperties = { background: "rgba(0,0,0,0.3)", padding: "2px 6px", borderRadius: 6, fontSize: 12 };
const btnGold: React.CSSProperties = {
  display: "inline-block",
  background: "#d6ad48",
  color: "#071a36",
  padding: "12px 22px",
  borderRadius: 10,
  fontWeight: 800,
  textDecoration: "none",
  marginTop: 6,
};
