import type { AppState, Club, Commercial, Competition, CompetitionGroup, Standing } from "./types";

export const SOURCES = {
  copaNorte: "https://www.unosantafe.com.ar/ovacion/se-cerro-la-fase-regular-la-copa-santa-fe-rugby-n10209300.html",
  copaResultados: "https://copasantafe.com.ar/2025/06/29/rugby-los-resultados-de-este-sabado-en-copa-santa-fe/",
  copaFormato: "https://www.ellitoral.com/deportes/copa-santa-fe-rugby-torneo-provincial_0_hGWzXOVcZG.html",
  dosOrillas: "https://marcapersonalweb.com.ar/2025/07/24/los-juveniles-se-preparan-para-la-segunda-fase-del-dos-orillas/",
  dosOrillasZonas: "https://marcapersonalweb.com.ar/2025/07/28/se-puso-en-marcha-la-segunda-etapa-del-dos-orilla-de-juveniles/",
  trl: "https://www.unosantafe.com.ar/ovacion/se-levanta-el-telon-el-torneo-regional-del-litoral-n10187066.html",
  trlB: "https://salidade22.com/tournament/torneo-regional-del-litoral-b-2025/",
};

export function uid(prefix = "id"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyStanding(clubId: string, category = "Primera"): Standing {
  return {
    id: uid("row"),
    clubId,
    category,
    played: null,
    wins: null,
    draws: null,
    losses: null,
    points: null,
    manualRank: null,
  };
}

function group(name: string, order: number, categoryId: string | null = null): CompetitionGroup {
  return { id: uid("group"), name, order, categoryId, standings: [] };
}

function competition(
  name: string,
  groups: string[],
  sources: string[],
  category: string,
  categories: string[] = [],
): Competition {
  const cats = categories.map((catName, index) => ({ id: uid("cat"), name: catName, order: index }));
  const seededGroups: CompetitionGroup[] = [];
  if (cats.length) {
    // Estructura tipo Dos Orillas: cada categoría por edad tiene sus propias zonas, con planteles independientes.
    for (const cat of cats) {
      seededGroups.push(group("Zona A", seededGroups.length, cat.id));
      seededGroups.push(group("Zona Estímulo", seededGroups.length + 1, cat.id));
    }
  } else {
    groups.forEach((g, index) => seededGroups.push(group(g, index, null)));
  }
  return {
    id: uid("comp"),
    name,
    season: "Temporada pendiente de confirmación",
    category,
    description: "Estructura preparada. Las asignaciones y estadísticas deben cargarse desde una tabla oficial verificada.",
    dataStatus: "Pendiente de tabla oficial",
    categories: cats,
    groups: seededGroups,
    qualificationSpots: 3,
    qualificationColor: "#d6ad48",
    ranges: [
      { id: uid("range"), from: 1, to: 3, color: "#d6ad48", label: "Clasificación" },
    ],
    tiebreakers: ["points", "wins", "draws", "name"],
    sources,
  };
}

interface SeedClub {
  name: string;
  sourceUrl: string;
  city: string;
  venue: string;
  info: string;
}

const PEND = "Nombre documentado en crónicas deportivas públicas. Institucionales y participaciones pendientes de carga oficial.";

const documentedClubs: SeedClub[] = [
  { name: "Alma Juniors de Esperanza", sourceUrl: SOURCES.copaNorte, city: "Esperanza", venue: "Polideportivo de la Ruta Provincial 70", info: "Esperanza, Santa Fe. Campeón de la Zona Norte de la Copa Santa Fe 2025 (fuente: crónicas públicas citadas)." },
  { name: "CRAI", sourceUrl: SOURCES.copaNorte, city: "Santa Fe", venue: "Tío Rolo", info: "Santa Fe, Santa Fe. Iniciación y desarrollo histórico en el rugby santafesino (fuente: crónicas públicas citadas)." },
  { name: "Cha Roga Club", sourceUrl: SOURCES.copaNorte, city: "Santo Tomé", venue: "Sede propia en Santo Tomé", info: "Santo Tomé, Santa Fe. Participa también del Torneo Dos Orillas (TRL)." },
  { name: "Universitario de Santa Fe", sourceUrl: SOURCES.copaNorte, city: "Santa Fe", venue: "Predio deportivo del barrio Las Delicias", info: "Santa Fe, Santa Fe. Equipo protagonista de la Copa Santa Fe en la zona de la Unión Santafesina." },
  { name: "Querandí RC", sourceUrl: SOURCES.copaNorte, city: "Santa Fe", venue: "Solar del Sur", info: "Santa Fe, Santa Fe. Participa de la Copa Santa Fe (grupo norte)." },
  { name: "Santa Fe Rugby Club", sourceUrl: SOURCES.copaResultados, city: "Sauce Viejo", venue: "Sauce Viejo", info: "Sauce Viejo, Santa Fe. Uno de los clubes grandes del Litoral; juega Copa Santa Fe y TRL." },
  { name: "CRAR de Rafaela", sourceUrl: SOURCES.copaResultados, city: "Rafaela", venue: "", info: "Rafaela, Santa Fe. Círculo Rafaelino de Rugby; finalista de la Zona B de la Copa Santa Fe 2025." },
  { name: "La Salle Jobson", sourceUrl: SOURCES.copaResultados, city: "", venue: "Cabaña Leiva", info: "Rugby de la región santafesina; rival directo en la Zona B de la Copa Santa Fe. Ciudad pendiente de confirmación oficial." },
  { name: "Atlético Brown de San Vicente", sourceUrl: SOURCES.copaFormato, city: "San Vicente", venue: "", info: "San Vicente, Santa Fe. Participa de la Copa Santa Fe (grupo norte)." },
  { name: "Coronda RC", sourceUrl: SOURCES.copaFormato, city: "Coronda", venue: "", info: "Coronda, Santa Fe. Participa de la Copa Santa Fe (grupo norte)." },
  { name: "Guaycurúes de Sunchales", sourceUrl: SOURCES.copaFormato, city: "Sunchales", venue: "", info: "Sunchales, Santa Fe. Participa de la Copa Santa Fe (grupo norte)." },
  { name: "Tilcara", sourceUrl: SOURCES.dosOrillas, city: "Paraná", venue: "", info: "Paraná, Entre Ríos. Presente en el Torneo Dos Orillas (uniones Santafesina y Entrerriana)." },
  { name: "Paraná Rowing Club", sourceUrl: SOURCES.dosOrillasZonas, city: "Paraná", venue: "El Yarará", info: "Paraná, Entre Ríos. Clubes históricos; presente en Dos Orillas y TRL." },
  { name: "Estudiantes de Paraná", sourceUrl: SOURCES.dosOrillasZonas, city: "Paraná", venue: "Parque Urquiza", info: "Paraná, Entre Ríos. Club Atlético Estudiantes; sede Parque Urquiza. Presente en Dos Orillas y TRL." },
  { name: "Jockey Club de Rosario", sourceUrl: SOURCES.trl, city: "Rosario", venue: "Fisherton", info: "Rosario, Santa Fe. Jockey Club de Rosario; sede Fisherton. Presente en TRL." },
  { name: "Gimnasia y Esgrima de Rosario", sourceUrl: SOURCES.trl, city: "Rosario", venue: "", info: "Rosario, Santa Fe. Gimnasia y Esgrima de Rosario; presente en TRL." },
  { name: "Duendes", sourceUrl: SOURCES.trl, city: "Rosario", venue: "", info: "Rosario, Santa Fe. Club Duendes de Rosario; presente en TRL." },
  { name: "Old Resian", sourceUrl: SOURCES.trl, city: "Rosario", venue: "Grantfield", info: "Rosario, Santa Fe. Old Resian de Rosario; sede Grantfield. Presente en TRL." },
  { name: "Jockey Club de Venado Tuerto", sourceUrl: SOURCES.trl, city: "Venado Tuerto", venue: "", info: "Venado Tuerto, Santa Fe. Presente en TRL y Copa Santa Fe (zona sur)." },
  { name: "Atlético del Rosario", sourceUrl: SOURCES.trl, city: "Rosario", venue: "", info: "Rosario, Santa Fe. Atlético del Rosario; presente en TRL (M19 y categorías superiores)." },
  { name: "Universitario de Rosario", sourceUrl: SOURCES.trlB, city: "Rosario", venue: "La Quinta", info: "Rosario, Santa Fe. Universitario de Rosario; sede La Quinta. Presente en TRL B." },
  { name: "Los Caranchos", sourceUrl: SOURCES.trlB, city: "", venue: "", info: PEND },
  { name: "Logaritmo Rugby Club", sourceUrl: SOURCES.trlB, city: "", venue: "", info: PEND },
  { name: "Club Atlético Provincial", sourceUrl: SOURCES.trlB, city: "General Lagos", venue: "Sede en General Lagos", info: "General Lagos, Santa Fe. C.A. Provincial; sede General Lagos. Presente en Copa Santa Fe femenina y TRL B." },
];

function seedClubs(): Club[] {
  return documentedClubs.map(({ name, sourceUrl, city, venue, info }) => ({
    id: uid("club"),
    name,
    crest: null,
    city,
    venue,
    categories: [],
    info,
    sourceUrl,
  }));
}

function seedCommercial(): Commercial {
  return {
    discountPercent: 52,
    minimumMonths: 6,
    contact: "Contacto comercial pendiente de configuración",
    priceStatus:
      "Diferencia detectada: el documento de la propuesta comercial no estaba disponible en el material recibido, por lo que no se eligió ni calculó ninguna cifra. Confirmá los importes y beneficios exactos antes de publicarlos; se conservan únicamente el descuento del 52% y el mínimo de 6 meses corridos indicados.",
    conditions: [
      "La promoción está disponible para cualquier marca que quiera auspiciar PickandGo.",
      "La contratación promocional tiene un mínimo de 6 meses corridos.",
      "Descuento promocional: 52%.",
      "La frecuencia de las historias publicitarias es independiente de la duración del patrocinio y no constituye un período de contratación.",
      "Los importes y beneficios permanecen pendientes de validación documental.",
    ],
    plans: [
      {
        id: uid("plan"),
        name: "Propuesta promocional",
        listPrice: null,
        promoPrice: null,
        currency: "ARS",
        durationMonths: 6,
        publicationFrequencyDays: 15,
        benefits: [],
      },
    ],
  };
}

export function createSeedState(): AppState {
  return {
    version: 3,
    revision: 1,
    updatedAt: new Date().toISOString(),
    clubs: seedClubs(),
    competitions: [
      competition(
        "Copa Santa Fe Norte",
        ["Grupo A", "Grupo B"],
        [SOURCES.copaNorte, SOURCES.copaFormato],
        "Superior",
      ),
      competition(
        "Copa Santa Fe Sur",
        ["Grupo A", "Grupo B"],
        [SOURCES.copaResultados, SOURCES.copaFormato],
        "Superior",
      ),
      competition(
        "Torneo Dos Orillas",
        [],
        [SOURCES.dosOrillas, SOURCES.dosOrillasZonas],
        "Juveniles",
        ["M15", "M16", "M17", "M19"],
      ),
      competition(
        "TRL A",
        ["Tabla general"],
        [SOURCES.trl],
        "Superior",
      ),
      competition(
        "TRL B",
        ["Tabla general"],
        [SOURCES.trlB],
        "Superior",
      ),
    ],
    sponsors: [],
    commercial: seedCommercial(),
    settings: {
      logo: null,
      logoNotice:
        "El logo oficial de PickandGo (Pg) está activo por defecto en la pantalla de carga, encabezado, pie e historias. Podés subir otra versión desde acá si necesitás reemplazarlo.",
      instagramUrl: "https://www.instagram.com/pickandgosantafe/",
      weeklyTitle: "",
      weeklyText: "",
    },
    agenda: [],
  };
}
