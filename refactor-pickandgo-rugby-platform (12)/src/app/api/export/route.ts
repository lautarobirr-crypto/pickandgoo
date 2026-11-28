import { readFile } from "node:fs/promises";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { buildStandaloneHtml, stateToJson } from "@/lib/export";
import { readState } from "@/lib/state-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function defaultLogoDataUrl(): Promise<string | null> {
  try {
    const file = await readFile(path.join(process.cwd(), "public", "images", "pickandgo-logo.png"));
    return `data:image/png;base64,${file.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const format = new URL(request.url).searchParams.get("format") ?? "html";
  try {
    const state = await readState();
    const logo = state.settings.logo || (await defaultLogoDataUrl());
    const exportState = logo ? { ...state, settings: { ...state.settings, logo } } : state;
    const html = buildStandaloneHtml(exportState);
    const baseHeaders = { "Cache-Control": "no-store" };
    if (format === "zip") {
      const readme = [
        "PICKANDGO — Entrega autocontenida",
        "",
        "PickandGo.html: resumen público autocontenido con los datos actuales y el logo oficial embebido.",
        "Respaldo-PickandGo.json: estado importable en la plataforma.",
        "",
        "Los importes y beneficios comerciales no verificados figuran como pendientes hasta cargar el PDF oficial.",
      ].join("\n");
      const zipped = zipSync({
        "PickandGo.html": strToU8(html),
        "Respaldo-PickandGo.json": strToU8(stateToJson(state)),
        "LEEME.txt": strToU8(readme),
      });
      return new Response(new Uint8Array(zipped), {
        headers: {
          ...baseHeaders,
          "Content-Type": "application/zip",
          "Content-Disposition": 'attachment; filename="PickandGo-Entrega.zip"',
        },
      });
    }
    return new Response(html, {
      headers: {
        ...baseHeaders,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": 'attachment; filename="PickandGo.html"',
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No se pudo generar la entrega." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
