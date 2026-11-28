"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { downloadBlob } from "@/lib/export";
import { canvasToBlob, renderStory, shareStory, type StoryOptions, type StoryTheme } from "@/lib/story";
import { STORY_FILENAME } from "@/lib/types";
import type { AppState, StoryRequest } from "@/lib/types";

interface StoryModalProps {
  state: AppState;
  request: StoryRequest;
  onClose: () => void;
  notify: (message: string, kind?: "success" | "error" | "info") => void;
}

export default function StoryModal({ state, request, onClose, notify }: StoryModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const competition = useMemo(
    () => state.competitions.find((item) => item.id === request.competitionId) ?? state.competitions[0],
    [state.competitions, request.competitionId],
  );
  const [groupId, setGroupId] = useState(request.groupId ?? competition?.groups[0]?.id ?? "");
  const [category, setCategory] = useState("Todas");
  const [theme, setTheme] = useState<StoryTheme>("dark");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const categories = useMemo(() => {
    const group = competition?.groups.find((item) => item.id === groupId) ?? competition?.groups[0];
    return ["Todas", ...[...new Set((group?.standings ?? []).map((row) => row.category))].filter(Boolean)];
  }, [competition, groupId]);

  const options: StoryOptions = useMemo(
    () => ({ ...request, groupId, category, competitionId: competition?.id }),
    [request, groupId, category, competition?.id],
  );

  const draw = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusy(true);
    setError(null);
    try {
      await renderStory(canvas, state, options, theme);
    } catch (renderError) {
      setError(renderError instanceof Error ? renderError.message : "No se pudo generar la historia.");
    } finally {
      setBusy(false);
    }
  }, [state, options, theme]);

  useEffect(() => {
    void draw();
  }, [draw]);

  async function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await canvasToBlob(canvas);
      downloadBlob(blob, STORY_FILENAME);
      notify("Historia descargada como PickandGo-Story.png.", "success");
    } catch (downloadError) {
      notify(downloadError instanceof Error ? downloadError.message : "No se pudo descargar la historia.", "error");
    }
  }

  async function share() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const result = await shareStory(canvas);
      if (result === "unavailable") {
        notify("Compartir nativo no está disponible en este navegador. Descargá el PNG y compartilo desde tu dispositivo.", "info");
      }
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name === "AbortError") return;
      notify("No se pudo compartir la historia. Descargá el PNG como alternativa.", "error");
    }
  }

  const title = request.kind === "table"
    ? "Historia de tablas"
    : request.kind === "club"
      ? "Historia de club"
      : request.kind === "agenda"
        ? "Historia de agenda"
        : "Historia de auspiciantes";

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal wide" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            <p className="panel-sub" style={{ marginTop: 4 }}>Canvas vertical 1080 × 1920 · PNG listo para Instagram</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar">Cerrar ✕</button>
        </div>
        <div className="modal-body story-layout">
          <canvas ref={canvasRef} className="story-canvas" aria-label="Vista previa de la historia" />
          <div className="story-controls">
            {request.kind === "table" ? (
              <>
                <div className="field">
                  <label className="label" htmlFor="story-group">Grupo o zona a exportar</label>
                  <select id="story-group" className="select" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
                    {competition?.groups.map((group) => {
                      const cat = group.categoryId ? competition.categories.find((item) => item.id === group.categoryId)?.name : undefined;
                      return (
                        <option key={group.id} value={group.id}>{cat ? `${group.name} — ${cat}` : group.name}</option>
                      );
                    })}
                  </select>
                  <span className="hint">Cada grupo se exporta por separado para mantener la tabla legible.</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="story-category">Categoría</label>
                  <select id="story-category" className="select" value={category} onChange={(event) => setCategory(event.target.value)}>
                    {categories.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </div>
              </>
            ) : null}
            <div className="field">
              <label className="label" htmlFor="story-theme">Tema de la historia</label>
              <select id="story-theme" className="select" value={theme} onChange={(event) => setTheme(event.target.value as StoryTheme)}>
                <option value="dark">Azul institucional (oscuro)</option>
                <option value="light">Claro con acentos dorados</option>
              </select>
            </div>
            <div className="notice info">
              Incluye el logo oficial de PickandGo, los escudos cargados y @pickandgosantafe. Las cifras pendientes se muestran como “—”.
            </div>
            {busy ? <div className="notice info">Generando historia…</div> : null}
            {error ? <div className="notice error">{error}</div> : null}
            <button className="btn btn-dark" onClick={() => void draw()} disabled={busy}>Regenerar vista previa</button>
            <button className="btn btn-primary" onClick={() => void download()} disabled={busy || !!error}>Descargar PickandGo-Story.png</button>
            <button className="btn btn-outline" onClick={() => void share()} disabled={busy || !!error}>Compartir</button>
          </div>
        </div>
      </section>
    </div>
  );
}
