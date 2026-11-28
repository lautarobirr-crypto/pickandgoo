import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PICKANDGO · Rugby, tablas, clubes y comunidad",
    short_name: "PickandGo",
    description: "Las posiciones, los clubes y quienes acompañan al rugby regional. Toda la comunidad PickandGo en un solo lugar.",
    start_url: "/",
    display: "standalone",
    background_color: "#071a36",
    theme_color: "#071a36",
    lang: "es",
    icons: [
      { src: "/images/pickandgo-logo.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
