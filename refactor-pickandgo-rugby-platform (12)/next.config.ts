import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Garantiza que el driver de PostgreSQL se empaquete dentro de las funciones serverless de Netlify.
  serverExternalPackages: ["pg"],
  outputFileTracingIncludes: {
    "/api/**/*": ["./node_modules/pg/**/*", "./node_modules/pg-pool/**/*", "./node_modules/pg-protocol/**/*"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
