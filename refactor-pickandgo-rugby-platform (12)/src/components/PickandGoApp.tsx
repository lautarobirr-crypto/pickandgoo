"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import AdminPanel from "./AdminPanel";
import Brand from "./Brand";
import StoryModal from "./StoryModal";
import { adminFetch, clearAdminToken, setAdminToken } from "@/lib/auth-client";
import { downloadJsonBackup, downloadStandaloneHtml, downloadZip } from "@/lib/export";
import { clubParticipations, formatPrice, formatStat, normalizeState, positionColor, sortStandings, uniqueCategories } from "@/lib/normalize";
import { createSeedState, uid } from "@/lib/seed";
import { readCachedState, writeCachedState } from "@/lib/storage";
import { DEFAULT_BRAND_LOGO, type AppState, type Competition, type DeviceMode, type StoryRequest } from "@/lib/types";

type Tab = "tablas" | "clubes" | "auspiciantes" | "administracion";
type ToastKind = "success" | "error" | "info";
interface Toast { id: string; message: string; kind: ToastKind }

const TABS: Array<[Tab, string]> = [
  ["tablas", "Tablas"],
  ["clubes", "Clubes"],
  ["auspiciantes", "Auspiciantes"],
  ["administracion", "Administración"],
];

async function fetchServerState(signal?: AbortSignal): Promise<{ state: AppState; storageLabel: string }> {
  const response = await fetch("/api/state", { cache: "no-store", signal });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(data.error || `El servidor respondió ${response.status}.`);
  }
  const payload = await response.json() as { storageLabel?: string };
  return {
    state: normalizeState(payload),
    storageLabel: payload.storageLabel ?? "PostgreSQL + Drizzle ORM · caché local IndexedDB",
  };
}

export default function PickandGoApp() {
  const [state, setState] = useState<AppState | null>(null);
  const stateRef = useRef<AppState | null>(null);
  const revisionRef = useRef(1);
  const [activeTab, setActiveTab] = useState<Tab>("tablas");
  const [competitionId, setCompetitionId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Todas");
  const [clubQuery, setClubQuery] = useState("");
  const [updateAvailable, setUpdateAvailable] = useState(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date>(() => new Date());
  const notifiedRevisionRef = useRef(0);
  const [compQuery, setCompQuery] = useState("");
  const [leadForm, setLeadForm] = useState({ name: "", brand: "", email: "", phone: "", message: "", website: "" });
  const [leadSending, setLeadSending] = useState(false);
  const [storyRequest, setStoryRequest] = useState<StoryRequest | null>(null);
  const [clubDetailId, setClubDetailId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [loaderVisible, setLoaderVisible] = useState(true);
  const [loaderProgress, setLoaderProgress] = useState(8);
  const [loaderError, setLoaderError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const readOnlyRef = useRef(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [googleOAuthReady, setGoogleOAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const resaveRef = useRef(false);
  const dirtyRef = useRef(false);
  const sessionSeqRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [storageLabel, setStorageLabel] = useState("PostgreSQL + Drizzle ORM · caché local IndexedDB");
  const [deviceMode, setDeviceMode] = useState<DeviceMode>("desktop");
  const [ageCategoryId, setAgeCategoryId] = useState<string>("all");
  const [showBackTop, setShowBackTop] = useState(false);

  const notify = useCallback((message: string, kind: ToastKind = "info") => {
    const id = uid("toast");
    setToasts((current) => [...current, { id, message, kind }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5200);
  }, []);

  const applyState = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => { readOnlyRef.current = readOnly; }, [readOnly]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pgo_device_mode");
      if (saved === "mobile" || saved === "desktop") {
        setDeviceMode(saved);
      } else {
        setDeviceMode(window.innerWidth <= 768 ? "mobile" : "desktop");
      }
    } catch {
      setDeviceMode(window.innerWidth <= 768 ? "mobile" : "desktop");
    }
  }, []);

  useEffect(() => {
    document.body.dataset.device = deviceMode;
    return () => { delete document.body.dataset.device; };
  }, [deviceMode]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam === "tablas" || tabParam === "clubes" || tabParam === "auspiciantes" || tabParam === "administracion") {
        setActiveTab(tabParam);
      }
      const authError = params.get("auth_error");
      const authOk = params.get("auth_ok");
      if (authOk === "google") {
        setAuthNotice(null);
        notify("Sesión iniciada con Google (Gmail autorizado).", "success");
      } else if (authError) {
        const messages: Record<string, string> = {
          unauthorized_email: "Acceso denegado. La cuenta de Gmail utilizada no está autorizada para acceder al panel privado.",
          google_not_configured: "Google OAuth todavía no está configurado en el servidor.",
          google_cancelled: "Se canceló el inicio de sesión con Google.",
          invalid_state: "La validación de seguridad de Google expiró. Intentá de nuevo.",
          token_exchange_failed: "Google no pudo confirmar el inicio de sesión. Revisá la configuración de OAuth.",
          userinfo_failed: "No se pudo verificar tu cuenta de Gmail con Google.",
          google_error: "Ocurrió un error al validar tu cuenta con Google.",
        };
        const msg = messages[authError] ?? "No se pudo iniciar sesión con Google.";
        setAuthNotice(msg);
        notify(msg, "error");
      }
      if (tabParam || authError || authOk) {
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch {
      // No bloqueante.
    }
  }, [notify]);

  useEffect(() => {
    const onScroll = () => setShowBackTop(window.scrollY > 420);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!clubDetailId) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setClubDetailId(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clubDetailId]);

  const selectDeviceMode = useCallback((mode: DeviceMode, silent = false) => {
    setDeviceMode(mode);
    try { localStorage.setItem("pgo_device_mode", mode); } catch { /* opcional */ }
    if (!silent) {
      notify(
        mode === "mobile"
          ? "Vista ajustada para Teléfono (diseño táctil compacto y barra inferior)."
          : "Vista ajustada para PC (diseño amplio de escritorio).",
        "info",
      );
    }
  }, [notify]);

  const flushSave = useCallback(async () => {
    if (readOnlyRef.current || savingRef.current) {
      if (savingRef.current) resaveRef.current = true;
      return;
    }
    savingRef.current = true;
    setSaving(true);
    let attempts = 0;
    do {
      resaveRef.current = false;
      attempts += 1;
      const snapshot = stateRef.current;
      if (!snapshot) break;
      try {
        const response = await adminFetch("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...snapshot, revision: revisionRef.current }),
        });
        if (response.status === 401) {
          // Intentar recuperar el token desde la cookie activa antes de dar la sesión por vencida.
          const authRetry = await adminFetch("/api/auth", { cache: "no-store" }).catch(() => null);
          const retryData = authRetry
            ? ((await authRetry.json().catch(() => ({}))) as { authenticated?: boolean; token?: string | null; email?: string | null })
            : null;
          if (retryData?.authenticated && retryData.token) {
            setAdminToken(retryData.token);
            setAdminEmail(retryData.email ?? null);
            resaveRef.current = true;
            continue;
          }
          clearAdminToken();
          setAuthenticated(false);
          setAdminEmail(null);
          throw new Error("La sesión privada venció. Volvé a iniciar sesión para guardar tus cambios.");
        }
        if (response.status === 409) {
          const payload = await response.json().catch(() => ({})) as { conflict?: AppState; error?: string };
          if (payload.conflict) revisionRef.current = normalizeState(payload.conflict).revision;
          resaveRef.current = true;
          setRecoveryNotice(payload.error ?? "Otra sesión guardó cambios; se reintentó conservar los cambios locales.");
          continue;
        }
        if (!response.ok) {
          const payload = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(payload.error ?? `Error ${response.status} al guardar en la base de datos.`);
        }
        const rawSaved = (await response.json()) as { storageLabel?: string };
        if (rawSaved.storageLabel) setStorageLabel(rawSaved.storageLabel);
        const saved = normalizeState(rawSaved);
        revisionRef.current = saved.revision;
        setLastUpdatedAt(new Date());
        if (!resaveRef.current) {
          dirtyRef.current = false;
          applyState(saved);
          void writeCachedState(saved);
        } else if (stateRef.current) {
          applyState({ ...stateRef.current, revision: saved.revision });
        }
        setRecoveryNotice(null);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Error de conexión con la base de datos.";
        setRecoveryNotice(`${reason} Los cambios siguen resguardados localmente.`);
        notify(reason, "error");
        break;
      }
    } while (resaveRef.current && attempts < 6);
    savingRef.current = false;
    setSaving(false);
  }, [applyState, notify]);

  const commit = useCallback((mutator: (current: AppState) => AppState) => {
    const base = stateRef.current;
    if (!base) return;
    const next = mutator(base);
    dirtyRef.current = true;
    applyState(next);
    void writeCachedState(next);
    if (readOnlyRef.current) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => { void flushSave(); }, 220);
  }, [applyState, flushSave]);

  const handleServerSync = useCallback((nextState: AppState, nextStorageLabel?: string) => {
    const normalized = normalizeState(nextState);
    revisionRef.current = normalized.revision;
    applyState(normalized);
    void writeCachedState(normalized);
    if (nextStorageLabel) setStorageLabel(nextStorageLabel);
    setReadOnly(false);
    readOnlyRef.current = false;
    setRecoveryNotice(null);
    setUpdateAvailable(0);
    setLastUpdatedAt(new Date());
  }, [applyState]);

  useEffect(() => {
    const onOnline = () => {
      if (authenticated && !readOnlyRef.current) {
        void flushSave();
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [authenticated, flushSave]);

  const reconnect = useCallback(async () => {
    try {
      const result = await fetchServerState();
      setStorageLabel(result.storageLabel);
      revisionRef.current = result.state.revision;
      const hasLocalChanges = !!stateRef.current && readOnlyRef.current;
      if (hasLocalChanges && window.confirm("Se recuperó la conexión. ¿Conservar los cambios locales y enviarlos al servidor? Cancelar descartará los cambios locales.")) {
        setReadOnly(false);
        readOnlyRef.current = false;
        void flushSave();
      } else {
        applyState(result.state);
        void writeCachedState(result.state);
      }
      setReadOnly(false);
      readOnlyRef.current = false;
      setRecoveryNotice(null);
      setLoaderError(null);
      notify("Conexión con la base de datos recuperada.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Todavía no se puede conectar con la base de datos.", "error");
    }
  }, [applyState, flushSave, notify]);

  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    const progressTimer = setInterval(() => setLoaderProgress((value) => Math.min(90, value + 7)), 110);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    // Seguro absoluto: el loader nunca puede quedar bloqueado más de 9 segundos.
    const failsafe = setTimeout(() => {
      if (cancelled) return;
      if (!stateRef.current) applyState(createSeedState());
      setLoaderProgress(100);
      setLoaderVisible(false);
    }, 9000);

    async function boot() {
      let localNotice: string | null = null;
      try {
        const result = await fetchServerState(controller.signal);
        if (cancelled) return;
        revisionRef.current = result.state.revision;
        applyState(result.state);
        setStorageLabel(result.storageLabel);
        setReadOnly(false);
        readOnlyRef.current = false;
        setLoaderError(null);
        setRecoveryNotice(null);
        void writeCachedState(result.state);
      } catch (error) {
        const cache = await readCachedState();
        if (cancelled) return;
        const fallback = cache.state ?? createSeedState();
        revisionRef.current = fallback.revision;
        applyState(fallback);
        setReadOnly(true);
        readOnlyRef.current = true;
        const reason = error instanceof Error ? error.message : "No se pudo leer la base de datos.";
        localNotice = [reason, cache.notice, cache.state ? "Se cargó la última copia local disponible." : "Se cargó la estructura inicial en modo local."].filter(Boolean).join(" ");
        setLoaderError(localNotice);
        setRecoveryNotice(localNotice);
      }
      try {
        const bootSeq = sessionSeqRef.current;
        const authController = new AbortController();
        const authTimeout = setTimeout(() => authController.abort(), 3500);
        const authResponse = await adminFetch("/api/auth", { cache: "no-store", signal: authController.signal });
        clearTimeout(authTimeout);
        const authData = await authResponse.json() as {
          authenticated?: boolean;
          email?: string | null;
          token?: string | null;
          googleOAuthConfigured?: boolean;
        };
        // Nunca pisar una sesión iniciada mientras boot() estaba en curso.
        if (!cancelled && sessionSeqRef.current === bootSeq) {
          if (authData.authenticated && authData.token) setAdminToken(authData.token);
          else if (!authData.authenticated) clearAdminToken();
          setAuthenticated(Boolean(authData.authenticated));
          setAdminEmail(authData.email ?? null);
          setGoogleOAuthReady(Boolean(authData.googleOAuthConfigured));
        }
      } catch {
        // La sesión puede verificarse más tarde.
      }
      if (cancelled) return;
      clearTimeout(timeout);
      clearTimeout(failsafe);
      clearInterval(progressTimer);
      const remaining = Math.max(0, 850 - (Date.now() - started));
      setTimeout(() => {
        if (cancelled) return;
        setLoaderProgress(100);
        setTimeout(() => { if (!cancelled) setLoaderVisible(false); }, 320);
      }, remaining);
    }

    void boot().catch((error: unknown) => {
      if (cancelled) return;
      clearTimeout(timeout);
      clearTimeout(failsafe);
      clearInterval(progressTimer);
      if (!stateRef.current) applyState(createSeedState());
      const message = error instanceof Error ? error.message : "Error inesperado durante la carga.";
      setLoaderError(message);
      setRecoveryNotice(message);
      setLoaderProgress(100);
      setTimeout(() => setLoaderVisible(false), 500);
    });
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      clearTimeout(failsafe);
      clearInterval(progressTimer);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [applyState]);

  const silentRefresh = useCallback(async () => {
    if (readOnlyRef.current) return; // modo recuperación: nunca pisar lo local
    try {
      const fresh = await fetchServerState();
      setLastUpdatedAt(new Date());
      if (fresh.state.revision > revisionRef.current) {
        if (!authenticated) {
          revisionRef.current = fresh.state.revision;
          applyState(fresh.state);
          void writeCachedState(fresh.state);
        } else if (notifiedRevisionRef.current !== fresh.state.revision) {
          notifiedRevisionRef.current = fresh.state.revision;
          setUpdateAvailable(fresh.state.revision);
        }
      }
    } catch {
      // silencioso: el banner de recuperación ya avisa si hay problemas
    }
  }, [authenticated, applyState]);

  useEffect(() => {
    const interval = setInterval(() => { void silentRefresh(); }, 20000);
    const onVisibility = () => { if (document.visibilityState === "visible") void silentRefresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, [silentRefresh]);

  async function applyRemoteUpdate() {
    if (!window.confirm("Aplicar la última versión guardada en el servidor. Los cambios sin guardar en esta pantalla se perderán. ¿Continuar?")) return;
    try {
      const fresh = await fetchServerState();
      revisionRef.current = fresh.state.revision;
      applyState(fresh.state);
      void writeCachedState(fresh.state);
      setUpdateAvailable(0);
      setLastUpdatedAt(new Date());
      notify("Vista actualizada a la última versión.", "success");
    } catch {
      notify("No se pudo actualizar. Revisá la conexión.", "error");
    }
  }

  async function submitLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLeadSending(true);
    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(leadForm),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo enviar la consulta.");
      setLeadForm({ name: "", brand: "", email: "", phone: "", message: "", website: "" });
      notify("¡Gracias! Recibimos tu consulta y te vamos a contactar.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo enviar la consulta.", "error");
    } finally {
      setLeadSending(false);
    }
  }

  async function sharePage() {
    const url = window.location.href;
    const payload = { title: "PICKANDGO · Rugby regional", text: "Las posiciones, los clubes y quienes acompañan al rugby regional.", url };
    try {
      if (navigator.share) { await navigator.share(payload); return; }
      await navigator.clipboard.writeText(url);
      notify("Link copiado al portapapeles.", "success");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      try { await navigator.clipboard.writeText(url); notify("Link copiado al portapapeles.", "success"); }
      catch { notify("No se pudo compartir el link.", "error"); }
    }
  }

  async function login(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const hadLocalChanges = readOnlyRef.current || dirtyRef.current;
      const response = await fetch("/api/auth", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; email?: string; token?: string };
      if (!response.ok) return { ok: false, error: payload.error || "No se pudo iniciar sesión." };
      sessionSeqRef.current += 1;
      if (payload.token) setAdminToken(payload.token);
      setAuthenticated(true);
      setAdminEmail(payload.email ?? email.trim().toLowerCase());
      setAuthNotice(null);
      const fresh = await fetchServerState();
      if (hadLocalChanges && stateRef.current) {
        const keepLocal = window.confirm("Hay cambios sin guardar en este navegador. ¿Guardarlos ahora en la base de datos? Cancelar cargará la versión actual del servidor.");
        if (keepLocal) {
          revisionRef.current = fresh.state.revision;
          applyState({ ...stateRef.current, revision: fresh.state.revision });
          setReadOnly(false);
          readOnlyRef.current = false;
          setRecoveryNotice(null);
          await flushSave();
          notify("Cambios locales guardados en la base de datos.", "success");
          return { ok: true };
        }
      }
      dirtyRef.current = false;
      revisionRef.current = fresh.state.revision;
      applyState(fresh.state);
      void writeCachedState(fresh.state);
      setReadOnly(false);
      readOnlyRef.current = false;
      setRecoveryNotice(null);
      return { ok: true };
    } catch {
      return { ok: false, error: "Error de conexión al verificar la cuenta de Gmail." };
    }
  }

  async function logout() {
    sessionSeqRef.current += 1;
    await adminFetch("/api/auth", { method: "DELETE" }).catch(() => undefined);
    clearAdminToken();
    setAuthenticated(false);
    setAdminEmail(null);
    notify("Sesión privada cerrada.", "info");
  }

  async function importBackup(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const imported = normalizeState(parsed);
      commit(() => ({ ...imported, revision: stateRef.current?.revision ?? imported.revision }));
      notify("Respaldo importado. Se está guardando el nuevo estado.", "success");
    } catch (error) {
      notify(error instanceof Error ? `Respaldo inválido: ${error.message}` : "El archivo no contiene un respaldo válido.", "error");
    }
  }

  async function resetAll() {
    try {
      const response = await adminFetch("/api/state/reset", { method: "POST" });
      if (!response.ok) throw new Error("No se pudo restablecer el estado.");
      const restored = normalizeState(await response.json());
      revisionRef.current = restored.revision;
      applyState(restored);
      setReadOnly(false);
      readOnlyRef.current = false;
      setRecoveryNotice(null);
      await writeCachedState(restored);
      notify("Datos restablecidos a la estructura inicial.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo restablecer la información.", "error");
    }
  }

  function goTab(tab: Tab) {
    setActiveTab(tab);
    requestAnimationFrame(() => document.getElementById("main-nav")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  const current = state;
  const publicCompetition = useMemo<Competition | undefined>(() => {
    if (!current) return undefined;
    return current.competitions.find((item) => item.id === competitionId) ?? current.competitions[0];
  }, [current, competitionId]);
  const competitionCategories = useMemo(() => {
    if (!publicCompetition) return ["Todas"];
    return ["Todas", ...[...new Set(publicCompetition.groups.flatMap((group) => group.standings.map((row) => row.category)))].filter(Boolean)];
  }, [publicCompetition]);
  const effectiveCategory = competitionCategories.includes(categoryFilter) ? categoryFilter : "Todas";
  const clubDetail = current?.clubs.find((item) => item.id === clubDetailId) ?? null;

  const effectiveLogo = current?.settings.logo || DEFAULT_BRAND_LOGO;

  const deviceSwitcher = (compact = false) => (
    <div className={`device-switch${compact ? " compact" : ""}`} role="group" aria-label="Elegir modo de dispositivo">
      <button
        type="button"
        className={`device-btn${deviceMode === "desktop" ? " active" : ""}`}
        aria-pressed={deviceMode === "desktop"}
        onClick={() => selectDeviceMode("desktop")}
        title="Ajustar aplicación para computadora (PC)"
      >
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="12" y1="17" x2="12" y2="21" />
        </svg>
        <span>PC</span>
      </button>
      <button
        type="button"
        className={`device-btn${deviceMode === "mobile" ? " active" : ""}`}
        aria-pressed={deviceMode === "mobile"}
        onClick={() => selectDeviceMode("mobile")}
        title="Ajustar aplicación para teléfono"
      >
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="6" y="2" width="12" height="20" rx="2.5" />
          <line x1="12" y1="18" x2="12.01" y2="18" />
        </svg>
        <span>Teléfono</span>
      </button>
    </div>
  );

  if (!current) {
    return (
      <div className={`loader-overlay ${loaderVisible ? "" : "hide"}`}>
        <div className="loader-card">
          <div className="loader-logo-frame">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="loader-logo" src={effectiveLogo} alt="Logo oficial de PickandGo" />
          </div>
          <h1 className="loader-title">PICKANDGO</h1>
          <p className="loader-text">Preparando la experiencia deportiva…</p>
          <div className="progress"><div className="progress-bar" style={{ width: `${loaderProgress}%` }} /></div>
          <div className="loader-device-pick">
            <span className="loader-device-label">¿Desde dónde entrás?</span>
            {deviceSwitcher(true)}
          </div>
        </div>
      </div>
    );
  }

  const copyGroupSummary = async (competition: Competition, group: Competition["groups"][number]) => {
    const groupCat = group.categoryId ? competition.categories.find((cat) => cat.id === group.categoryId)?.name : undefined;
    const filtered = group.standings.filter((row) => effectiveCategory === "Todas" || row.category === effectiveCategory);
    const ordered = sortStandings(filtered, current.clubs, competition.tiebreakers);
    const igHandle = `@${current.settings.instagramUrl.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "") || "pickandgosantafe"}`;
    const header = `🏉 PICKANDGO · ${competition.name} — ${group.name}${groupCat ? ` (${groupCat})` : ""}`;
    const body = ordered.length
      ? ordered.map((row, index) => {
        const clubName = current.clubs.find((item) => item.id === row.clubId)?.name ?? "Club pendiente";
        return `${index + 1}. ${clubName} — ${formatStat(row.points)} pts (PJ ${formatStat(row.played)} | G ${formatStat(row.wins)} | E ${formatStat(row.draws)} | P ${formatStat(row.losses)})`;
      })
      : ["Pendiente de tabla oficial."];
    const textSummary = [header, "", ...body, "", `📲 Seguinos en Instagram: ${igHandle}`].join("\n");
    try {
      await navigator.clipboard.writeText(textSummary);
      notify("Tabla copiada en texto listo para WhatsApp o Instagram.", "success");
    } catch {
      notify("No se pudo copiar al portapapeles desde este navegador.", "error");
    }
  };

  const renderCompetitionGroup = (competition: Competition, group: Competition["groups"][number]) => {
    const filtered = group.standings.filter((row) => effectiveCategory === "Todas" || row.category === effectiveCategory);
    const ordered = sortStandings(filtered, current.clubs, competition.tiebreakers);
    return (
      <article className="table-card" key={group.id}>
        <div className="table-card-head">
          <h3>{group.name}</h3>
          <div className="inline-actions">
            <button className="btn btn-outline btn-small" onClick={() => void copyGroupSummary(competition, group)}>Copiar texto</button>
            <button className="btn btn-outline btn-small" onClick={() => setStoryRequest({ kind: "table", competitionId: competition.id, groupId: group.id })}>Historia</button>
          </div>
        </div>
        {deviceMode === "mobile" ? <div className="mobile-scroll-hint">Deslizá horizontalmente para ver todas las columnas →</div> : null}
        <div className="scroll-x">
          <table className="data-table">
            <thead><tr><th scope="col">Club</th><th scope="col">Posición</th><th scope="col" className="num">PJ</th><th scope="col" className="num">G</th><th scope="col" className="num">E</th><th scope="col" className="num">P</th><th scope="col" className="num">PTOS</th></tr></thead>
            <tbody>
              {ordered.length ? ordered.map((row, index) => {
                const club = current.clubs.find((item) => item.id === row.clubId);
                const color = positionColor(index + 1, competition);
                return (
                  <tr key={row.id}>
                    <td className="club-cell">
                      <button
                        type="button"
                        className="club-link-btn"
                        onClick={() => club && setClubDetailId(club.id)}
                        disabled={!club}
                        title={club ? `Ver ficha de ${club.name}` : undefined}
                      >
                        {club?.crest ? <img className="crest" src={club.crest} alt="" /> : null}
                        <span>{club?.name ?? "Club pendiente"}</span>
                      </button>
                      {effectiveCategory === "Todas" ? <div className="hint">{row.category}</div> : null}
                    </td>
                    <td><span className="pos-number">{color ? <span className="qualification-mark" style={{ background: color }} /> : null}{index + 1}</span></td>
                    <td className="num">{formatStat(row.played)}</td>
                    <td className="num">{formatStat(row.wins)}</td>
                    <td className="num">{formatStat(row.draws)}</td>
                    <td className="num">{formatStat(row.losses)}</td>
                    <td className="num points">{formatStat(row.points)}</td>
                  </tr>
                );
              }) : <tr><td colSpan={7}><span className="pending">Pendiente de tabla oficial. No se cargaron posiciones ni resultados sin verificación.</span></td></tr>}
            </tbody>
          </table>
        </div>
      </article>
    );
  };

  const renderGroupsSection = (competition: Competition) => {
    const orderedCats = [...competition.categories].sort((a, b) => a.order - b.order);
    const activeAgeCat = orderedCats.some((cat) => cat.id === ageCategoryId) ? ageCategoryId : "all";
    const categorizedGroups = orderedCats
      .filter((category) => activeAgeCat === "all" || category.id === activeAgeCat)
      .map((category) => ({ category, groups: competition.groups.filter((group) => group.categoryId === category.id) }))
      .filter((item) => item.groups.length > 0);
    const uncategorized = activeAgeCat === "all" ? competition.groups.filter((group) => !group.categoryId) : [];
    return (
      <>
        {orderedCats.length > 1 ? (
          <div className="pill-row age-pills" role="group" aria-label="Filtrar por categoría por edad">
            <button type="button" className={`pill-btn${activeAgeCat === "all" ? " active" : ""}`} onClick={() => setAgeCategoryId("all")}>Todas las edades</button>
            {orderedCats.map((cat) => (
              <button key={cat.id} type="button" className={`pill-btn${activeAgeCat === cat.id ? " active" : ""}`} onClick={() => setAgeCategoryId(cat.id)}>{cat.name}</button>
            ))}
          </div>
        ) : null}
        {categorizedGroups.map(({ category, groups }) => (
          <section className="category-block" key={category.id}>
            <div className="category-block-head">
              <h3 className="category-block-title">{category.name}</h3>
              <span className="hint">Categoría por edad · {groups.length} {groups.length === 1 ? "zona" : "zonas"}</span>
            </div>
            {groups.map((group) => renderCompetitionGroup(competition, group))}
          </section>
        ))}
        {uncategorized.map((group) => renderCompetitionGroup(competition, group))}
      </>
    );
  };

  const totalTablesCount = current.competitions.reduce((sum, item) => sum + item.groups.length, 0);

  return (
    <>
      <div className={`loader-overlay ${loaderVisible ? "" : "hide"}`}>
        <div className="loader-card">
          <div className="loader-logo-frame">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="loader-logo" src={effectiveLogo} alt="Logo oficial de PickandGo" />
          </div>
          <h1 className="loader-title">PICKANDGO</h1>
          <p className="loader-text">Preparando la experiencia deportiva…</p>
          <div className="progress"><div className="progress-bar" style={{ width: `${loaderProgress}%` }} /></div>
          <div className="loader-device-pick">
            <span className="loader-device-label">¿Desde dónde entrás?</span>
            {deviceSwitcher(true)}
          </div>
          {loaderError ? (
            <div className="loader-error notice error">
              <strong>No se pudo conectar con la base de datos.</strong><br />{loaderError}
              <div className="loader-actions">
                <button className="btn btn-primary btn-small" onClick={() => setLoaderVisible(false)}>Continuar con datos locales</button>
                <button className="btn btn-light btn-small" onClick={() => void reconnect()}>Reintentar</button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="app-shell" data-device={deviceMode}>
      {updateAvailable > 0 && !loaderVisible ? (
        <div className="update-bar" role="status">
          <div className="wrap recovery-inner">
            <span><strong>Hay una versión más reciente</strong> guardada desde otra sesión (rev {updateAvailable}).</span>
            <span className="inline-actions">
              <button className="btn btn-dark btn-small" onClick={() => void applyRemoteUpdate()}>Actualizar vista</button>
              <button className="btn btn-outline btn-small" onClick={() => setUpdateAvailable(0)}>Descartar aviso</button>
            </span>
          </div>
        </div>
      ) : null}

      {recoveryNotice && !loaderVisible ? (
        <div className="recovery-bar">
          <div className="wrap recovery-inner">
            <span><strong>Modo recuperación:</strong> {recoveryNotice}</span>
            <span className="inline-actions">
              {authenticated ? (
                <button className="btn btn-primary btn-small" onClick={() => void flushSave()}>Guardar ahora en BD</button>
              ) : null}
              <button className="btn btn-outline btn-small" onClick={() => void reconnect()}>Reintentar conexión</button>
              <button className="btn btn-dark btn-small" onClick={() => downloadJsonBackup(current)}>Descargar respaldo local</button>
            </span>
          </div>
        </div>
      ) : null}

      <header className="site-header" id="top">
        <div className="wrap header-inner">
          <Brand logo={current.settings.logo} compact={deviceMode === "mobile"} />
          <div className="header-actions">
            {deviceSwitcher()}
            <span className="live-chip" title="La página se actualiza sola cada pocos segundos"><span className="live-dot" />EN VIVO</span>
            <span className="tag gold" style={{ display: saving ? "inline-block" : "none" }}>Guardando…</span>
            <button className="icon-btn refresh-btn" onClick={() => void silentRefresh()} aria-label="Actualizar datos ahora" title="Actualizar datos ahora">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
            </button>
            <button className="btn btn-light" onClick={() => goTab("tablas")}>Ver tablas</button>
            <button className="btn btn-primary" onClick={() => goTab("administracion")}>Acceso privado</button>
          </div>
        </div>
      </header>

      <section className="hero">
        <div className="wrap hero-grid">
          <div className="hero-inner">
            <span className="hero-badge">JUVENILES + SUPERIOR</span>
            <h1>El deporte se vive acá.</h1>
            <p>Las posiciones, los clubes y quienes acompañan al rugby regional. Toda la comunidad PickandGo en un solo lugar.</p>
            <div className="hero-meta">
              <span>Santa Fe</span><span>Paraná</span><span>Región</span>
              {current.settings.instagramUrl ? (
                <span>
                  <a className="hero-ig" href={current.settings.instagramUrl} target="_blank" rel="noreferrer">
                    @{current.settings.instagramUrl.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "") || "pickandgosantafe"} en Instagram
                  </a>
                </span>
              ) : null}
            </div>
          </div>
          <div className="hero-emblem" aria-hidden="true">
            <div className="hero-emblem-card">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={effectiveLogo} alt="" />
            </div>
          </div>
        </div>
      </section>

      <section className="kpi-strip" aria-label="Resumen de la plataforma">
        <div className="wrap kpi-grid">
          <button type="button" className="kpi-card" onClick={() => goTab("tablas")}>
            <strong className="stat-value">{current.competitions.length}</strong>
            <span>Competiciones</span>
          </button>
          <button type="button" className="kpi-card" onClick={() => goTab("tablas")}>
            <strong className="stat-value">{totalTablesCount}</strong>
            <span>Tablas y zonas</span>
          </button>
          <button type="button" className="kpi-card" onClick={() => goTab("clubes")}>
            <strong className="stat-value">{current.clubs.length}</strong>
            <span>Clubes regionales</span>
          </button>
          <button type="button" className="kpi-card" onClick={() => goTab(current.agenda.length ? "tablas" : "auspiciantes")}>
            <strong className="stat-value">{current.agenda.length || current.sponsors.filter((item) => item.active).length}</strong>
            <span>{current.agenda.length ? "Fechas en agenda" : "Auspiciantes activos"}</span>
          </button>
        </div>
      </section>

      {current.settings.weeklyTitle.trim() ? (
        <div className="weekly-bar" role="status">
          <div className="wrap weekly-inner">
            <span className="weekly-kicker">Destacado de la semana</span>
            <div className="weekly-text"><strong>{current.settings.weeklyTitle}</strong>{current.settings.weeklyText.trim() ? <span>{current.settings.weeklyText}</span> : null}</div>
          </div>
        </div>
      ) : null}

      <nav className="main-nav" id="main-nav" aria-label="Navegación principal">
        <div className="wrap nav-tabs">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" className={`nav-tab ${activeTab === key ? "active" : ""}`} aria-current={activeTab === key ? "page" : undefined} onClick={() => setActiveTab(key)}>{label}</button>
          ))}
        </div>
      </nav>

      <main className="wrap section">
        {activeTab === "tablas" ? (
          <>
            <div className="section-head">
              <div><p className="section-kicker">Posiciones oficiales</p><h2 className="section-title">Tablas</h2><p className="section-lead">Cada competición tiene grupos y zonas independientes. Las cifras no verificadas se muestran como pendientes.</p></div>
              <div className="toolbar-row"><button className="btn btn-outline" onClick={() => void sharePage()}>Compartir</button><button className="btn btn-dark" onClick={() => publicCompetition && setStoryRequest({ kind: "table", competitionId: publicCompetition.id })} disabled={!publicCompetition}>Generar historia de tablas</button></div>
            </div>
            {current.agenda.length ? (
              <section className="panel agenda-panel">
                <div className="toolbar" style={{ marginBottom: 12 }}>
                  <h3 className="panel-title">Agenda · Próxima fecha</h3>
                  <div className="toolbar-row">
                    <span className="tag gold">{current.agenda.length} fechas cargadas</span>
                    <button className="btn btn-dark btn-small" onClick={() => setStoryRequest({ kind: "agenda" })}>Historia de agenda</button>
                  </div>
                </div>
                <div className="agenda-list">
                  {[...current.agenda].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).slice(0, 6).map((fixture) => (
                    <article className="fixture" key={fixture.id}>
                      <div className="fixture-date"><strong>{fixture.date ? new Date(`${fixture.date}T00:00:00`).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" }) : "Por definir"}</strong><span>{fixture.time || ""}</span></div>
                      <div className="fixture-body"><strong>{fixture.competition || "Fecha"}{fixture.round ? ` · ${fixture.round}` : ""}</strong>{fixture.description ? <p>{fixture.description}</p> : null}{fixture.venue ? <p className="hint">Cancha: {fixture.venue}</p> : null}</div>
                    </article>
                  ))}
                </div>
              </section>
            ) : null}
            <section className="panel">
              {current.competitions.length > 1 ? (
                <div className="pill-row comp-pills" role="group" aria-label="Seleccionar competición">
                  {current.competitions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`pill-btn${publicCompetition?.id === item.id ? " active" : ""}`}
                      onClick={() => { setCompetitionId(item.id); setCategoryFilter("Todas"); setAgeCategoryId("all"); }}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="toolbar">
                <div className="toolbar-row">
                  <div className="field" style={{ minWidth: 240 }}><label className="label" htmlFor="public-competition">Competición</label><select id="public-competition" className="select" value={publicCompetition?.id ?? ""} onChange={(event) => { setCompetitionId(event.target.value); setCategoryFilter("Todas"); setAgeCategoryId("all"); }}>{current.competitions.filter((item) => !compQuery.trim() || item.name.toLowerCase().includes(compQuery.trim().toLowerCase())).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                  <div className="field" style={{ minWidth: 170 }}><label className="label" htmlFor="public-category">Categoría</label><select id="public-category" className="select" value={effectiveCategory} onChange={(event) => setCategoryFilter(event.target.value)}>{competitionCategories.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
                  <div className="field" style={{ minWidth: 150 }}><label className="label" htmlFor="comp-filter">Filtrar</label><input id="comp-filter" className="input" type="search" placeholder="Buscar competición…" value={compQuery} onChange={(event) => setCompQuery(event.target.value)} /></div>
                </div>
                <span className="tag gold">{publicCompetition?.groups.length ?? 0} tablas</span>
              </div>
              {publicCompetition ? (
                <>
                  <div className="competition-meta">
                    <span className="tag">{publicCompetition.season}</span>
                    <span className="tag">{publicCompetition.category}</span>
                    <span className="tag">{publicCompetition.dataStatus}</span>
                  </div>
                  <p className="panel-sub" style={{ marginTop: 12 }}>{publicCompetition.description}</p>
                  <div className="legend-row" aria-label="Leyenda de clasificación y desempate">
                    {publicCompetition.ranges.length
                      ? publicCompetition.ranges.map((range) => (
                        <span className="legend-chip" key={range.id}><span className="legend-dot" style={{ background: range.color }} />Puestos {range.from}–{range.to} · {range.label}</span>
                      ))
                      : <span className="legend-chip"><span className="legend-dot" style={{ background: publicCompetition.qualificationColor }} />Clasifican los {publicCompetition.qualificationSpots} primeros puestos</span>}
                    <span className="legend-chip tiebreak">Desempate: {publicCompetition.tiebreakers.map((item) => ({ points: "puntos", wins: "ganados", draws: "empates", losses: "menos perdidos", played: "jugados", name: "nombre" }[item] ?? item)).join(" → ")}</span>
                  </div>
                  {renderGroupsSection(publicCompetition)}
                  <div className="sources">
                    <p className="mini-label">Fuentes consultadas y estado documental</p>
                    <p className="hint">Los nombres del directorio provienen de crónicas deportivas públicas. No se asignaron clubes ni estadísticas a una tabla sin una fuente oficial completa.</p>
                    {publicCompetition.sources.map((source) => <p key={source}><a href={source} target="_blank" rel="noreferrer">{source}</a></p>)}
                  </div>
                </>
              ) : <div className="empty">No hay competiciones preparadas. Cargá la primera desde Administración.</div>}
            </section>
          </>
        ) : null}

        {activeTab === "clubes" ? (
          <>
            <div className="section-head"><div><p className="section-kicker">Comunidad regional</p><h2 className="section-title">Clubes</h2><p className="section-lead">Participaciones independientes por competición, categoría y grupo. Los datos institucionales no disponibles quedan pendientes.</p></div></div>
            <section className="panel">
              <div className="toolbar" style={{ marginBottom: 14 }}>
                <div className="field" style={{ minWidth: 260, flex: "1 1 260px" }}>
                  <label className="label" htmlFor="club-search">Buscar club, ciudad, cancha o competición</label>
                  <input id="club-search" className="input" type="search" placeholder="Ej. Alma Juniors, Paraná, Tío Rolo…" value={clubQuery} onChange={(event) => setClubQuery(event.target.value)} />
                </div>
                <span className="tag gold" aria-live="polite">{(() => { const q = clubQuery.trim().toLowerCase(); const visible = current.clubs.filter((club) => !q || [club.name, club.city, club.venue, clubParticipations(club.id, current).map((part) => part.competition).join(" "), uniqueCategories(club, current).join(" ")].join(" ").toLowerCase().includes(q)); return `${visible.length} de ${current.clubs.length} clubes`; })()}</span>
              </div>
              <div className="scroll-x">
                <table className="data-table">
                  <thead><tr><th scope="col">Club</th><th scope="col">Escudo</th><th scope="col">Competición o competiciones</th><th scope="col">Categoría</th><th scope="col">Ciudad</th><th scope="col">Cancha</th></tr></thead>
                  <tbody>
                    {(() => { const q = clubQuery.trim().toLowerCase(); const visible = current.clubs.filter((club) => !q || [club.name, club.city, club.venue, clubParticipations(club.id, current).map((part) => part.competition).join(" "), uniqueCategories(club, current).join(" ")].join(" ").toLowerCase().includes(q)); if (!visible.length) return <tr><td colSpan={6}><span className="pending">Sin resultados para «{clubQuery.trim()}».</span></td></tr>; return visible.map((club) => {
                      const parts = clubParticipations(club.id, current);
                      const competitions = [...new Set(parts.map((part) => part.competition))];
                      const categories = uniqueCategories(club, current);
                      return (
                        <tr key={club.id}>
                          <td className="club-cell"><button className="btn btn-outline btn-small" onClick={() => setClubDetailId(club.id)}>{club.name}</button></td>
                          <td>{club.crest ? <img className="crest" src={club.crest} alt={`Escudo de ${club.name}`} /> : <span className="pending">Pendiente</span>}</td>
                          <td>{competitions.length ? competitions.map((item) => <span className="tag" key={item}>{item}</span>) : <span className="pending">Pendiente</span>}</td>
                          <td>{categories.length ? categories.map((item) => <span className="tag" key={item}>{item}</span>) : <span className="pending">Pendiente</span>}</td>
                          <td>{club.city || <span className="pending">Pendiente</span>}</td>
                          <td>{club.venue || <span className="pending">Pendiente</span>}</td>
                        </tr>
                      );
                    }); })()}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : null}

        {activeTab === "auspiciantes" ? (
          <>
            <div className="section-head">
              <div><p className="section-kicker">Marcas que acompañan</p><h2 className="section-title">Auspiciantes</h2><p className="section-lead">Quienes hacen posible acompañar semana a semana al rugby regional.</p></div>
              <button className="btn btn-dark" onClick={() => setStoryRequest({ kind: "sponsors" })}>Generar historia de auspiciantes</button>
            </div>
            <section className="panel">
              <h3 className="panel-title">Marcas cargadas</h3>
              {current.sponsors.filter((item) => item.active).length ? (
                <div className="grid-cards" style={{ marginTop: 18 }}>
                  {current.sponsors.filter((item) => item.active).map((item) => (
                    <article className="clean-card" key={item.id}>
                      {item.logo ? <img className="sponsor-logo" src={item.logo} alt={`Logo de ${item.name}`} /> : null}
                      <h3>{item.name}</h3>
                      <p>{item.description || "Información pendiente de carga."}</p>
                      <span className="tag gold">{item.plan || "Información pendiente"}</span>
                      {item.website ? <p><a href={item.website} target="_blank" rel="noreferrer">Visitar sitio</a></p> : null}
                    </article>
                  ))}
                </div>
              ) : <div className="empty" style={{ marginTop: 18 }}>Todavía no hay marcas cargadas. Las ausencias no se reemplazan con logos ni nombres inventados.</div>}
            </section>
            <section className="panel">
              <h3 className="panel-title">Sumá tu marca a PickandGo</h3>
              <p className="section-lead">Propuesta abierta a cualquier marca interesada en acompañar la comunidad regional.</p>
              <div className="notice warn" style={{ marginTop: 16 }}>
                <strong>Validación documental pendiente:</strong> {current.commercial.priceStatus}
              </div>
              <div className="grid-cards" style={{ marginTop: 18 }}>
                {current.commercial.plans.map((plan) => (
                  <article className="clean-card plan-card" key={plan.id}>
                    <h3>{plan.name}</h3>
                    <p>Valor de lista</p>
                    <div className={plan.listPrice == null ? "price pending-price" : "price"}>{formatPrice(plan.listPrice, plan.currency)}</div>
                    <p style={{ marginTop: 12 }}>Valor con {current.commercial.discountPercent}% de descuento</p>
                    <div className={plan.promoPrice == null ? "price pending-price" : "price"}>{formatPrice(plan.promoPrice, plan.currency)}</div>
                    <p><strong>Duración:</strong> mínimo {plan.durationMonths} meses corridos.</p>
                    <p><strong>Frecuencia de historias:</strong> {plan.publicationFrequencyDays ? `cada ${plan.publicationFrequencyDays} días` : "pendiente de definición"}.</p>
                    <p className="hint">La frecuencia de publicaciones es independiente de la duración del patrocinio.</p>
                    {plan.benefits.length ? plan.benefits.map((benefit) => <span className="tag" key={benefit}>{benefit}</span>) : <p className="hint">Beneficios pendientes de validación documental.</p>}
                  </article>
                ))}
              </div>
              <h3 className="panel-title" style={{ marginTop: 26 }}>Condiciones comerciales</h3>
              <ul className="commercial-list">{current.commercial.conditions.map((condition) => <li key={condition}>{condition}</li>)}</ul>
              <p className="panel-sub" style={{ marginTop: 12 }}>{current.commercial.contact}</p>
            </section>
            <section className="panel">
              <h3 className="panel-title">¿Querés acompañar a PickandGo?</h3>
              <p className="section-lead">Dejanos tus datos y te contactamos con los planes de patrocinio vigentes y sus condiciones.</p>
              <form className="form-grid" onSubmit={(event) => void submitLead(event)} style={{ marginTop: 16 }}>
                <div className="field"><label className="label" htmlFor="lead-name">Nombre y apellido *</label><input id="lead-name" className="input" required value={leadForm.name} onChange={(event) => setLeadForm({ ...leadForm, name: event.target.value })} autoComplete="name" /></div>
                <div className="field"><label className="label" htmlFor="lead-brand">Marca o empresa *</label><input id="lead-brand" className="input" required value={leadForm.brand} onChange={(event) => setLeadForm({ ...leadForm, brand: event.target.value })} autoComplete="organization" /></div>
                <div className="field"><label className="label" htmlFor="lead-email">Email *</label><input id="lead-email" className="input" type="email" required value={leadForm.email} onChange={(event) => setLeadForm({ ...leadForm, email: event.target.value })} autoComplete="email" /></div>
                <div className="field"><label className="label" htmlFor="lead-phone">Teléfono / WhatsApp</label><input id="lead-phone" className="input" type="tel" value={leadForm.phone} onChange={(event) => setLeadForm({ ...leadForm, phone: event.target.value })} autoComplete="tel" /></div>
                <div className="field full"><label className="label" htmlFor="lead-message">Mensaje</label><textarea id="lead-message" className="textarea" value={leadForm.message} onChange={(event) => setLeadForm({ ...leadForm, message: event.target.value })} placeholder="Contanos qué buscás: alcance, fechas, objetivo de la campaña…" /></div>
                <input type="text" name="website" value={leadForm.website} onChange={(event) => setLeadForm({ ...leadForm, website: event.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, opacity: 0 }} />
                <button className="btn btn-primary full" type="submit" disabled={leadSending}>{leadSending ? "Enviando…" : "Quiero auspiciar PickandGo"}</button>
              </form>
            </section>
          </>
        ) : null}

        {activeTab === "administracion" ? (
          <>
            <div className="section-head"><div><p className="section-kicker">Gestión protegida</p><h2 className="section-title">Administración</h2><p className="section-lead">Competiciones, clubes, auspiciantes, historias y respaldos en un mismo panel.</p></div></div>
            <AdminPanel
              state={current}
              authenticated={authenticated}
              adminEmail={adminEmail}
              googleOAuthConfigured={googleOAuthReady}
              authNotice={authNotice}
              saving={saving}
              readOnly={readOnly}
              storageLabel={storageLabel}
              onLogin={login}
              onLogout={logout}
              commit={commit}
              onServerSync={handleServerSync}
              onStory={setStoryRequest}
              onExportJson={() => downloadJsonBackup(current)}
              onExportHtml={() => downloadStandaloneHtml(current)}
              onExportZip={() => downloadZip(current)}
              onImport={(file) => void importBackup(file)}
              onReset={() => void resetAll()}
              notify={notify}
            />
          </>
        ) : null}
      </main>

      <footer className="footer">
        <div className="footer-logo-frame">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={effectiveLogo} alt="Logo oficial de PickandGo" />
        </div>
        <div className="footer-main">PICKANDGO · Una comunidad que vive el deporte.</div>
        <div className="footer-sub">Juveniles y Superior</div>
        {current.settings.instagramUrl ? (
          <a className="footer-ig" href={current.settings.instagramUrl} target="_blank" rel="noreferrer">
            Seguinos en Instagram (@{current.settings.instagramUrl.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "") || "pickandgosantafe"})
          </a>
        ) : null}
        <div className="storage-note">{storageLabel} · Actualizado {lastUpdatedAt.toLocaleTimeString("es-AR")}</div>
      </footer>

      {deviceMode === "mobile" ? (
        <nav className="mobile-bottom-nav" aria-label="Navegación rápida móvil">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`mobile-nav-btn${activeTab === key ? " active" : ""}`}
              aria-current={activeTab === key ? "page" : undefined}
              onClick={() => goTab(key)}
            >
              {key === "tablas" ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /><line x1="9" y1="10" x2="9" y2="20" /></svg>
              ) : key === "clubes" ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
              ) : key === "auspiciantes" ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
              )}
              <span>{key === "administracion" ? "Admin" : label}</span>
            </button>
          ))}
        </nav>
      ) : null}
      </div>

      {storyRequest ? <StoryModal state={current} request={storyRequest} onClose={() => setStoryRequest(null)} notify={notify} /> : null}
      {clubDetail ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setClubDetailId(null); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-label={`Ficha de ${clubDetail.name}`}>
            <div className="modal-head"><h2>{clubDetail.name}</h2><button className="icon-btn" onClick={() => setClubDetailId(null)}>Cerrar ✕</button></div>
            <div className="modal-body">
              {clubDetail.crest ? <img className="crest" style={{ width: 96, height: 96 }} src={clubDetail.crest} alt={`Escudo de ${clubDetail.name}`} /> : null}
              <p><strong>Ciudad:</strong> {clubDetail.city || "Pendiente"}</p>
              <p><strong>Cancha:</strong> {clubDetail.venue || "Pendiente"}</p>
              <p><strong>Categorías:</strong> {uniqueCategories(clubDetail, current).join(", ") || "Pendiente"}</p>
              <p><strong>Participaciones:</strong> {clubParticipations(clubDetail.id, current).map((part) => `${part.competition} · ${part.group} · ${part.category}`).join(" / ") || "Pendiente de asignación oficial"}</p>
              <p className="panel-sub">{clubDetail.info || "Información institucional pendiente de carga."}</p>
              {clubDetail.sourceUrl ? <a href={clubDetail.sourceUrl} target="_blank" rel="noreferrer">Fuente documental consultada</a> : null}
            </div>
            <div className="modal-actions"><button className="btn btn-dark" onClick={() => { setStoryRequest({ kind: "club", clubId: clubDetail.id }); setClubDetailId(null); }}>Generar historia del club</button></div>
          </section>
        </div>
      ) : null}

      {showBackTop ? (
        <button
          type="button"
          className="back-to-top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Volver arriba"
          title="Volver arriba"
        >
          ↑
        </button>
      ) : null}

      <div className="toast-stack" aria-live="polite">{toasts.map((toast) => <div className={`toast ${toast.kind}`} key={toast.id}>{toast.message}</div>)}</div>
    </>
  );
}
