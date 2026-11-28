"use client";

import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "@/lib/auth-client";
import { downloadBlob } from "@/lib/export";
import { compressImage } from "@/lib/image";
import { clubParticipations, formatPrice, uniqueCategories } from "@/lib/normalize";
import { emptyStanding, uid } from "@/lib/seed";
import {
  DEFAULT_BRAND_LOGO,
  type AppState,
  type AuditEntry,
  type CloudSnapshotMeta,
  type CloudStatus,
  type Club,
  type Competition,
  type Fixture,
  type Lead,
  type QualificationRange,
  type Sponsor,
  type Standing,
  type StatValue,
  type StoryRequest,
  type Tiebreaker,
} from "@/lib/types";

interface AdminPanelProps {
  state: AppState;
  authenticated: boolean;
  adminEmail: string | null;
  googleOAuthConfigured: boolean;
  authNotice: string | null;
  saving: boolean;
  readOnly: boolean;
  storageLabel: string;
  onLogin: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onLogout: () => Promise<void>;
  commit: (mutator: (state: AppState) => AppState) => void;
  onServerSync: (nextState: AppState, nextStorageLabel?: string) => void;
  onStory: (request: StoryRequest) => void;
  onExportJson: () => void;
  onExportHtml: () => void;
  onExportZip: () => void;
  onImport: (file: File) => void;
  onReset: () => void;
  notify: (message: string, kind?: "success" | "error" | "info") => void;
}

type AdminTab = "tablas" | "clubes" | "auspiciantes" | "agenda" | "leads" | "comercial" | "nube" | "respaldo";
const TABS: Array<[AdminTab, string]> = [
  ["tablas", "Tablas"],
  ["clubes", "Clubes"],
  ["auspiciantes", "Auspiciantes"],
  ["agenda", "Agenda"],
  ["leads", "Leads"],
  ["comercial", "Propuesta comercial"],
  ["nube", "Nube / BD"],
  ["respaldo", "Respaldo"],
];
const TIEBREAKERS: Tiebreaker[] = ["points", "wins", "draws", "losses", "played", "name"];
const TIEBREAKER_LABELS: Record<Tiebreaker, string> = {
  points: "Puntos",
  wins: "Ganados",
  draws: "Empates",
  losses: "Menos perdidos",
  played: "Partidos jugados",
  name: "Nombre",
};

function text(data: FormData, key: string): string {
  return String(data.get(key) ?? "").trim();
}

function optionalNumber(data: FormData, key: string): StatValue {
  const raw = text(data, key);
  if (!raw) return null;
  const value = Number(raw.replace(",", "."));
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function positiveNumber(value: string, fallback: number, minimum = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(minimum, Math.round(parsed)) : fallback;
}

function lines(value: string): string[] {
  return value.split("\n").map((item) => item.trim()).filter(Boolean);
}

const norm = (value: string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

function numOrNull(value: string | undefined): StatValue {
  if (value == null || value.trim() === "") return null;
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function mapCompetition(state: AppState, id: string, fn: (competition: Competition) => Competition): AppState {
  return { ...state, competitions: state.competitions.map((competition) => competition.id === id ? fn(competition) : competition) };
}

function mapGroup(state: AppState, competitionId: string, groupId: string, fn: (group: Competition["groups"][number]) => Competition["groups"][number]): AppState {
  return mapCompetition(state, competitionId, (competition) => ({
    ...competition,
    groups: competition.groups.map((group) => group.id === groupId ? fn(group) : group),
  }));
}

function mapStanding(
  state: AppState,
  competitionId: string,
  groupId: string,
  standingId: string,
  fn: (standing: Standing) => Standing,
): AppState {
  return mapGroup(state, competitionId, groupId, (group) => ({
    ...group,
    standings: group.standings.map((standing) => standing.id === standingId ? fn(standing) : standing),
  }));
}

export default function AdminPanel({
  state,
  authenticated,
  adminEmail,
  googleOAuthConfigured,
  authNotice,
  saving,
  readOnly,
  storageLabel,
  onLogin,
  onLogout,
  commit,
  onServerSync,
  onStory,
  onExportJson,
  onExportHtml,
  onExportZip,
  onImport,
  onReset,
  notify,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>("tablas");
  const [gmail, setGmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showGoogleSetup, setShowGoogleSetup] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [competitionId, setCompetitionId] = useState(state.competitions[0]?.id ?? "");
  const [clubId, setClubId] = useState(state.clubs[0]?.id ?? "");
  const [sponsorId, setSponsorId] = useState(state.sponsors[0]?.id ?? "");
  const [selectionGroupId, setSelectionGroupId] = useState("");
  const [selectionCategory, setSelectionCategory] = useState("Primera");
  const [selectionDraft, setSelectionDraft] = useState<string[] | null>(null);
  const [csvText, setCsvText] = useState("");
  const [importReport, setImportReport] = useState<string | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[] | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [leadsList, setLeadsList] = useState<Lead[] | null>(null);
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<CloudStatus | null>(null);
  const [cloudSnapshotsList, setCloudSnapshotsList] = useState<CloudSnapshotMeta[] | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [remoteUri, setRemoteUri] = useState("");
  const [remoteTest, setRemoteTest] = useState<{
    hostMasked: string;
    sslEnabled: boolean;
    latencyMs: number;
    hasExistingData: boolean;
    remoteSummary: { revision: number; clubs: number; competitions: number; sponsors: number } | null;
  } | null>(null);

  useEffect(() => {
    if (!state.competitions.some((item) => item.id === competitionId)) setCompetitionId(state.competitions[0]?.id ?? "");
    if (!state.clubs.some((item) => item.id === clubId)) setClubId(state.clubs[0]?.id ?? "");
    if (!state.sponsors.some((item) => item.id === sponsorId)) setSponsorId(state.sponsors[0]?.id ?? "");
  }, [state.competitions, state.clubs, state.sponsors, competitionId, clubId, sponsorId]);

  useEffect(() => {
    if (tab === "leads" && leadsList === null && !leadsLoading) {
      setLeadsLoading(true);
      adminFetch("/api/leads", { cache: "no-store" })
        .then(async (response) => {
          const data = (await response.json()) as { leads?: Lead[]; error?: string };
          if (!response.ok) throw new Error(data.error ?? "No se pudieron cargar las consultas.");
          setLeadsList(data.leads ?? []);
        })
        .catch((error: unknown) => notify(error instanceof Error ? error.message : "No se pudieron cargar las consultas.", "error"))
        .finally(() => setLeadsLoading(false));
    }
  }, [tab, leadsList, leadsLoading, notify]);

  const loadCloudData = async () => {
    setCloudLoading(true);
    try {
      const [statusResp, snapsResp] = await Promise.all([
        adminFetch("/api/cloud", { cache: "no-store" }),
        adminFetch("/api/cloud/snapshots", { cache: "no-store" }),
      ]);
      const statusData = (await statusResp.json()) as CloudStatus & { error?: string };
      const snapsData = (await snapsResp.json()) as { snapshots?: CloudSnapshotMeta[]; error?: string };
      if (!statusResp.ok) throw new Error(statusData.error ?? "No se pudo consultar el estado de la nube.");
      if (!snapsResp.ok) throw new Error(snapsData.error ?? "No se pudieron listar los respaldos.");
      setCloudStatus(statusData);
      setCloudSnapshotsList(snapsData.snapshots ?? []);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Error al consultar la base de datos.", "error");
    } finally {
      setCloudLoading(false);
    }
  };

  useEffect(() => {
    if (authenticated && tab === "nube" && cloudStatus === null && !cloudLoading) {
      void loadCloudData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, tab]);

  const activeSelectionCompetitionId = state.competitions.find((item) => item.id === competitionId)?.id;
  useEffect(() => {
    setSelectionGroupId("");
    setSelectionDraft(null);
    const item = state.competitions.find((x) => x.id === activeSelectionCompetitionId);
    setSelectionCategory(item?.category || "Primera");
  }, [activeSelectionCompetitionId, state.competitions]);

  const competition = useMemo(
    () => state.competitions.find((item) => item.id === competitionId) ?? state.competitions[0],
    [state.competitions, competitionId],
  );
  const club = useMemo(() => state.clubs.find((item) => item.id === clubId) ?? state.clubs[0], [state.clubs, clubId]);
  const sponsor = useMemo(() => state.sponsors.find((item) => item.id === sponsorId) ?? state.sponsors[0], [state.sponsors, sponsorId]);
  const allCategories = useMemo(
    () => [...new Set([...state.competitions.map((item) => item.category), ...state.competitions.flatMap((item) => item.groups.flatMap((group) => group.standings.map((row) => row.category))), ...state.clubs.flatMap((item) => item.categories)])].filter(Boolean),
    [state],
  );

  const selectionGroup = useMemo(
    () => competition?.groups.find((group) => group.id === selectionGroupId) ?? competition?.groups[0],
    [competition, selectionGroupId],
  );
  const selectionGroupCategory = selectionGroup?.categoryId ? competition?.categories.find((cat) => cat.id === selectionGroup.categoryId)?.name : undefined;
  const selectionCategoryTrimmed = selectionGroupCategory ?? (selectionCategory.trim() || "Primera");
  const selectionCurrentIds = useMemo(
    () => (selectionGroup ? selectionGroup.standings.filter((row) => row.category === selectionCategoryTrimmed).map((row) => row.clubId) : []),
    [selectionGroup, selectionCategoryTrimmed],
  );
  const selectionIds = selectionDraft ?? selectionCurrentIds;

  function toggleClubSelection(clubIdToToggle: string) {
    setSelectionDraft((current) => {
      const base = current ?? selectionCurrentIds;
      return base.includes(clubIdToToggle) ? base.filter((id) => id !== clubIdToToggle) : [...base, clubIdToToggle];
    });
  }

  function applySelection() {
    if (!competition || !selectionGroup) return;
    const cat = selectionCategoryTrimmed;
    const current = new Set(selectionCurrentIds);
    const target = new Set(selectionIds);
    const added = [...target].filter((id) => !current.has(id));
    const removed = [...current].filter((id) => !target.has(id));
    if (removed.length && !window.confirm(`Se quitarán ${removed.length} participaciones de «${selectionGroup.name}» (${cat}). Las estadísticas de esas filas se borrarán. ¿Continuar?`)) return;
    const competitionIdToEdit = competition.id;
    const groupIdToEdit = selectionGroup.id;
    commit((currentState) => ({
      ...currentState,
      competitions: currentState.competitions.map((item) => item.id === competitionIdToEdit ? {
        ...item,
        groups: item.groups.map((group) => group.id === groupIdToEdit ? {
          ...group,
          standings: [
            ...group.standings.filter((row) => !(row.category === cat && removed.includes(row.clubId))),
            ...added.map((id) => emptyStanding(id, cat)),
          ],
        } : group),
      } : item),
    }));
    setSelectionDraft(null);
    notify(`Modo selección aplicado en «${selectionGroup.name}»: ${added.length} altas, ${removed.length} bajas.`, "success");
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError(null);
    const cleanEmail = gmail.trim().toLowerCase();
    if (!cleanEmail.endsWith("@gmail.com")) {
      const msg = "Solo se permite el acceso con una cuenta de Gmail (@gmail.com).";
      setLoginError(msg);
      notify(msg, "error");
      return;
    }
    setLoggingIn(true);
    try {
      const result = await onLogin(cleanEmail, password);
      if (!result.ok) {
        const msg = result.error || "Acceso denegado. Verificá tu cuenta de Gmail autorizada y la clave.";
        setLoginError(msg);
        notify(msg, "error");
      } else {
        setPassword("");
        setLoginError(null);
        notify("Acceso privado habilitado.", "success");
      }
    } finally {
      setLoggingIn(false);
    }
  }

  async function upload(kind: "club" | "sponsor" | "brand", id: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const result = await compressImage(file, kind === "brand" ? 800 : 512, kind === "brand" ? 500_000 : 350_000);
      if (kind === "brand") {
        commit((current) => ({ ...current, settings: { ...current.settings, logo: result.dataUrl, logoNotice: "Logo oficial cargado. Se conserva la proporción original." } }));
      } else if (kind === "club") {
        commit((current) => ({ ...current, clubs: current.clubs.map((item) => item.id === id ? { ...item, crest: result.dataUrl } : item) }));
      } else {
        commit((current) => ({ ...current, sponsors: current.sponsors.map((item) => item.id === id ? { ...item, logo: result.dataUrl } : item) }));
      }
      notify(`Imagen comprimida y guardada (${Math.round(result.bytes / 1024)} KB).`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo cargar la imagen.", "error");
    } finally {
      event.target.value = "";
    }
  }

  if (!authenticated) {
    return (
      <section className="panel" style={{ maxWidth: 540, margin: "40px auto" }}>
        <p className="section-kicker">Administración · Acceso exclusivo Gmail</p>
        <h2 className="section-title">Acceso privado</h2>
        <p className="section-lead">
          El acceso al panel administrativo está restringido únicamente a la cuenta de Gmail habilitada por la administración.
        </p>

        <div className="gmail-lock-pill">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <span>Acceso protegido exclusivamente para cuenta Gmail autorizada</span>
        </div>

        {authNotice ? <div className="notice error" style={{ marginTop: 14 }}>{authNotice}</div> : null}
        {loginError ? <div className="notice error" style={{ marginTop: 14 }}>{loginError}</div> : null}

        <div style={{ marginTop: 18 }}>
          {googleOAuthConfigured ? (
            <a href="/api/auth/google" className="btn google-btn full">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
                <path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.1z" />
                <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z" />
              </svg>
              <span>Continuar con Google (Gmail)</span>
            </a>
          ) : (
            <>
              <button
                type="button"
                className="btn google-btn full"
                onClick={() => setShowGoogleSetup((prev) => !prev)}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z" />
                  <path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.1z" />
                  <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z" />
                </svg>
                <span>Continuar con Google OAuth (configuración pendiente)</span>
              </button>
              {showGoogleSetup ? (
                <div className="notice warn" style={{ marginTop: 12 }}>
                  <strong>Cómo activar el botón directo de Google OAuth:</strong> definí <code>GOOGLE_CLIENT_ID</code> y <code>GOOGLE_CLIENT_SECRET</code> en las variables de entorno del servidor y autorizá el URI de redirección <code>/api/auth/google/callback</code> en Google Cloud Console.
                </div>
              ) : null}
              <div className="login-divider"><span>Acceso Gmail verificado</span></div>
              <form className="form-grid" onSubmit={(event) => void submitLogin(event)}>
                <div className="field full">
                  <label className="label" htmlFor="admin-gmail">Cuenta Gmail</label>
                  <input
                    id="admin-gmail"
                    className="input"
                    type="email"
                    autoComplete="email"
                    placeholder="tu-cuenta@gmail.com"
                    value={gmail}
                    onChange={(event) => setGmail(event.target.value)}
                    required
                  />
                  <span className="hint">Ingresá tu cuenta @gmail.com autorizada.</span>
                </div>
                <div className="field full">
                  <label className="label" htmlFor="admin-password">Clave de verificación</label>
                  <input
                    id="admin-password"
                    className="input"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </div>
                <button className="btn btn-primary full" type="submit" disabled={loggingIn}>
                  {loggingIn ? "Verificando cuenta Gmail…" : "Ingresar"}
                </button>
              </form>
            </>
          )}
        </div>
        <div className="notice info" style={{ marginTop: 16 }}>
          Verificación estricta en servidor · sesión firmada en cookie HttpOnly.
          <div className="hint" style={{ marginTop: 4 }}>{storageLabel}</div>
        </div>
      </section>
    );
  }

  function importCsv() {
    const data = csvText.trim();
    if (!data) { notify("Pegá o cargá el contenido del CSV.", "error"); return; }
    if (!competition) { notify("Elegí una competición.", "error"); return; }
    const targetGroupId = selectionGroup?.id ?? competition.groups[0]?.id;
    const group = competition.groups.find((item) => item.id === targetGroupId);
    if (!group) { notify("Esta competición no tiene grupos todavía.", "error"); return; }
    const category = selectionCategoryTrimmed;
    const sep = data.split("\n")[0].includes(";") ? ";" : ",";
    const rows = data.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const KEYWORDS = {
      club: ["club", "equipo"],
      categoria: ["categoria", "categoría", "cat"],
      pj: ["pj", "jugados", "partidos"],
      g: ["g", "ganados"],
      e: ["e", "empates"],
      p: ["p", "perdidos"],
      ptos: ["ptos", "puntos", "pts"],
    };
    const firstCells = (rows[0]?.split(sep) ?? []).map((cell) => cell.trim().toLowerCase());
    const findCol = (names: string[]) => firstCells.findIndex((cell) => names.includes(cell));
    const headerCols = {
      club: findCol(KEYWORDS.club),
      categoria: findCol(KEYWORDS.categoria),
      pj: findCol(KEYWORDS.pj),
      g: findCol(KEYWORDS.g),
      e: findCol(KEYWORDS.e),
      p: findCol(KEYWORDS.p),
      ptos: findCol(KEYWORDS.ptos),
    };
    const hasHeader = headerCols.club !== -1;
    // Sin encabezado se asume: Club;PJ;G;E;P;PTOS (la categoría la fija el grupo destino).
    const col = hasHeader
      ? headerCols
      : { club: 0, categoria: -1, pj: 1, g: 2, e: 3, p: 4, ptos: 5 };
    const cell = (cols: string[], index: number) => (index >= 0 && index < cols.length ? cols[index]?.trim() ?? "" : "");
    const byName = new Map(state.clubs.map((club) => [norm(club.name), club]));
    const created: Standing[] = [];
    const updates: Array<{ id: string; fields: Partial<Standing> }> = [];
    const problems: string[] = [];
    for (const line of rows.slice(hasHeader ? 1 : 0)) {
      const cols = line.split(sep).map((cellRaw) => cellRaw.trim());
      const clubName = cell(cols, col.club);
      const rowCategory = cell(cols, col.categoria) || category;
      const club = clubName ? byName.get(norm(clubName)) : undefined;
      if (!club) { problems.push(`Sin coincidencia: ${clubName || "(fila vacía)"}`); continue; }
      const fields = { played: numOrNull(cell(cols, col.pj)), wins: numOrNull(cell(cols, col.g)), draws: numOrNull(cell(cols, col.e)), losses: numOrNull(cell(cols, col.p)), points: numOrNull(cell(cols, col.ptos)) };
      const existing = group.standings.find((row) => row.clubId === club.id && row.category === rowCategory);
      if (existing) updates.push({ id: existing.id, fields });
      else created.push({ ...emptyStanding(club.id, rowCategory), ...fields });
    }
    if (!created.length && !updates.length) {
      setImportReport(problems.length ? problems.join("\n") : "No se encontraron filas válidas.");
      notify("CSV sin filas aplicables. Revisá los nombres de los clubes.", "error");
      return;
    }
    const competitionIdToEdit = competition.id;
    const groupIdToEdit = group.id;
    commit((current) => ({
      ...current,
      competitions: current.competitions.map((item) => item.id === competitionIdToEdit ? {
        ...item,
        groups: item.groups.map((g) => g.id === groupIdToEdit ? {
          ...g,
          standings: [
            ...g.standings.map((row) => {
              const update = updates.find((item) => item.id === row.id);
              return update ? { ...row, ...update.fields } : row;
            }),
            ...created,
          ],
        } : g),
      } : item),
    }));
    const report = [
      `Importación completada en «${group.name}» (${category}): ${created.length} altas, ${updates.length} actualizaciones, ${problems.length} sin coincidencia.`,
      ...problems,
    ].join("\n");
    setImportReport(report);
    notify(`CSV importado: ${created.length} altas, ${updates.length} actualizaciones.`, "success");
  }

  function readCsvFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result ?? ""));
    reader.readAsText(file, "utf-8");
    event.target.value = "";
  }

  function downloadCsvTemplate() {
    if (!competition) return;
    const targetGroup = selectionGroup ?? competition.groups[0];
    const cat = selectionCategoryTrimmed;
    const header = "Club;Categoría;PJ;G;E;P;PTOS";
    const sampleRows = targetGroup && targetGroup.standings.length
      ? targetGroup.standings.map((row) => {
        const clubName = state.clubs.find((item) => item.id === row.clubId)?.name ?? "Club";
        return `${clubName};${row.category};${row.played ?? ""};${row.wins ?? ""};${row.draws ?? ""};${row.losses ?? ""};${row.points ?? ""}`;
      })
      : state.clubs.slice(0, 6).map((item) => `${item.name};${cat};;;;;`);
    const csv = [header, ...sampleRows].join("\n");
    const safeName = `${competition.name}-${targetGroup?.name ?? "tabla"}`.replace(/[^a-zA-Z0-9_-]+/g, "_");
    downloadBlob(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), `Plantilla-${safeName}.csv`);
    notify("Plantilla CSV descargada. Completala en Excel o Google Sheets y volvela a importar.", "success");
  }

  function recordMatchResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!competition) return;
    const data = new FormData(event.currentTarget);
    const groupId = text(data, "groupId") || selectionGroup?.id || competition.groups[0]?.id;
    const homeId = text(data, "homeClubId");
    const awayId = text(data, "awayClubId");
    const outcome = text(data, "outcome"); // "home" | "draw" | "away"
    const homeBonus = positiveNumber(text(data, "homeBonus"), 0, 0);
    const awayBonus = positiveNumber(text(data, "awayBonus"), 0, 0);
    if (!groupId || !homeId || !awayId) { notify("Elegí grupo, club local y club visitante.", "error"); return; }
    if (homeId === awayId) { notify("El club local y el visitante deben ser distintos.", "error"); return; }
    const group = competition.groups.find((item) => item.id === groupId);
    if (!group) return;
    const groupCat = group.categoryId ? competition.categories.find((cat) => cat.id === group.categoryId)?.name : undefined;
    const category = groupCat || text(data, "category") || selectionCategoryTrimmed;

    const homePointsAdd = (outcome === "home" ? 4 : outcome === "draw" ? 2 : 0) + Math.min(homeBonus, 2);
    const awayPointsAdd = (outcome === "away" ? 4 : outcome === "draw" ? 2 : 0) + Math.min(awayBonus, 2);

    const applyToClub = (rows: Standing[], targetClubId: string, isWin: boolean, isDraw: boolean, isLoss: boolean, ptsAdd: number): Standing[] => {
      const idx = rows.findIndex((row) => row.clubId === targetClubId && row.category === category);
      if (idx === -1) {
        return [
          ...rows,
          {
            ...emptyStanding(targetClubId, category),
            played: 1,
            wins: isWin ? 1 : 0,
            draws: isDraw ? 1 : 0,
            losses: isLoss ? 1 : 0,
            points: ptsAdd,
          },
        ];
      }
      return rows.map((row, index) => index !== idx ? row : {
        ...row,
        played: (row.played ?? 0) + 1,
        wins: (row.wins ?? 0) + (isWin ? 1 : 0),
        draws: (row.draws ?? 0) + (isDraw ? 1 : 0),
        losses: (row.losses ?? 0) + (isLoss ? 1 : 0),
        points: (row.points ?? 0) + ptsAdd,
      });
    };

    const compIdToEdit = competition.id;
    commit((current) => mapGroup(current, compIdToEdit, groupId, (g) => {
      let nextRows = applyToClub(g.standings, homeId, outcome === "home", outcome === "draw", outcome === "away", homePointsAdd);
      nextRows = applyToClub(nextRows, awayId, outcome === "away", outcome === "draw", outcome === "home", awayPointsAdd);
      return { ...g, standings: nextRows };
    }));
    const homeName = state.clubs.find((item) => item.id === homeId)?.name ?? "Local";
    const awayName = state.clubs.find((item) => item.id === awayId)?.name ?? "Visitante";
    notify(`Partido cargado en «${group.name}»: ${homeName} (+${homePointsAdd} pts) vs ${awayName} (+${awayPointsAdd} pts).`, "success");
    event.currentTarget.reset();
  }

  function copyStandingToGroup(compId: string, fromGroupId: string, standingId: string, toGroupId: string) {
    if (!toGroupId || toGroupId === fromGroupId) return;
    const comp = competition;
    const row = comp?.groups.find((g) => g.id === fromGroupId)?.standings.find((item) => item.id === standingId);
    if (!row) return;
    commit((current) => mapGroup(current, compId, toGroupId, (group) => ({
      ...group,
      standings: [...group.standings, { ...row, id: uid("row") }],
    })));
    const target = comp?.groups.find((g) => g.id === toGroupId)?.name ?? "otro grupo";
    notify(`Participación copiada a «${target}» con la misma categoría y estadísticas.`, "success");
  }

  function createFixture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fixture: Fixture = {
      id: uid("fixture"),
      date: text(data, "date"),
      time: text(data, "time"),
      competition: text(data, "competition"),
      round: text(data, "round"),
      description: text(data, "description"),
      venue: text(data, "venue"),
    };
    if (!fixture.date && !fixture.description) { notify("Cargá al menos la fecha o los partidos.", "error"); return; }
    commit((current) => ({ ...current, agenda: [...current.agenda, fixture] }));
    event.currentTarget.reset();
    notify("Fecha agregada a la agenda.", "success");
  }

  function deleteFixture(id: string) {
    if (!window.confirm("¿Eliminar esta fecha de la agenda?")) return;
    commit((current) => ({ ...current, agenda: current.agenda.filter((item) => item.id !== id) }));
    notify("Fecha eliminada de la agenda.", "success");
  }

  async function loadAudit() {
    setAuditLoading(true);
    try {
      const response = await adminFetch("/api/audit", { cache: "no-store" });
      const data = (await response.json()) as { entries?: AuditEntry[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo cargar el registro.");
      setAuditEntries(data.entries ?? []);
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo cargar el registro.", "error");
    } finally {
      setAuditLoading(false);
    }
  }

  async function deleteLead(id: string) {
    if (!window.confirm("¿Eliminar esta consulta comercial?")) return;
    try {
      const response = await adminFetch("/api/leads", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      if (!response.ok) throw new Error("No se pudo eliminar.");
      setLeadsList((current) => (current ?? []).filter((lead) => lead.id !== id));
      notify("Consulta eliminada.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo eliminar.", "error");
    }
  }

  async function syncCloudNow() {
    setCloudBusy(true);
    try {
      const response = await adminFetch("/api/cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync" }),
      });
      const data = (await response.json()) as { status?: CloudStatus; state?: AppState; error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo sincronizar.");
      if (data.status) setCloudStatus(data.status);
      if (data.state) onServerSync(data.state, data.status?.storageLabel);
      await loadCloudData();
      notify("Base de datos sincronizada y punto de restauración guardado en la nube.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Error al sincronizar.", "error");
    } finally {
      setCloudBusy(false);
    }
  }

  async function createSnapshotNow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCloudBusy(true);
    try {
      const response = await adminFetch("/api/cloud/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", label: snapshotLabel.trim() || "Punto de restauración manual" }),
      });
      const data = (await response.json()) as { snapshots?: CloudSnapshotMeta[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo crear el punto de restauración.");
      setCloudSnapshotsList(data.snapshots ?? []);
      setSnapshotLabel("");
      void loadCloudData();
      notify("Punto de restauración guardado en la nube.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo crear el punto.", "error");
    } finally {
      setCloudBusy(false);
    }
  }

  async function restoreSnapshotNow(snap: CloudSnapshotMeta) {
    if (!window.confirm(`¿Restaurar el respaldo «${snap.label}» (rev ${snap.revision})? Se guardará automáticamente una copia de seguridad del estado actual antes de restaurar.`)) return;
    setCloudBusy(true);
    try {
      const response = await adminFetch("/api/cloud/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", id: snap.id }),
      });
      const data = (await response.json()) as { state?: AppState; snapshots?: CloudSnapshotMeta[]; storageLabel?: string; error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo restaurar el respaldo.");
      if (data.state) onServerSync(data.state, data.storageLabel);
      if (data.snapshots) setCloudSnapshotsList(data.snapshots);
      void loadCloudData();
      notify(`Estado restaurado desde «${snap.label}».`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo restaurar.", "error");
    } finally {
      setCloudBusy(false);
    }
  }

  async function deleteSnapshotNow(id: string) {
    if (!window.confirm("¿Eliminar este punto de restauración de la nube?")) return;
    setCloudBusy(true);
    try {
      const response = await adminFetch("/api/cloud/snapshots", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = (await response.json()) as { snapshots?: CloudSnapshotMeta[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo eliminar.");
      if (data.snapshots) setCloudSnapshotsList(data.snapshots);
      notify("Punto de restauración eliminado.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo eliminar.", "error");
    } finally {
      setCloudBusy(false);
    }
  }

  async function testRemoteConnection() {
    setCloudBusy(true);
    setRemoteTest(null);
    try {
      const response = await adminFetch("/api/cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", uri: remoteUri }),
      });
      const data = (await response.json()) as {
        hostMasked?: string;
        sslEnabled?: boolean;
        latencyMs?: number;
        hasExistingData?: boolean;
        remoteSummary?: { revision: number; clubs: number; competitions: number; sponsors: number } | null;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? "No se pudo conectar a la base externa.");
      setRemoteTest({
        hostMasked: data.hostMasked ?? "",
        sslEnabled: Boolean(data.sslEnabled),
        latencyMs: data.latencyMs ?? 0,
        hasExistingData: Boolean(data.hasExistingData),
        remoteSummary: data.remoteSummary ?? null,
      });
      notify(`Conexión exitosa a ${data.hostMasked} (${data.latencyMs} ms).`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo conectar.", "error");
    } finally {
      setCloudBusy(false);
    }
  }

  async function connectExternalDatabase(direction: "push" | "pull") {
    const confirmMsg = direction === "pull"
      ? "¿Conectar esta nube externa y traer los datos que ya están guardados en ella?"
      : "¿Conectar esta nube externa y subir todos tus datos actuales de PickandGo a esa base?";
    if (!window.confirm(confirmMsg)) return;
    setCloudBusy(true);
    try {
      const response = await adminFetch("/api/cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect", uri: remoteUri, direction }),
      });
      const data = (await response.json()) as { state?: AppState; storageLabel?: string; status?: CloudStatus; error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo activar la nube externa.");
      if (data.status) setCloudStatus(data.status);
      if (data.state) onServerSync(data.state, data.storageLabel);
      setRemoteUri("");
      setRemoteTest(null);
      await loadCloudData();
      notify("¡Base de datos externa en la nube activada! Todos tus cambios ya se guardan en tiempo real.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo conectar la nube externa.", "error");
    } finally {
      setCloudBusy(false);
    }
  }

  async function disconnectExternalDatabase() {
    if (!window.confirm("¿Desconectar la base externa y volver a la base PostgreSQL del servidor? Tus datos quedarán copiados localmente.")) return;
    setCloudBusy(true);
    try {
      const response = await adminFetch("/api/cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disconnect" }),
      });
      const data = (await response.json()) as { state?: AppState; storageLabel?: string; status?: CloudStatus; error?: string };
      if (!response.ok) throw new Error(data.error ?? "No se pudo desconectar.");
      if (data.status) setCloudStatus(data.status);
      if (data.state) onServerSync(data.state, data.storageLabel);
      await loadCloudData();
      notify("Nube externa desconectada. Volviste a la base PostgreSQL del servidor.", "info");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Error al desconectar.", "error");
    } finally {
      setCloudBusy(false);
    }
  }

  function createCompetition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = text(data, "name");
    if (!name) return;
    const id = uid("comp");
    const categoryNames = lines(text(data, "categories"));
    const zoneNames = lines(text(data, "zones"));
    const zones = zoneNames.length ? zoneNames : ["Tabla general"];
    const cats = categoryNames.map((catName, index) => ({ id: uid("cat"), name: catName, order: index }));
    const seededGroups = cats.length
      ? cats.flatMap((cat, catIndex) => zones.map((zoneName, zoneIndex) => ({ id: uid("group"), name: zoneName, order: catIndex * zones.length + zoneIndex, categoryId: cat.id, standings: [] })))
      : zones.map((zoneName, index) => ({ id: uid("group"), name: zoneName, order: index, categoryId: null, standings: [] }));
    commit((current) => ({
      ...current,
      competitions: [...current.competitions, {
        id,
        name,
        season: text(data, "season") || "Temporada pendiente de confirmación",
        category: text(data, "category") || "Sin categoría asignada",
        description: text(data, "description"),
        dataStatus: text(data, "dataStatus") || "Pendiente de tabla oficial",
        categories: cats,
        groups: seededGroups,
        qualificationSpots: positiveNumber(text(data, "spots"), 3),
        qualificationColor: text(data, "color") || "#d6ad48",
        ranges: [{ id: uid("range"), from: 1, to: positiveNumber(text(data, "spots"), 3), color: text(data, "color") || "#d6ad48", label: "Clasificación" }],
        tiebreakers: ["points", "wins", "draws", "name"],
        sources: lines(text(data, "sources")),
      }],
    }));
    setCompetitionId(id);
    event.currentTarget.reset();
    notify("Competición creada." + (cats.length ? ` ${cats.length} categorías × ${zones.length} zonas.` : ""), "success");
  }

  function updateCompetition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!competition) return;
    const data = new FormData(event.currentTarget);
    const tiebreakers = ["first", "second", "third"].map((key) => text(data, key) as Tiebreaker).filter((item) => TIEBREAKERS.includes(item));
    const wantedNames = lines(text(data, "categories"));
    const previous = competition.categories;
    const byName = new Map(previous.map((cat) => [norm(cat.name), cat]));
    const nextCategories = wantedNames.map((name, index) => {
      const existing = byName.get(norm(name));
      return existing ? { ...existing, name, order: index } : { id: uid("cat"), name, order: index };
    });
    const nextIds = new Set(nextCategories.map((cat) => cat.id));
    commit((current) => mapCompetition(current, competition.id, (item) => ({
      ...item,
      name: text(data, "name") || item.name,
      season: text(data, "season"),
      category: text(data, "category"),
      description: text(data, "description"),
      dataStatus: text(data, "dataStatus"),
      categories: nextCategories,
      groups: item.groups.map((group) => group.categoryId && !nextIds.has(group.categoryId) ? { ...group, categoryId: null } : group),
      qualificationSpots: positiveNumber(text(data, "spots"), item.qualificationSpots),
      qualificationColor: text(data, "color"),
      tiebreakers: tiebreakers.length ? [...tiebreakers, "name" as Tiebreaker] : item.tiebreakers,
      sources: lines(text(data, "sources")),
    })));
    notify("Competición actualizada.", "success");
  }

  function deleteCompetition() {
    if (!competition) return;
    const rows = competition.groups.reduce((total, group) => total + group.standings.length, 0);
    if (!window.confirm(`¿Eliminar «${competition.name}»? Se borrarán sus ${competition.groups.length} grupos y ${rows} participaciones. Los clubes y las demás competiciones no se modificarán.`)) return;
    const deletedId = competition.id;
    commit((current) => ({ ...current, competitions: current.competitions.filter((item) => item.id !== deletedId) }));
    notify("Competición eliminada.", "success");
  }

  function addGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!competition) return;
    const data = new FormData(event.currentTarget);
    const name = text(data, "name");
    if (!name) return;
    const categoryId = text(data, "categoryId") || null;
    commit((current) => mapCompetition(current, competition.id, (item) => ({
      ...item,
      groups: [...item.groups, { id: uid("group"), name, order: item.groups.length, categoryId, standings: [] }],
    })));
    event.currentTarget.reset();
    notify("Grupo o zona creado.", "success");
  }

  function setGroupCategory(groupId: string, categoryId: string) {
    if (!competition) return;
    commit((current) => mapGroup(current, competition.id, groupId, (group) => ({ ...group, categoryId: categoryId || null })));
    notify("Categoría de la tabla actualizada.", "success");
  }

  function renameGroup(groupId: string, name: string) {
    if (!competition || !name.trim()) return;
    commit((current) => mapGroup(current, competition.id, groupId, (group) => ({ ...group, name: name.trim() })));
  }

  function deleteGroup(groupId: string, name: string) {
    if (!competition || !window.confirm(`¿Eliminar «${name}» y sus participaciones de esta competición?`)) return;
    commit((current) => mapCompetition(current, competition.id, (item) => ({ ...item, groups: item.groups.filter((group) => group.id !== groupId) })));
  }

  function assignClub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const targetCompetitionId = text(data, "competitionId");
    const groupId = text(data, "groupId");
    const targetClubId = text(data, "clubId");
    const category = text(data, "category") || "Primera";
    const target = state.competitions.find((item) => item.id === targetCompetitionId);
    const group = target?.groups.find((item) => item.id === groupId);
    if (!target || !group || !targetClubId) { notify("Completá competición, categoría, grupo y club.", "error"); return; }
    const groupCategoryName = group.categoryId ? target.categories.find((cat) => cat.id === group.categoryId)?.name : undefined;
    const effectiveCategory = groupCategoryName ?? category;
    if (group.standings.some((row) => row.clubId === targetClubId && row.category === effectiveCategory)) {
      notify("Ese club ya participa en esa categoría y grupo.", "error");
      return;
    }
    commit((current) => mapGroup(current, target.id, group.id, (item) => ({
      ...item,
      standings: [...item.standings, emptyStanding(targetClubId, effectiveCategory)],
    })));
    setCompetitionId(target.id);
    notify("Club agregado a la tabla seleccionada con estadísticas pendientes.", "success");
  }

  type NumericStandingKey = "manualRank" | "played" | "wins" | "draws" | "losses" | "points";
  function updateStat(compId: string, groupId: string, standingId: string, key: NumericStandingKey, value: string) {
    const parsed = value.trim() === "" ? null : Number(value);
    const next = parsed == null ? null : Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
    commit((current) => mapStanding(current, compId, groupId, standingId, (row) => ({ ...row, [key]: next })));
  }

  function updateCategory(compId: string, groupId: string, standingId: string, value: string) {
    commit((current) => mapStanding(current, compId, groupId, standingId, (row) => ({ ...row, category: value })));
  }

  function removeStanding(compId: string, groupId: string, standingId: string) {
    commit((current) => mapGroup(current, compId, groupId, (group) => ({ ...group, standings: group.standings.filter((row) => row.id !== standingId) })));
  }

  function moveStanding(compId: string, fromGroupId: string, standingId: string, toGroupId: string) {
    commit((current) => {
      const comp = current.competitions.find((item) => item.id === compId);
      const row = comp?.groups.find((group) => group.id === fromGroupId)?.standings.find((item) => item.id === standingId);
      if (!row) return current;
      const without = mapGroup(current, compId, fromGroupId, (group) => ({ ...group, standings: group.standings.filter((item) => item.id !== standingId) }));
      return mapGroup(without, compId, toGroupId, (group) => ({ ...group, standings: [...group.standings, row] }));
    });
  }

  function updateRange(rangeId: string, patch: Partial<QualificationRange>) {
    if (!competition) return;
    commit((current) => mapCompetition(current, competition.id, (item) => ({
      ...item,
      ranges: item.ranges.map((range) => range.id === rangeId ? { ...range, ...patch } : range),
    })));
  }

  function createClub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = text(data, "name");
    if (!name) return;
    const id = uid("club");
    const nextClub: Club = {
      id,
      name,
      crest: null,
      city: text(data, "city"),
      venue: text(data, "venue"),
      categories: lines(text(data, "categories")),
      info: text(data, "info"),
      sourceUrl: text(data, "sourceUrl"),
    };
    commit((current) => ({ ...current, clubs: [...current.clubs, nextClub] }));
    setClubId(id);
    event.currentTarget.reset();
    notify("Club creado. Ya puede asignarse a cualquier competición, categoría y grupo.", "success");
  }

  function updateClub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!club) return;
    const data = new FormData(event.currentTarget);
    commit((current) => ({
      ...current,
      clubs: current.clubs.map((item) => item.id === club.id ? {
        ...item,
        name: text(data, "name") || item.name,
        city: text(data, "city"),
        venue: text(data, "venue"),
        categories: lines(text(data, "categories")),
        info: text(data, "info"),
        sourceUrl: text(data, "sourceUrl"),
      } : item),
    }));
    notify("Ficha del club actualizada.", "success");
  }

  function deleteClub() {
    if (!club) return;
    const parts = clubParticipations(club.id, state);
    if (!window.confirm(`¿Eliminar «${club.name}»? Se quitarán ${parts.length} filas de estadísticas donde participa. Las competiciones, grupos, categorías y estadísticas de otros clubes se conservan.`)) return;
    const deletedId = club.id;
    commit((current) => ({
      ...current,
      clubs: current.clubs.filter((item) => item.id !== deletedId),
      competitions: current.competitions.map((item) => ({
        ...item,
        groups: item.groups.map((group) => ({ ...group, standings: group.standings.filter((row) => row.clubId !== deletedId) })),
      })),
    }));
    notify("Club eliminado sin borrar otras competiciones.", "success");
  }

  function createSponsor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = text(data, "name");
    if (!name) return;
    const id = uid("sponsor");
    const nextSponsor: Sponsor = {
      id,
      name,
      logo: null,
      description: text(data, "description"),
      website: text(data, "website"),
      plan: text(data, "plan") || "Información pendiente",
      active: true,
    };
    commit((current) => ({ ...current, sponsors: [...current.sponsors, nextSponsor] }));
    setSponsorId(id);
    event.currentTarget.reset();
    notify("Auspiciante creado.", "success");
  }

  function updateSponsor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sponsor) return;
    const data = new FormData(event.currentTarget);
    commit((current) => ({
      ...current,
      sponsors: current.sponsors.map((item) => item.id === sponsor.id ? {
        ...item,
        name: text(data, "name") || item.name,
        description: text(data, "description"),
        website: text(data, "website"),
        plan: text(data, "plan"),
        active: data.get("active") === "on",
      } : item),
    }));
    notify("Auspiciante actualizado.", "success");
  }

  function deleteSponsor() {
    if (!sponsor || !window.confirm(`¿Eliminar la marca «${sponsor.name}»?`)) return;
    const deletedId = sponsor.id;
    commit((current) => ({ ...current, sponsors: current.sponsors.filter((item) => item.id !== deletedId) }));
    notify("Auspiciante eliminado.", "success");
  }

  function updateCommercial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    commit((current) => ({
      ...current,
      commercial: {
        ...current.commercial,
        discountPercent: positiveNumber(text(data, "discount"), current.commercial.discountPercent),
        minimumMonths: positiveNumber(text(data, "minimumMonths"), 6, 6),
        contact: text(data, "contact"),
        priceStatus: text(data, "priceStatus"),
        conditions: lines(text(data, "conditions")),
      },
    }));
    notify("Condiciones comerciales actualizadas.", "success");
  }

  function updatePlan(planId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    commit((current) => ({
      ...current,
      commercial: {
        ...current.commercial,
        plans: current.commercial.plans.map((plan) => plan.id === planId ? {
          ...plan,
          name: text(data, "name") || plan.name,
          listPrice: optionalNumber(data, "listPrice"),
          promoPrice: optionalNumber(data, "promoPrice"),
          currency: text(data, "currency") || plan.currency,
          durationMonths: positiveNumber(text(data, "durationMonths"), 6, 6),
          publicationFrequencyDays: text(data, "frequency") ? positiveNumber(text(data, "frequency"), 15, 1) : null,
          benefits: lines(text(data, "benefits")),
        } : plan),
      },
    }));
    notify("Plan actualizado. La frecuencia de publicaciones no modifica la duración del contrato.", "success");
  }

  return (
    <div className="admin-shell">
      <aside className="admin-nav" aria-label="Secciones de administración">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>
        ))}
        <div className="divider" />
        {adminEmail ? (
          <div className="admin-account-badge" title={`Sesión verificada: ${adminEmail}`}>
            <span className="admin-account-label">Gmail autorizado</span>
            <span className="admin-account-email">{adminEmail}</span>
          </div>
        ) : null}
        <button type="button" onClick={() => void onLogout()}>Cerrar sesión</button>
        <div className="hint" style={{ padding: "6px 13px" }}>{saving ? "Guardando…" : readOnly ? "Modo local" : "Cambios guardados"}</div>
      </aside>

      <div className="admin-content">
        {readOnly ? <div className="notice warn" style={{ marginBottom: 16 }}>La base de datos no está disponible. Los cambios se conservan en la caché local y podrán reenviarse al recuperar la conexión.</div> : null}

        {tab === "tablas" ? (
          <>
            <section className="admin-card">
              <div className="admin-card-head">
                <div><h3>Competiciones</h3><p className="panel-sub">Creá, editá o eliminá torneos sin borrar clubes de otras tablas.</p></div>
                <span className="tag gold">{state.competitions.length} competiciones</span>
              </div>
              <div className="toolbar-row">
                <div className="field" style={{ flex: "1 1 260px" }}>
                  <label className="label" htmlFor="admin-competition">Competición activa</label>
                  <select id="admin-competition" className="select" value={competition?.id ?? ""} onChange={(event) => setCompetitionId(event.target.value)}>
                    {state.competitions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </div>
                <button className="btn btn-danger" onClick={deleteCompetition} disabled={!competition}>Eliminar competición</button>
                <button className="btn btn-dark" onClick={() => competition && onStory({ kind: "table", competitionId: competition.id })} disabled={!competition}>Generar historia</button>
              </div>
            </section>

            <details className="admin-card">
              <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--blue)" }}>＋ Crear nueva competición</summary>
              <form className="form-grid three" onSubmit={createCompetition} style={{ marginTop: 16 }}>
                <div className="field"><label className="label">Nombre</label><input name="name" className="input" required placeholder="Ej. Copa Santa Fe Norte" /></div>
                <div className="field"><label className="label">Temporada</label><input name="season" className="input" placeholder="Pendiente de confirmación" /></div>
                <div className="field"><label className="label">Categoría</label><input name="category" className="input" placeholder="Superior / Juveniles" /></div>
                <div className="field full"><label className="label">Categorías (una por línea, opcional)</label><textarea name="categories" className="textarea" style={{ minHeight: 60 }} placeholder="M15&#10;M16&#10;M17&#10;M19" /></div>
                <div className="field full"><label className="label">Zonas o tablas (una por línea, opcional)</label><textarea name="zones" className="textarea" style={{ minHeight: 60 }} placeholder="Con categorías se repite en cada categoría, ej.: Zona A / Zona Estímulo. Sin categorías: cada línea es una tabla." /></div>
                <div className="field"><label className="label">Puestos de clasificación</label><input name="spots" className="input" type="number" min="0" defaultValue={3} /></div>
                <div className="field"><label className="label">Color</label><input name="color" className="color-input" type="color" defaultValue="#d6ad48" /></div>
                <div className="field full"><label className="label">Descripción</label><textarea name="description" className="textarea" placeholder="Estado y formato del torneo" /></div>
                <div className="field"><label className="label">Estado de datos</label><input name="dataStatus" className="input" defaultValue="Pendiente de tabla oficial" /></div>
                <div className="field"><label className="label">Fuentes (una URL por línea)</label><textarea name="sources" className="textarea" placeholder="https://..." /></div>
                <button className="btn btn-primary full" type="submit">Crear competición</button>
              </form>
            </details>

            {competition ? (
              <>
                <section className="admin-card" key={`edit-${competition.id}`}>
                  <h3>Editar competición</h3>
                  <form className="form-grid three" onSubmit={updateCompetition}>
                    <div className="field"><label className="label">Nombre</label><input name="name" className="input" defaultValue={competition.name} required /></div>
                    <div className="field"><label className="label">Temporada</label><input name="season" className="input" defaultValue={competition.season} /></div>
                    <div className="field"><label className="label">Categoría</label><input name="category" className="input" defaultValue={competition.category} /></div>
                    <div className="field"><label className="label">Puestos de clasificación</label><input name="spots" className="input" type="number" min="0" defaultValue={competition.qualificationSpots} /></div>
                    <div className="field"><label className="label">Color general</label><input name="color" className="color-input" type="color" defaultValue={competition.qualificationColor} /></div>
                    <div className="field"><label className="label">Estado de datos</label><input name="dataStatus" className="input" defaultValue={competition.dataStatus} /></div>
                    <div className="field full"><label className="label">Descripción</label><textarea name="description" className="textarea" defaultValue={competition.description} /></div>
                    <div className="field"><label className="label">1.° criterio</label><select name="first" className="select" defaultValue={competition.tiebreakers[0] ?? "points"}>{TIEBREAKERS.map((item) => <option key={item} value={item}>{TIEBREAKER_LABELS[item]}</option>)}</select></div>
                    <div className="field"><label className="label">2.° criterio</label><select name="second" className="select" defaultValue={competition.tiebreakers[1] ?? "wins"}>{TIEBREAKERS.map((item) => <option key={item} value={item}>{TIEBREAKER_LABELS[item]}</option>)}</select></div>
                    <div className="field"><label className="label">3.° criterio</label><select name="third" className="select" defaultValue={competition.tiebreakers[2] ?? "draws"}>{TIEBREAKERS.map((item) => <option key={item} value={item}>{TIEBREAKER_LABELS[item]}</option>)}</select></div>
                    <div className="field full"><label className="label">Categorías por edad (una por línea)</label><textarea name="categories" className="textarea" style={{ minHeight: 76 }} defaultValue={competition.categories.map((cat) => cat.name).join("\n")} placeholder="Ej. M15 / M16 / M17 / M19 — vacío = tabla única" /></div>
                    <div className="field full"><label className="label">Fuentes (una URL por línea)</label><textarea name="sources" className="textarea" defaultValue={competition.sources.join("\n")} /></div>
                    <button className="btn btn-primary full" type="submit">Guardar competición</button>
                  </form>
                </section>

                <section className="admin-card">
                  <div className="admin-card-head"><div><h3>Grupos y zonas</h3><p className="panel-sub">Renombrá, creá o quitá tablas independientes.</p></div></div>
                  {competition.groups.map((group) => (
                    <div className="row-card" key={`group-${group.id}`}>
                      <form className="toolbar-row" onSubmit={(event) => { event.preventDefault(); renameGroup(group.id, text(new FormData(event.currentTarget), "name")); }}>
                        <input name="name" className="input" defaultValue={group.name} style={{ flex: "1 1 220px", minWidth: 160 }} aria-label={`Nombre de ${group.name}`} />
                        {competition.categories.length ? (
                          <select className="select" style={{ width: "auto", minWidth: 150 }} value={group.categoryId ?? ""} onChange={(event) => setGroupCategory(group.id, event.target.value)} aria-label={`Categoría de ${group.name}`}>
                            <option value="">Sin categoría</option>
                            {[...competition.categories].sort((a, b) => a.order - b.order).map((cat) => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                          </select>
                        ) : null}
                        <button className="btn btn-outline btn-small" type="submit">Renombrar</button>
                        <button className="btn btn-dark btn-small" type="button" onClick={() => onStory({ kind: "table", competitionId: competition.id, groupId: group.id })}>Historia</button>
                        <button className="icon-btn danger" type="button" onClick={() => deleteGroup(group.id, group.name)} aria-label={`Eliminar ${group.name}`}>✕</button>
                      </form>
                    </div>
                  ))}
                  <form className="toolbar-row" onSubmit={addGroup} style={{ marginTop: 16 }}>
                    <input name="name" className="input" placeholder="Nuevo grupo o zona" style={{ flex: "1 1 220px", minWidth: 160 }} required />
                    {competition.categories.length ? (
                      <select name="categoryId" className="select" style={{ width: "auto", minWidth: 150 }} aria-label="Categoría del nuevo grupo">
                        <option value="">Sin categoría</option>
                        {[...competition.categories].sort((a, b) => a.order - b.order).map((cat) => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                      </select>
                    ) : null}
                    <button className="btn btn-dark" type="submit">Agregar grupo</button>
                  </form>
                </section>

                <section className="admin-card" key={`assign-${competition.id}`}>
                  <h3>Agregar club a una tabla específica</h3>
                  <p className="panel-sub">Elegí competición, categoría, grupo y club. Un mismo club puede repetirse en distintas competiciones, categorías y grupos.</p>
                  <form className="form-grid four" onSubmit={assignClub} style={{ marginTop: 16 }}>
                    <div className="field"><label className="label">Competición</label><select name="competitionId" className="select" defaultValue={competition.id} onChange={(event) => setCompetitionId(event.target.value)}>{state.competitions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                    <div className="field"><label className="label">Categoría</label><input name="category" className="input" list="pgo-categories" defaultValue={competition.category} required /><datalist id="pgo-categories">{allCategories.map((item) => <option key={item} value={item} />)}</datalist></div>
                    <div className="field"><label className="label">Grupo o zona</label><select name="groupId" className="select">{competition.groups.map((group) => { const cat = group.categoryId ? competition.categories.find((item) => item.id === group.categoryId)?.name : undefined; return <option key={group.id} value={group.id}>{cat ? `${group.name} — ${cat}` : group.name}</option>; })}</select></div>
                    <div className="field"><label className="label">Club</label><select name="clubId" className="select"><option value="">Seleccionar…</option>{state.clubs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                    <button className="btn btn-primary full" type="submit">Agregar a esa tabla</button>
                  </form>
                </section>

                <section className="admin-card">
                  <div className="admin-card-head">
                    <div>
                      <h3>Modo selección de participantes</h3>
                      <p className="panel-sub">Marcá los clubes que juegan en «{selectionGroup?.name}» para la categoría elegida. Se agregan o quitan filas de esta tabla únicamente; sus datos institucionales y otras competiciones no se modifican.</p>
                    </div>
                    <span className="tag gold">{selectionIds.length} de {state.clubs.length} seleccionados</span>
                  </div>
                  <div className="form-grid three">
                    <div className="field">
                      <label className="label" htmlFor="selection-group">Grupo o zona</label>
                      <select id="selection-group" className="select" value={selectionGroup?.id ?? ""} onChange={(event) => { setSelectionGroupId(event.target.value); setSelectionDraft(null); }}>
                        {competition.groups.map((group) => {
                          const cat = group.categoryId ? competition.categories.find((item) => item.id === group.categoryId)?.name : undefined;
                          return <option key={group.id} value={group.id}>{cat ? `${group.name} — ${cat}` : group.name}</option>;
                        })}
                      </select>
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="selection-category">Categoría</label>
                      <input id="selection-category" className="input" list="pgo-categories-selection" value={selectionCategoryTrimmed} onChange={(event) => { setSelectionCategory(event.target.value); setSelectionDraft(null); }} placeholder="Ej. Primera, M17…" readOnly={!!selectionGroupCategory} disabled={!!selectionGroupCategory} />
                      <datalist id="pgo-categories-selection">{[...new Set([...competition.categories.map((cat) => cat.name), ...allCategories])].map((item) => <option key={item} value={item} />)}</datalist>
                    </div>
                    <div className="field" style={{ justifyContent: "flex-end" }}>
                      <div className="toolbar-row">
                        <button className="btn btn-outline btn-small" type="button" onClick={() => setSelectionDraft(state.clubs.map((club) => club.id))}>Seleccionar todos</button>
                        <button className="btn btn-outline btn-small" type="button" onClick={() => setSelectionDraft([])}>Limpiar</button>
                      </div>
                    </div>
                  </div>
                  <div className="selection-grid" role="group" aria-label="Clubes participantes">
                    {state.clubs.map((club) => {
                      const checked = selectionIds.includes(club.id);
                      return (
                        <label key={club.id} className={`selection-item${checked ? " selected" : ""}`}>
                          <input type="checkbox" checked={checked} onChange={() => toggleClubSelection(club.id)} />
                          {club.crest ? <img className="selection-crest" src={club.crest} alt="" /> : <span className="selection-crest selection-crest-fallback" aria-hidden="true">{club.name.split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("")}</span>}
                          <span className="selection-name">{club.name}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="toolbar-row" style={{ marginTop: 16 }}>
                    <button className="btn btn-primary" type="button" onClick={applySelection}>Aplicar selección</button>
                    <button className="btn btn-outline" type="button" onClick={() => setSelectionDraft(null)}>Descartar cambios</button>
                    <span className="hint">{selectionGroupCategory ? `Categoría fijada por el grupo: ${selectionGroupCategory}. ` : ""}{selectionDraft ? "Hay cambios sin aplicar." : "La casilla refleja lo guardado en la tabla."}</span>
                  </div>
                </section>

                <section className="admin-card">
                  <div className="admin-card-head">
                    <div>
                      <h3>Cargar resultado de partido</h3>
                      <p className="panel-sub">Sumá un partido rápido con puntuación de rugby (Victoria = 4 pts · Empate = 2 pts · Derrota = 0 pts + bonus opcional). Actualiza PJ, G, E, P y PTOS de ambos clubes automáticamente.</p>
                    </div>
                    <span className="tag gold">Cálculo automático</span>
                  </div>
                  <form className="form-grid three" onSubmit={recordMatchResult}>
                    <div className="field">
                      <label className="label">Grupo o zona</label>
                      <select name="groupId" className="select" defaultValue={selectionGroup?.id ?? ""}>
                        {competition.groups.map((group) => {
                          const cat = group.categoryId ? competition.categories.find((item) => item.id === group.categoryId)?.name : undefined;
                          return <option key={group.id} value={group.id}>{cat ? `${group.name} — ${cat}` : group.name}</option>;
                        })}
                      </select>
                    </div>
                    <div className="field">
                      <label className="label">Club local</label>
                      <select name="homeClubId" className="select" required>
                        <option value="">Seleccionar…</option>
                        {state.clubs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label className="label">Club visitante</label>
                      <select name="awayClubId" className="select" required>
                        <option value="">Seleccionar…</option>
                        {state.clubs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label className="label">Resultado</label>
                      <select name="outcome" className="select" defaultValue="home">
                        <option value="home">Ganó Local (4 / 0)</option>
                        <option value="draw">Empate (2 / 2)</option>
                        <option value="away">Ganó Visitante (0 / 4)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label className="label">Bonus Local</label>
                      <select name="homeBonus" className="select" defaultValue="0">
                        <option value="0">Sin bonus (+0)</option>
                        <option value="1">1 punto bonus (+1)</option>
                        <option value="2">2 puntos bonus (+2)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label className="label">Bonus Visitante</label>
                      <select name="awayBonus" className="select" defaultValue="0">
                        <option value="0">Sin bonus (+0)</option>
                        <option value="1">1 punto bonus (+1)</option>
                        <option value="2">2 puntos bonus (+2)</option>
                      </select>
                    </div>
                    <button className="btn btn-primary full" type="submit">Aplicar resultado a la tabla</button>
                  </form>
                </section>

                <section className="admin-card">
                  <div className="admin-card-head">
                    <div>
                      <h3>Importar tabla desde CSV</h3>
                      <p className="panel-sub">Pegá el contenido o subí un archivo .csv. Con encabezado se aceptan las columnas <code>Club;Categoría;PJ;G;E;P;PTOS</code> en cualquier orden (Categoría opcional); sin encabezado se asume <code>Club;PJ;G;E;P;PTOS</code>. Se importa al grupo «{selectionGroup?.name}»; si el grupo tiene categoría por edad, las filas la heredan.</p>
                    </div>
                    <button className="btn btn-outline btn-small" type="button" onClick={downloadCsvTemplate}>Descargar plantilla CSV</button>
                  </div>
                  <div className="form-grid" style={{ marginTop: 12 }}>
                    <div className="field full">
                      <label className="label" htmlFor="csv-text">Contenido CSV</label>
                      <textarea id="csv-text" className="textarea" style={{ minHeight: 130, fontFamily: "monospace", fontSize: 12 }} value={csvText} onChange={(event) => setCsvText(event.target.value)} placeholder="Club;Categoría;PJ;G;E;P;PTOS&#10;Alma Juniors de Esperanza;Primera;5;4;1;0;13" />
                    </div>
                    <label className="btn btn-outline" style={{ alignSelf: "flex-start" }}>Cargar archivo .csv<input type="file" accept=".csv,text/csv" hidden onChange={(event) => readCsvFile(event)} /></label>
                    <button className="btn btn-dark" type="button" onClick={() => importCsv()}>Importar y vincular clubes</button>
                  </div>
                  {importReport ? <pre className="notice info" style={{ whiteSpace: "pre-wrap", marginTop: 12 }}>{importReport}</pre> : null}
                </section>

                <section className="admin-card">
                  <h3>Estadísticas y posiciones</h3>
                  <p className="panel-sub">Las celdas vacías permanecen pendientes. La posición manual es opcional; si se deja vacía, el orden se calcula por los criterios de la competición.</p>
                  {competition.groups.map((group) => (
                    <div className="row-card" key={`rows-${group.id}`}>
                      <div className="row-head"><strong>{group.name}{group.categoryId ? ` · ${competition.categories.find((cat) => cat.id === group.categoryId)?.name ?? ""}` : ""}</strong><span className="tag">{group.standings.length} participaciones</span></div>
                      {group.standings.length ? (
                        <div className="scroll-x">
                          <div className="stat-grid" style={{ marginBottom: 8 }}>
                            <span className="mini-label">Pos.</span><span className="mini-label">Club</span><span className="mini-label">Categoría</span>
                            <span className="mini-label">PJ</span><span className="mini-label">G</span><span className="mini-label">E</span><span className="mini-label">P</span><span className="mini-label">PTOS</span><span />
                          </div>
                          {group.standings.map((row) => {
                            const rowClub = state.clubs.find((item) => item.id === row.clubId);
                            return (
                              <div className="stat-grid" key={row.id} style={{ marginBottom: 10 }}>
                                <input className="stat-input" type="number" min="1" aria-label="Posición manual" value={row.manualRank ?? ""} placeholder="—" onChange={(event) => updateStat(competition.id, group.id, row.id, "manualRank", event.target.value)} />
                                <strong style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{rowClub?.name ?? "Club pendiente"}</strong>
                                <input className="stat-input" aria-label="Categoría" value={row.category} onChange={(event) => updateCategory(competition.id, group.id, row.id, event.target.value)} />
                                <input className="stat-input" type="number" min="0" aria-label="Partidos jugados" value={row.played ?? ""} onChange={(event) => updateStat(competition.id, group.id, row.id, "played", event.target.value)} />
                                <input className="stat-input" type="number" min="0" aria-label="Ganados" value={row.wins ?? ""} onChange={(event) => updateStat(competition.id, group.id, row.id, "wins", event.target.value)} />
                                <input className="stat-input" type="number" min="0" aria-label="Empates" value={row.draws ?? ""} onChange={(event) => updateStat(competition.id, group.id, row.id, "draws", event.target.value)} />
                                <input className="stat-input" type="number" min="0" aria-label="Perdidos" value={row.losses ?? ""} onChange={(event) => updateStat(competition.id, group.id, row.id, "losses", event.target.value)} />
                                <input className="stat-input" type="number" min="0" aria-label="Puntos" value={row.points ?? ""} onChange={(event) => updateStat(competition.id, group.id, row.id, "points", event.target.value)} />
                                <button className="icon-btn danger" type="button" onClick={() => removeStanding(competition.id, group.id, row.id)} aria-label="Quitar club">✕</button>
                                <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                  <span className="mini-label">Mover a</span>
                                  <select className="select" style={{ width: "auto", minWidth: 180 }} value={group.id} onChange={(event) => moveStanding(competition.id, group.id, row.id, event.target.value)} aria-label="Mover a otro grupo">
                                    {competition.groups.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
                                  </select>
                                  <select className="select" style={{ width: "auto", minWidth: 150 }} defaultValue="" onChange={(event) => { copyStandingToGroup(competition.id, group.id, row.id, event.target.value); event.currentTarget.value = ""; }} aria-label="Copiar a otro grupo">
                                    <option value="">Copiar a…</option>
                                    {competition.groups.filter((target) => target.id !== group.id).map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
                                  </select>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : <div className="empty">Sin clubes asignados. Usá el formulario anterior para agregar participaciones.</div>}
                    </div>
                  ))}
                </section>

                <section className="admin-card">
                  <h3>Colores por rango de posiciones</h3>
                  <p className="panel-sub">Configurá rangos de clasificación u otros destacados. El color se aplica en la tabla pública y en las historias.</p>
                  <div className="scroll-x">
                    <div className="range-grid" style={{ marginBottom: 8 }}>
                      <span className="mini-label">Desde</span><span className="mini-label">Hasta</span><span className="mini-label">Etiqueta</span><span className="mini-label">Color</span><span />
                    </div>
                    {competition.ranges.map((range) => (
                      <div className="range-grid" key={range.id} style={{ marginBottom: 8 }}>
                        <input className="stat-input" type="number" min="1" value={range.from} onChange={(event) => updateRange(range.id, { from: positiveNumber(event.target.value, 1, 1) })} />
                        <input className="stat-input" type="number" min="1" value={range.to} onChange={(event) => updateRange(range.id, { to: positiveNumber(event.target.value, 1, 1) })} />
                        <input className="input" value={range.label} onChange={(event) => updateRange(range.id, { label: event.target.value })} />
                        <input className="color-input" type="color" value={range.color} onChange={(event) => updateRange(range.id, { color: event.target.value })} />
                        <button className="icon-btn danger" type="button" onClick={() => commit((current) => mapCompetition(current, competition.id, (item) => ({ ...item, ranges: item.ranges.filter((r) => r.id !== range.id) })))}>✕</button>
                      </div>
                    ))}
                  </div>
                  <button className="btn btn-outline" onClick={() => commit((current) => mapCompetition(current, competition.id, (item) => ({ ...item, ranges: [...item.ranges, { id: uid("range"), from: item.ranges.length + 1, to: item.ranges.length + 2, color: "#102b52", label: "Destacado" }] })))}>Agregar rango</button>
                </section>
              </>
            ) : <div className="empty">No hay competiciones. Creá la primera desde el formulario superior.</div>}
          </>
        ) : null}

        {tab === "clubes" ? (
          <>
            <section className="admin-card">
              <div className="admin-card-head"><div><h3>Clubes</h3><p className="panel-sub">Cada ficha es independiente de las tablas. Las participaciones se agregan desde la pestaña Tablas.</p></div><span className="tag gold">{state.clubs.length} clubes</span></div>
              <div className="toolbar-row">
                <div className="field" style={{ flex: "1 1 260px" }}><label className="label" htmlFor="admin-club">Club activo</label><select id="admin-club" className="select" value={club?.id ?? ""} onChange={(event) => setClubId(event.target.value)}>{state.clubs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                <button className="btn btn-dark" onClick={() => club && onStory({ kind: "club", clubId: club.id })} disabled={!club}>Generar historia</button>
                <button className="btn btn-danger" onClick={deleteClub} disabled={!club}>Eliminar club</button>
              </div>
            </section>
            <details className="admin-card">
              <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--blue)" }}>＋ Crear club</summary>
              <form className="form-grid" onSubmit={createClub} style={{ marginTop: 16 }}>
                <div className="field"><label className="label">Nombre</label><input name="name" className="input" required /></div>
                <div className="field"><label className="label">Ciudad</label><input name="city" className="input" /></div>
                <div className="field"><label className="label">Cancha</label><input name="venue" className="input" /></div>
                <div className="field"><label className="label">Fuente documental</label><input name="sourceUrl" className="input" type="url" placeholder="https://..." /></div>
                <div className="field full"><label className="label">Categorías (una por línea)</label><textarea name="categories" className="textarea" /></div>
                <div className="field full"><label className="label">Información institucional</label><textarea name="info" className="textarea" /></div>
                <button className="btn btn-primary full" type="submit">Crear club</button>
              </form>
            </details>
            {club ? (
              <section className="admin-card" key={`club-${club.id}`}>
                <h3>Ficha editable · {club.name}</h3>
                <div className="toolbar-row" style={{ marginBottom: 16 }}>
                  {club.crest ? <img className="crest" style={{ width: 64, height: 64 }} src={club.crest} alt={`Escudo de ${club.name}`} /> : <span className="hint">Escudo pendiente</span>}
                  <label className="btn btn-outline btn-small">Cargar escudo<input type="file" accept="image/*" hidden onChange={(event) => void upload("club", club.id, event)} /></label>
                  {club.crest ? <button className="icon-btn danger" onClick={() => commit((current) => ({ ...current, clubs: current.clubs.map((item) => item.id === club.id ? { ...item, crest: null } : item) }))}>Quitar escudo</button> : null}
                </div>
                <form className="form-grid" onSubmit={updateClub}>
                  <div className="field"><label className="label">Nombre</label><input name="name" className="input" defaultValue={club.name} required /></div>
                  <div className="field"><label className="label">Ciudad</label><input name="city" className="input" defaultValue={club.city} /></div>
                  <div className="field"><label className="label">Cancha</label><input name="venue" className="input" defaultValue={club.venue} /></div>
                  <div className="field"><label className="label">Fuente documental</label><input name="sourceUrl" className="input" type="url" defaultValue={club.sourceUrl} /></div>
                  <div className="field full"><label className="label">Categorías (una por línea)</label><textarea name="categories" className="textarea" defaultValue={club.categories.join("\n")} /></div>
                  <div className="field full"><label className="label">Información institucional</label><textarea name="info" className="textarea" defaultValue={club.info} /></div>
                  <button className="btn btn-primary full" type="submit">Guardar ficha</button>
                </form>
                <div className="divider" />
                <p className="mini-label">Participaciones actuales</p>
                <div>{clubParticipations(club.id, state).map((part, index) => <span className="tag" key={`${part.competition}-${part.group}-${part.category}-${index}`}>{part.competition} · {part.group} · {part.category}</span>)}</div>
                {!clubParticipations(club.id, state).length ? <p className="hint">Pendiente de asignación. Categorías declaradas: {uniqueCategories(club, state).join(", ") || "pendientes"}.</p> : null}
              </section>
            ) : <div className="empty">No hay clubes cargados.</div>}
          </>
        ) : null}

        {tab === "auspiciantes" ? (
          <>
            <section className="admin-card">
              <div className="admin-card-head"><div><h3>Auspiciantes</h3><p className="panel-sub">Marcas, logos e información comercial cargada.</p></div><span className="tag gold">{state.sponsors.length} marcas</span></div>
              <div className="toolbar-row">
                <div className="field" style={{ flex: "1 1 240px" }}><label className="label">Marca activa</label><select className="select" value={sponsor?.id ?? ""} onChange={(event) => setSponsorId(event.target.value)}>{state.sponsors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                <button className="btn btn-dark" onClick={() => onStory({ kind: "sponsors" })}>Generar historia de auspiciantes</button>
                <button className="btn btn-danger" onClick={deleteSponsor} disabled={!sponsor}>Eliminar marca</button>
              </div>
            </section>
            <details className="admin-card">
              <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--blue)" }}>＋ Crear auspiciante</summary>
              <form className="form-grid" onSubmit={createSponsor} style={{ marginTop: 16 }}>
                <div className="field"><label className="label">Marca</label><input name="name" className="input" required /></div>
                <div className="field"><label className="label">Plan</label><input name="plan" className="input" placeholder="Información pendiente" /></div>
                <div className="field"><label className="label">Sitio web</label><input name="website" className="input" type="url" /></div>
                <div className="field full"><label className="label">Información</label><textarea name="description" className="textarea" /></div>
                <button className="btn btn-primary full" type="submit">Crear auspiciante</button>
              </form>
            </details>
            {sponsor ? (
              <section className="admin-card" key={`sponsor-${sponsor.id}`}>
                <h3>Editar auspiciante</h3>
                <div className="toolbar-row" style={{ marginBottom: 16 }}>
                  {sponsor.logo ? <img className="sponsor-logo" style={{ width: 140, height: 90 }} src={sponsor.logo} alt={`Logo de ${sponsor.name}`} /> : <span className="hint">Logo pendiente</span>}
                  <label className="btn btn-outline btn-small">Cargar logo<input type="file" accept="image/*" hidden onChange={(event) => void upload("sponsor", sponsor.id, event)} /></label>
                </div>
                <form className="form-grid" onSubmit={updateSponsor}>
                  <div className="field"><label className="label">Marca</label><input name="name" className="input" defaultValue={sponsor.name} required /></div>
                  <div className="field"><label className="label">Plan</label><input name="plan" className="input" defaultValue={sponsor.plan} /></div>
                  <div className="field"><label className="label">Sitio web</label><input name="website" className="input" type="url" defaultValue={sponsor.website} /></div>
                  <label className="checkbox-row" style={{ alignSelf: "end" }}><input name="active" type="checkbox" defaultChecked={sponsor.active} /> Visible públicamente</label>
                  <div className="field full"><label className="label">Información</label><textarea name="description" className="textarea" defaultValue={sponsor.description} /></div>
                  <button className="btn btn-primary full" type="submit">Guardar auspiciante</button>
                </form>
              </section>
            ) : <div className="empty">Todavía no hay marcas cargadas.</div>}
          </>
        ) : null}

        {tab === "agenda" ? (
          <>
            <section className="admin-card">
              <div className="admin-card-head">
                <div><h3>Agenda · Próxima fecha</h3><p className="panel-sub">La comunidad ve estas fechas en la pestaña Tablas como “Agenda”. Cargá fecha, horario y cancha del próximo fin de semana.</p></div>
                <div className="toolbar-row">
                  <span className="tag gold">{state.agenda.length} fechas</span>
                  <button className="btn btn-dark btn-small" type="button" onClick={() => onStory({ kind: "agenda" })}>Historia de agenda</button>
                </div>
              </div>
              <form className="form-grid three" onSubmit={createFixture}>
                <div className="field"><label className="label">Fecha</label><input name="date" className="input" type="date" required /></div>
                <div className="field"><label className="label">Horario</label><input name="time" className="input" type="time" /></div>
                <div className="field"><label className="label">Competición</label><input name="competition" className="input" placeholder="Ej. Copa Santa Fe Norte" list="pgo-competitions" /><datalist id="pgo-competitions">{state.competitions.map((item) => <option key={item.id} value={item.name} />)}</datalist></div>
                <div className="field"><label className="label">Fecha número / jornada</label><input name="round" className="input" placeholder="Ej. Fecha 6" /></div>
                <div className="field"><label className="label">Cancha</label><input name="venue" className="input" placeholder="Ej. Las Delicias" /></div>
                <div className="field full"><label className="label">Partidos</label><textarea name="description" className="textarea" placeholder="CRAI vs Querandí (15:30) · Cha Roga vs Alma Juniors (16:00)" /></div>
                <button className="btn btn-primary full" type="submit">Agregar a la agenda</button>
              </form>
            </section>
            {[...state.agenda].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).map((fixture) => (
              <div className="row-card" key={fixture.id}>
                <div className="row-head">
                  <strong>{fixture.date ? new Date(`${fixture.date}T00:00:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }) : "Sin fecha"}{fixture.time ? ` · ${fixture.time}` : ""}</strong>
                  <button className="icon-btn danger" type="button" onClick={() => deleteFixture(fixture.id)} aria-label="Eliminar fecha">✕</button>
                </div>
                <p className="panel-sub" style={{ margin: 0 }}><strong>{fixture.competition || "Fecha"}</strong>{fixture.round ? ` · ${fixture.round}` : ""}</p>
                {fixture.description ? <p style={{ margin: "8px 0 0", fontSize: 13 }}>{fixture.description}</p> : null}
                {fixture.venue ? <p className="hint" style={{ margin: "6px 0 0" }}>Cancha: {fixture.venue}</p> : null}
              </div>
            ))}
          </>
        ) : null}

        {tab === "leads" ? (
          <section className="admin-card">
            <div className="admin-card-head">
              <div><h3>Consultas comerciales</h3><p className="panel-sub">Marcas que escribieron desde “Sumá tu marca a PickandGo”.</p></div>
              <button className="btn btn-outline btn-small" onClick={() => { setLeadsList(null); }}>{leadsLoading ? "Cargando…" : "Actualizar"}</button>
            </div>
            {leadsList === null ? <div className="empty">{leadsLoading ? "Cargando consultas…" : "Cargá la lista con el botón Actualizar."}</div> : leadsList.length === 0 ? <div className="empty">Todavía no llegaron consultas.</div> : leadsList.map((lead) => (
              <div className="row-card" key={lead.id}>
                <div className="row-head">
                  <strong>{lead.brand}</strong>
                  <button className="icon-btn danger" type="button" onClick={() => void deleteLead(lead.id)} aria-label="Eliminar consulta">✕</button>
                </div>
                <p className="panel-sub" style={{ margin: 0 }}>{new Date(lead.at).toLocaleString("es-AR")} · {lead.name}</p>
                <p style={{ margin: "8px 0 0", fontSize: 13 }}><a href={`mailto:${lead.email}`}>{lead.email}</a>{lead.phone ? ` · ${lead.phone}` : ""}</p>
                {lead.message ? <p style={{ margin: "8px 0 0", fontSize: 13, color: "var(--muted)" }}>{lead.message}</p> : null}
              </div>
            ))}
          </section>
        ) : null}

        {tab === "comercial" ? (
          <>
            <section className="admin-card" key={`commercial-${state.revision}`}>
              <h3>Condiciones generales</h3>
              <p className="panel-sub">Los importes del documento original deben cargarse textualmente. Si faltan, se muestran como pendientes y nunca se inventan.</p>
              <form className="form-grid" onSubmit={updateCommercial} style={{ marginTop: 16 }}>
                <div className="field"><label className="label">Descuento (%)</label><input name="discount" className="input" type="number" min="0" max="100" defaultValue={state.commercial.discountPercent} /></div>
                <div className="field"><label className="label">Mínimo de meses corridos</label><input name="minimumMonths" className="input" type="number" min="6" defaultValue={state.commercial.minimumMonths} /></div>
                <div className="field full"><label className="label">Contacto comercial</label><input name="contact" className="input" defaultValue={state.commercial.contact} /></div>
                <div className="field full"><label className="label">Estado de los valores</label><textarea name="priceStatus" className="textarea" defaultValue={state.commercial.priceStatus} /></div>
                <div className="field full"><label className="label">Condiciones (una por línea)</label><textarea name="conditions" className="textarea" defaultValue={state.commercial.conditions.join("\n")} /></div>
                <button className="btn btn-primary full" type="submit">Guardar condiciones</button>
              </form>
            </section>
            {state.commercial.plans.map((plan) => (
              <section className="admin-card" key={`plan-${plan.id}`}>
                <div className="admin-card-head"><div><h3>{plan.name}</h3><p className="panel-sub">Valor de lista: {formatPrice(plan.listPrice, plan.currency)} · Valor promocional: {formatPrice(plan.promoPrice, plan.currency)}</p></div><button className="icon-btn danger" onClick={() => commit((current) => ({ ...current, commercial: { ...current.commercial, plans: current.commercial.plans.filter((item) => item.id !== plan.id) } }))}>Eliminar plan</button></div>
                <form className="form-grid three" onSubmit={(event) => updatePlan(plan.id, event)}>
                  <div className="field"><label className="label">Nombre</label><input name="name" className="input" defaultValue={plan.name} /></div>
                  <div className="field"><label className="label">Valor de lista</label><input name="listPrice" className="input" type="number" min="0" defaultValue={plan.listPrice ?? ""} placeholder="Pendiente" /></div>
                  <div className="field"><label className="label">Valor promocional</label><input name="promoPrice" className="input" type="number" min="0" defaultValue={plan.promoPrice ?? ""} placeholder="Pendiente" /></div>
                  <div className="field"><label className="label">Moneda</label><input name="currency" className="input" defaultValue={plan.currency} /></div>
                  <div className="field"><label className="label">Duración mínima (meses)</label><input name="durationMonths" className="input" type="number" min="6" defaultValue={plan.durationMonths} /></div>
                  <div className="field"><label className="label">Frecuencia de historias (días)</label><input name="frequency" className="input" type="number" min="1" defaultValue={plan.publicationFrequencyDays ?? ""} /></div>
                  <div className="field full"><label className="label">Beneficios (uno por línea)</label><textarea name="benefits" className="textarea" defaultValue={plan.benefits.join("\n")} /></div>
                  <div className="notice info full">La frecuencia de publicaciones es independiente del contrato. La duración mínima son {plan.durationMonths} meses corridos.</div>
                  <button className="btn btn-primary full" type="submit">Guardar plan</button>
                </form>
              </section>
            ))}
            <button className="btn btn-outline" onClick={() => commit((current) => ({ ...current, commercial: { ...current.commercial, plans: [...current.commercial.plans, { id: uid("plan"), name: "Nuevo plan", listPrice: null, promoPrice: null, currency: "ARS", durationMonths: 6, publicationFrequencyDays: null, benefits: [] }] } }))}>Agregar plan</button>
          </>
        ) : null}

        {tab === "nube" ? (
          <>
            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h3>Modo Nube · Base de datos PostgreSQL</h3>
                  <p className="panel-sub">Todos tus clubes, tablas, categorías, auspiciantes, agenda y leads se guardan en tiempo real en PostgreSQL (no solo en tu celular o navegador), con respaldo automático en IndexedDB.</p>
                </div>
                <div className="toolbar-row">
                  <button className="btn btn-outline btn-small" type="button" onClick={() => void loadCloudData()} disabled={cloudLoading || cloudBusy}>
                    {cloudLoading ? "Verificando…" : "Verificar estado"}
                  </button>
                  <button className="btn btn-primary btn-small" type="button" onClick={() => void syncCloudNow()} disabled={cloudBusy}>
                    {cloudBusy ? "Sincronizando…" : "Sincronizar y respaldar ahora"}
                  </button>
                </div>
              </div>

              {cloudStatus ? (
                <>
                  <div className="notice success">
                    <strong>Base de datos en la nube ACTIVA</strong> · {cloudStatus.storageLabel}
                    <div className="hint" style={{ marginTop: 4, color: "#1d5535" }}>
                      Servidor: <strong>{cloudStatus.hostMasked}</strong> · Latencia: <strong>{cloudStatus.latencyMs} ms</strong> · SSL: <strong>{cloudStatus.sslEnabled ? "Activo" : "Local"}</strong> · Revisión actual: <strong>#{cloudStatus.revision}</strong>
                    </div>
                  </div>
                  <div className="cloud-metrics">
                    <div className="cloud-metric"><strong>{cloudStatus.counts.competitions}</strong><span>Competiciones</span></div>
                    <div className="cloud-metric"><strong>{cloudStatus.counts.clubs}</strong><span>Clubes</span></div>
                    <div className="cloud-metric"><strong>{cloudStatus.counts.sponsors}</strong><span>Auspiciantes</span></div>
                    <div className="cloud-metric"><strong>{cloudStatus.counts.agenda}</strong><span>Agenda</span></div>
                    <div className="cloud-metric"><strong>{cloudStatus.counts.leads}</strong><span>Leads</span></div>
                    <div className="cloud-metric"><strong>{cloudStatus.counts.snapshots}</strong><span>Respaldos nube</span></div>
                  </div>
                  {cloudStatus.remoteConfigured ? (
                    <div className="toolbar-row" style={{ marginTop: 14 }}>
                      <span className="tag gold">Nube externa conectada + copia espejo local activa</span>
                      <button className="btn btn-danger btn-small" type="button" onClick={() => void disconnectExternalDatabase()} disabled={cloudBusy}>
                        Desconectar nube externa
                      </button>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="notice info">{cloudLoading ? "Consultando base de datos…" : storageLabel}</div>
              )}
            </section>

            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h3>Puntos de restauración en la nube</h3>
                  <p className="panel-sub">La app crea respaldos automáticos dentro de PostgreSQL y antes de cualquier restablecimiento. Podés volver a una versión anterior con un clic sin perder nada.</p>
                </div>
                <span className="tag gold">{cloudSnapshotsList?.length ?? 0} / 25 puntos</span>
              </div>
              <form className="toolbar-row" onSubmit={(event) => void createSnapshotNow(event)} style={{ marginBottom: 14 }}>
                <input
                  className="input"
                  style={{ flex: "1 1 240px" }}
                  value={snapshotLabel}
                  onChange={(event) => setSnapshotLabel(event.target.value)}
                  placeholder="Etiqueta opcional (ej. Cierre fecha 5 Dos Orillas)"
                />
                <button className="btn btn-dark" type="submit" disabled={cloudBusy}>Guardar punto en la nube</button>
              </form>
              {cloudSnapshotsList === null ? (
                <div className="empty">{cloudLoading ? "Cargando puntos de restauración…" : "Tocá «Verificar estado» para ver los respaldos."}</div>
              ) : cloudSnapshotsList.length === 0 ? (
                <div className="empty">Todavía no hay puntos guardados. Tocá «Guardar punto en la nube» para crear el primero ahora.</div>
              ) : cloudSnapshotsList.map((snap) => (
                <div className="row-card" key={snap.id}>
                  <div className="row-head">
                    <strong>{snap.label} <span className="tag">rev #{snap.revision}</span></strong>
                    <div className="inline-actions">
                      <button className="btn btn-outline btn-small" type="button" onClick={() => void restoreSnapshotNow(snap)} disabled={cloudBusy}>Restaurar</button>
                      <button className="icon-btn danger" type="button" onClick={() => void deleteSnapshotNow(snap.id)} disabled={cloudBusy} aria-label="Eliminar respaldo">✕</button>
                    </div>
                  </div>
                  <p className="panel-sub" style={{ margin: "2px 0 0" }}>{new Date(snap.createdAt).toLocaleString("es-AR")} · {Math.max(1, Math.round(snap.bytes / 1024))} KB</p>
                  <p className="hint" style={{ margin: "4px 0 0" }}>{snap.summary}</p>
                </div>
              ))}
            </section>

            <section className="admin-card">
              <h3>Conectar tu propia base PostgreSQL en la nube (Neon / Supabase / Railway)</h3>
              <p className="panel-sub">
                Si querés que tus datos vivan permanentemente en tu propia cuenta gratuita en la nube (por ejemplo <strong>Neon.tech</strong> o <strong>Supabase</strong>), pegá tu cadena de conexión PostgreSQL acá. La app activa SSL automáticamente, crea todas las tablas solas y migra tus datos sin perder nada.
              </p>
              <div className="form-grid" style={{ marginTop: 14 }}>
                <div className="field full">
                  <label className="label" htmlFor="remote-pg-uri">Cadena de conexión PostgreSQL (URI)</label>
                  <input
                    id="remote-pg-uri"
                    className="input"
                    type="password"
                    autoComplete="off"
                    value={remoteUri}
                    onChange={(event) => { setRemoteUri(event.target.value); setRemoteTest(null); }}
                    placeholder="postgresql://usuario:clave@tu-host.neon.tech/neondb?sslmode=require"
                  />
                  <span className="hint">Tu URL se guarda cifrada con AES-256-GCM únicamente en el servidor y nunca se expone públicamente.</span>
                </div>
                <button className="btn btn-outline" type="button" onClick={() => void testRemoteConnection()} disabled={cloudBusy || !remoteUri.trim()}>
                  Probar conexión
                </button>
                <button className="btn btn-primary" type="button" onClick={() => void connectExternalDatabase("push")} disabled={cloudBusy || !remoteUri.trim()}>
                  Activar y subir datos actuales
                </button>
              </div>
              {remoteTest ? (
                <div className="notice success" style={{ marginTop: 14 }}>
                  <strong>Conexión verificada:</strong> {remoteTest.hostMasked} · {remoteTest.latencyMs} ms · SSL {remoteTest.sslEnabled ? "activo" : "inactivo"}.
                  {remoteTest.hasExistingData && remoteTest.remoteSummary ? (
                    <div style={{ marginTop: 8 }}>
                      Esta base en la nube ya tiene datos de PickandGo (rev #{remoteTest.remoteSummary.revision}: {remoteTest.remoteSummary.clubs} clubes, {remoteTest.remoteSummary.competitions} competiciones, {remoteTest.remoteSummary.sponsors} auspiciantes).
                      <div className="toolbar-row" style={{ marginTop: 10 }}>
                        <button className="btn btn-dark btn-small" type="button" onClick={() => void connectExternalDatabase("pull")} disabled={cloudBusy}>
                          Conectar y traer datos desde la nube
                        </button>
                        <button className="btn btn-outline btn-small" type="button" onClick={() => void connectExternalDatabase("push")} disabled={cloudBusy}>
                          Conectar y sobrescribir con datos locales
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="hint" style={{ marginTop: 4, color: "#1d5535" }}>
                      Base limpia detectada. Tocá «Activar y subir datos actuales» para crear las tablas y migrar toda tu información automáticamente.
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          </>
        ) : null}

        {tab === "respaldo" ? (
          <>
            <section className="admin-card">
              <h3>Almacenamiento y recuperación</h3>
              <div className="notice info">{storageLabel}</div>
              <p className="panel-sub" style={{ marginTop: 12 }}>La base de datos es la fuente principal. IndexedDB guarda una copia local comprimida para recuperación; las imágenes se optimizan antes de guardarse. Los respaldos antiguos se migran sin borrar el original.</p>
              <div className="divider" />
              <div className="field">
                <label className="label">Logo oficial de PickandGo</label>
                <div className="toolbar-row">
                  <label className="btn btn-outline btn-small">Reemplazar logo<input type="file" accept="image/*" hidden onChange={(event) => void upload("brand", "brand", event)} /></label>
                  {state.settings.logo ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-small"
                      onClick={() => {
                        commit((current) => ({ ...current, settings: { ...current.settings, logo: null, logoNotice: "Logo oficial de PickandGo (Pg) activo por defecto." } }));
                        notify("Logo oficial de PickandGo restaurado.", "success");
                      }}
                    >
                      Restaurar logo oficial Pg
                    </button>
                  ) : null}
                </div>
                <p className="hint">{state.settings.logoNotice}</p>
              </div>
              <div className="brand-logo-frame" style={{ marginTop: 12 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="brand-logo" src={state.settings.logo || DEFAULT_BRAND_LOGO} alt="Logo oficial activo de PickandGo" />
              </div>
            </section>
            <section className="admin-card" key={`brand-${state.revision}`}>
              <h3>Identidad y difusión</h3>
              <form className="form-grid" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); commit((current) => ({ ...current, settings: { ...current.settings, instagramUrl: text(data, "instagramUrl"), weeklyTitle: text(data, "weeklyTitle"), weeklyText: text(data, "weeklyText") } })); notify("Identidad y difusión actualizadas.", "success"); }}>
                <div className="field full"><label className="label">Link de Instagram</label><input name="instagramUrl" className="input" type="url" defaultValue={state.settings.instagramUrl} /></div>
                <div className="field full"><label className="label">Destacado de la semana (título)</label><input name="weeklyTitle" className="input" defaultValue={state.settings.weeklyTitle} placeholder="Vaciá para ocultarlo" /></div>
                <div className="field full"><label className="label">Destacado de la semana (texto)</label><textarea name="weeklyText" className="textarea" defaultValue={state.settings.weeklyText} /></div>
                <button className="btn btn-primary full" type="submit">Guardar identidad y difusión</button>
              </form>
            </section>
            <section className="admin-card">
              <div className="admin-card-head">
                <div><h3>Registro de cambios</h3><p className="panel-sub">Cada guardado del estado queda auditado (cantidad de entidades y revisión).</p></div>
                <button className="btn btn-outline btn-small" onClick={() => void loadAudit()} disabled={auditLoading}>{auditLoading ? "Cargando…" : auditEntries ? "Actualizar" : "Cargar últimos cambios"}</button>
              </div>
              {auditEntries ? (auditEntries.length ? auditEntries.map((entry) => (
                <div key={entry.id} className="row-card" style={{ marginTop: 10 }}>
                  <div className="row-head"><strong style={{ fontSize: 12 }}>{entry.action}</strong><span className="hint">{new Date(entry.at).toLocaleString("es-AR")}</span></div>
                  <p className="panel-sub" style={{ margin: "4px 0 0" }}>{entry.detail}</p>
                </div>
              )) : <div className="empty">Todavía no hay cambios auditados.</div>) : null}
            </section>
            <section className="admin-card">
              <h3>Exportar e importar</h3>
              <div className="inline-actions">
                <button className="btn btn-dark" onClick={onExportJson}>Exportar respaldo JSON</button>
                <button className="btn btn-outline" onClick={onExportHtml}>Descargar HTML autocontenido</button>
                <button className="btn btn-primary" onClick={onExportZip}>Descargar ZIP con HTML</button>
              </div>
              <div className="divider" />
              <div className="field"><label className="label" htmlFor="import-json">Importar respaldo JSON</label><input id="import-json" className="input" type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file && window.confirm("¿Sobrescribir todos los datos actuales con el respaldo seleccionado? Esta acción reemplazará competiciones, clubes, marcas y configuración.")) onImport(file); event.target.value = ""; }} /></div>
            </section>
            <section className="admin-card">
              <h3>Restablecimiento</h3>
              <p className="panel-sub">Vuelve a la estructura documentada inicial. Exportá un respaldo antes de continuar.</p>
              <button className="btn btn-danger" style={{ marginTop: 14 }} onClick={() => { if (window.confirm("¿Restablecer todos los datos? Se sobrescribirá la información actual con la estructura inicial. Esta acción no se puede deshacer.")) onReset(); }}>Restablecer datos con confirmación</button>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
