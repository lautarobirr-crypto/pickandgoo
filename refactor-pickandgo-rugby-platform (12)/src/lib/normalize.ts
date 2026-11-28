import { createSeedState, uid } from "./seed";
import type {
  AppState,
  Club,
  Commercial,
  CommercialPlan,
  Competition,
  CompetitionGroup,
  QualificationRange,
  Sponsor,
  Standing,
  StatValue,
  Tiebreaker,
} from "./types";

type Loose = Record<string, unknown>;

function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function optionalStr(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function stat(value: unknown): StatValue {
  if (value === null || value === undefined || value === "" || value === "Pendiente") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function bool(value: unknown, fallback = true): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function strings(value: unknown): string[] {
  return asArray(value)
    .map((item) => (typeof item === "string" ? item : isRecord(item) ? str(item.name ?? item.label ?? item.value) : ""))
    .filter(Boolean);
}

function id(value: unknown, prefix: string): string {
  return str(value) || uid(prefix);
}

function normalizeStanding(raw: unknown, clubIdFallback = ""): Standing {
  const r = isRecord(raw) ? raw : {};
  return {
    id: id(r.id, "row"),
    clubId: str(r.clubId ?? r.club_id ?? r.teamId ?? r.team ?? r.club, clubIdFallback),
    category: str(r.category ?? r.categoria ?? r.division, "Primera"),
    played: stat(r.played ?? r.pj ?? r.PJ ?? r.matches),
    wins: stat(r.wins ?? r.won ?? r.g ?? r.G ?? r.ganados),
    draws: stat(r.draws ?? r.e ?? r.E ?? r.empates),
    losses: stat(r.losses ?? r.p ?? r.P ?? r.perdidos),
    points: stat(r.points ?? r.pts ?? r.PTOS ?? r.puntos),
    manualRank: stat(r.manualRank ?? r.posicion ?? r.position) || null,
  };
}

function normalizeGroup(raw: unknown, index: number): CompetitionGroup {
  const r = isRecord(raw) ? raw : {};
  const rawRows = r.standings ?? r.rows ?? r.clubs ?? r.teams ?? r.tabla ?? r.table;
  return {
    id: id(r.id, "group"),
    name: str(r.name ?? r.nombre ?? r.label, `Grupo ${index + 1}`),
    order: num(r.order ?? r.orden, index),
    categoryId: optionalStr(r.categoryId ?? r.categoriaId),
    standings: asArray(rawRows).map((row) => normalizeStanding(row)),
  };
}

function normalizeCategories(raw: unknown): import("./types").CompetitionCategory[] {
  return asArray(raw).map((item, index) => {
    const r = isRecord(item) ? item : {};
    return {
      id: id(r.id, "cat"),
      name: str(r.name ?? r.nombre ?? r.label, `Categoría ${index + 1}`),
      order: num(r.order ?? r.orden, index),
    };
  }).filter((category) => category.name.trim().length > 0);
}

function normalizeRange(raw: unknown, index: number): QualificationRange {
  const r = isRecord(raw) ? raw : {};
  return {
    id: id(r.id, "range"),
    from: Math.max(1, Math.round(num(r.from ?? r.desde, index + 1))),
    to: Math.max(1, Math.round(num(r.to ?? r.hasta, index + 3))),
    color: str(r.color, "#d6ad48"),
    label: str(r.label ?? r.etiqueta, "Clasificación"),
  };
}

function normalizeCompetition(raw: unknown, index: number): Competition {
  const r = isRecord(raw) ? raw : {};
  const rawGroups = r.groups ?? r.zonas ?? r.groupsOrZones ?? r.tables ?? r.tablas;
  const groups = asArray(rawGroups).map(normalizeGroup);
  const rawRanges = r.ranges ?? r.colors ?? r.clasificacion;
  const ranges = asArray(rawRanges).map(normalizeRange);
  const rawTiebreakers = strings(r.tiebreakers ?? r.criterios);
  const allowed: Tiebreaker[] = ["points", "wins", "draws", "losses", "played", "name"];
  const tiebreakers = rawTiebreakers.filter((item): item is Tiebreaker => allowed.includes(item as Tiebreaker));
  return {
    id: id(r.id, "comp"),
    name: str(r.name ?? r.nombre ?? r.competition, `Competición ${index + 1}`),
    season: str(r.season ?? r.temporada, "Temporada pendiente de confirmación"),
    category: str(r.category ?? r.categoria, "Sin categoría asignada"),
    description: str(r.description ?? r.descripcion),
    dataStatus: str(r.dataStatus ?? r.estado, "Pendiente de tabla oficial"),
    categories: normalizeCategories(r.categories ?? r.categorias ?? r.edades),
    groups: groups.length ? groups : [normalizeGroup({ name: "Tabla general" }, 0)],
    qualificationSpots: Math.max(0, Math.round(num(r.qualificationSpots ?? r.clasificados, 3))),
    qualificationColor: str(r.qualificationColor ?? r.color, "#d6ad48"),
    ranges: ranges.length ? ranges : [{ id: uid("range"), from: 1, to: 3, color: "#d6ad48", label: "Clasificación" }],
    tiebreakers: tiebreakers.length ? tiebreakers : ["points", "wins", "draws", "name"],
    sources: strings(r.sources ?? r.fuentes),
  };
}

function normalizeClub(raw: unknown, index: number): Club {
  const r = isRecord(raw) ? raw : {};
  const categories = strings(r.categories ?? r.categorias);
  return {
    id: id(r.id, "club"),
    name: str(r.name ?? r.nombre ?? r.club, `Club ${index + 1}`),
    crest: optionalStr(r.crest ?? r.escudo ?? r.shield ?? r.logo),
    city: str(r.city ?? r.ciudad),
    venue: str(r.venue ?? r.cancha ?? r.stadium),
    categories: categories.length ? categories : str(r.category ?? r.categoria) ? [str(r.category ?? r.categoria)] : [],
    info: str(r.info ?? r.informacion ?? r.description ?? r.descripcion),
    sourceUrl: str(r.sourceUrl ?? r.fuente ?? r.source),
  };
}

function normalizeSponsor(raw: unknown, index: number): Sponsor {
  const r = isRecord(raw) ? raw : {};
  return {
    id: id(r.id, "sponsor"),
    name: str(r.name ?? r.nombre ?? r.marca, `Marca ${index + 1}`),
    logo: optionalStr(r.logo ?? r.imagen ?? r.image),
    description: str(r.description ?? r.descripcion ?? r.info),
    website: str(r.website ?? r.web ?? r.sitio),
    plan: str(r.plan ?? r.planName, "Información pendiente"),
    active: bool(r.active ?? r.activo, true),
  };
}

function normalizePlan(raw: unknown, fallback: CommercialPlan, index: number): CommercialPlan | null {
  const r = isRecord(raw) ? raw : {};
  const durationDays = num(r.durationDays ?? r.diasDuracion, 0);
  const durationText = str(r.durationText ?? r.duracion ?? r.period).toLowerCase();
  // Los contratos de 15 días quedan fuera del esquema vigente; se descartan, no se reinterpretan.
  if (durationDays === 15 || /15\s*d[ií]as/.test(durationText) || /15\s*d[ií]as/.test(str(r.name).toLowerCase())) return null;
  const durationMonths = Math.max(
    fallback.durationMonths,
    Math.round(num(r.durationMonths ?? r.meses ?? r.minimumMonths, fallback.durationMonths)),
  );
  return {
    id: id(r.id, "plan"),
    name: str(r.name ?? r.nombre, `Plan ${index + 1}`),
    listPrice: stat(r.listPrice ?? r.precio ?? r.price ?? r.valor),
    promoPrice: stat(r.promoPrice ?? r.precioPromocional ?? r.discountedPrice),
    currency: str(r.currency ?? r.moneda, fallback.currency),
    durationMonths,
    publicationFrequencyDays: r.publicationFrequencyDays == null ? null : Math.round(num(r.publicationFrequencyDays, 15)),
    benefits: strings(r.benefits ?? r.beneficios),
  };
}

function normalizeCommercial(raw: unknown, fallback: Commercial): Commercial {
  const r = isRecord(raw) ? raw : {};
  const plans = asArray(r.plans)
    .map((plan, index) => normalizePlan(plan, fallback.plans[0], index))
    .filter((plan): plan is CommercialPlan => plan !== null);
  return {
    discountPercent: num(r.discountPercent ?? r.descuento, fallback.discountPercent),
    minimumMonths: Math.max(fallback.minimumMonths, Math.round(num(r.minimumMonths ?? r.mesesMinimos, fallback.minimumMonths))),
    contact: str(r.contact ?? r.contacto, fallback.contact),
    priceStatus: str(r.priceStatus ?? r.estadoValores, fallback.priceStatus),
    conditions: strings(r.conditions ?? r.condiciones).length
      ? strings(r.conditions ?? r.condiciones)
      : fallback.conditions,
    plans: plans.length ? plans : fallback.plans,
  };
}

function normalizeSettings(raw: unknown, fallback: AppState["settings"]): AppState["settings"] {
  const r = isRecord(raw) ? raw : {};
  const rawInstagram = str(r.instagramUrl ?? r.instagram ?? r.ig, fallback.instagramUrl);
  const instagramUrl =
    rawInstagram.replace(/\/+$/, "").toLowerCase() === "https://www.instagram.com/pickandgo"
      ? "https://www.instagram.com/pickandgosantafe/"
      : rawInstagram;
  return {
    logo: optionalStr(r.logo ?? r.brandLogo),
    logoNotice: str(r.logoNotice, fallback.logoNotice),
    instagramUrl,
    weeklyTitle: str(r.weeklyTitle ?? r.destacadoTitulo),
    weeklyText: str(r.weeklyText ?? r.destacadoTexto),
  };
}

function normalizeAgenda(raw: unknown): import("./types").Fixture[] {
  return asArray(raw).map((item) => {
    const r = isRecord(item) ? item : {};
    return {
      id: id(r.id, "fixture"),
      date: str(r.date ?? r.fecha),
      time: str(r.time ?? r.hora),
      competition: str(r.competition ?? r.competicion),
      round: str(r.round ?? r.fechaNumero ?? r.jornada),
      description: str(r.description ?? r.descripcion ?? r.partidos),
      venue: str(r.venue ?? r.cancha ?? r.lugar),
    };
  }).filter((fixture) => fixture.date || fixture.description);
}

/** Acepta snapshots actuales, respaldos antiguos y datos de localStorage/IndexedDB sin descartar información conocida. */
export function normalizeState(input: unknown): AppState {
  const fallback = createSeedState();
  if (!isRecord(input)) return fallback;
  const root = isRecord(input.state) ? input.state : input;
  const rawClubs = root.clubs ?? root.clubes;
  const rawCompetitions = root.competitions ?? root.competiciones ?? root.torneos;
  const rawSponsors = root.sponsors ?? root.auspiciantes ?? root.marcas;
  const commercial = normalizeCommercial(root.commercial ?? root.comercial ?? root.propuesta, fallback.commercial);
  return {
    version: 3,
    revision: Math.max(1, Math.round(num(root.revision ?? root.versionNumber, num(root.version, 1)))),
    updatedAt: str(root.updatedAt ?? root.fecha, new Date().toISOString()),
    clubs: Array.isArray(rawClubs) ? rawClubs.map(normalizeClub) : fallback.clubs,
    competitions: Array.isArray(rawCompetitions) ? rawCompetitions.map(normalizeCompetition) : fallback.competitions,
    sponsors: Array.isArray(rawSponsors) ? rawSponsors.map(normalizeSponsor) : [],
    commercial,
    settings: normalizeSettings(root.settings ?? root.brand ?? root, fallback.settings),
    agenda: normalizeAgenda(root.agenda ?? root.agendaFixtures ?? root.fixtures ?? root.programacion),
  };
}

function tieValue(row: Standing, criterion: Tiebreaker, clubName: string): number | string {
  switch (criterion) {
    case "points": return row.points ?? -1;
    case "wins": return row.wins ?? -1;
    case "draws": return row.draws ?? -1;
    case "losses": return row.losses == null ? 9999 : -row.losses;
    case "played": return row.played ?? -1;
    case "name": return clubName.toLowerCase();
    default: return 0;
  }
}

export function sortStandings(
  rows: Standing[],
  clubs: Club[],
  tiebreakers: Tiebreaker[] = ["points", "wins", "draws", "name"],
): Standing[] {
  const nameById = new Map(clubs.map((club) => [club.id, club.name]));
  return [...rows].sort((a, b) => {
    const ar = a.manualRank && a.manualRank > 0 ? a.manualRank : Infinity;
    const br = b.manualRank && b.manualRank > 0 ? b.manualRank : Infinity;
    if (ar !== br) return ar - br;
    for (const criterion of tiebreakers) {
      const av = tieValue(a, criterion, nameById.get(a.clubId) ?? "");
      const bv = tieValue(b, criterion, nameById.get(b.clubId) ?? "");
      if (typeof av === "string" || typeof bv === "string") {
        const result = String(av).localeCompare(String(bv), "es");
        if (result) return result;
      } else if (av !== bv) {
        return bv - av;
      }
    }
    return (nameById.get(a.clubId) ?? "").localeCompare(nameById.get(b.clubId) ?? "", "es");
  });
}

export function positionColor(position: number, competition: Competition): string | null {
  const range = competition.ranges.find((item) => position >= item.from && position <= item.to);
  if (range) return range.color;
  if (competition.qualificationSpots >= position) return competition.qualificationColor;
  return null;
}

export function formatStat(value: StatValue): string {
  return value == null ? "—" : String(value);
}

export function formatPrice(value: StatValue, currency: string): string {
  if (value == null) return "Importe pendiente de validación";
  try {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString("es-AR")}`;
  }
}

export function clubParticipations(clubId: string, state: AppState): Array<{ competition: string; category: string; group: string }> {
  const result: Array<{ competition: string; category: string; group: string }> = [];
  for (const competition of state.competitions) {
    for (const group of competition.groups) {
      for (const row of group.standings) {
        if (row.clubId === clubId) {
          result.push({ competition: competition.name, category: row.category, group: group.name });
        }
      }
    }
  }
  return result;
}

export function uniqueCategories(club: Club, state: AppState): string[] {
  const fromEntries = clubParticipations(club.id, state).map((item) => item.category);
  return [...new Set([...club.categories, ...fromEntries])].filter(Boolean);
}
