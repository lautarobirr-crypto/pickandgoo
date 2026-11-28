import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/oswald/400.css";
import "@fontsource/oswald/500.css";
import "@fontsource/oswald/600.css";
import "@fontsource/oswald/700.css";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "PICKANDGO · Rugby, tablas, clubes y comunidad",
  description: "Las posiciones, los clubes y quienes acompañan al rugby regional. Toda la comunidad PickandGo en un solo lugar.",
};

export const viewport: Viewport = {
  themeColor: "#071a36",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
