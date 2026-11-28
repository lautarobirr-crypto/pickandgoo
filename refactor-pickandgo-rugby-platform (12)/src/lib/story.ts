import { clubParticipations, formatStat, positionColor, sortStandings } from "./normalize";
import { DEFAULT_BRAND_LOGO, STORY_FILENAME, STORY_HEIGHT, STORY_WIDTH } from "./types";
import type { AppState, StoryRequest } from "./types";

export interface StoryOptions extends StoryRequest {
  category?: string;
}

export type StoryTheme = "dark" | "light";

interface Palette {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  pattern: string;
  circle: string;
  brand: string;
  headerSub: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  panel: string;
  panelBorder: string | null;
  panelHeader: string;
  panelTitle: string;
  rowAlt: string;
  ink: string;
  muted: string;
  footerMain: string;
  footerSub: string;
}

const GOLD = "#d6ad48";
const BLUE = "#102b52";
const LIGHT = "#f6f8fb";
const INK = "#17243a";
const MUTED = "#687790";

const PALETTES: Record<StoryTheme, Palette> = {
  dark: {
    bgTop: "#071a36", bgMid: "#102b52", bgBottom: "#071a36",
    pattern: "rgba(214,173,72,0.09)", circle: "rgba(255,255,255,0.08)",
    brand: "#ffffff", headerSub: "#aebdd2", eyebrow: GOLD,
    title: "#ffffff", subtitle: "#d7e1ee",
    panel: "#ffffff", panelBorder: null, panelHeader: LIGHT,
    panelTitle: BLUE, rowAlt: "#f9fbfd", ink: INK, muted: MUTED,
    footerMain: "#ffffff", footerSub: "#aebdd2",
  },
  light: {
    bgTop: "#ffffff", bgMid: "#f6f8fb", bgBottom: "#e9eef6",
    pattern: "rgba(16,43,82,0.07)", circle: "rgba(16,43,82,0.09)",
    brand: "#071a36", headerSub: "#687790", eyebrow: "#b08828",
    title: "#071a36", subtitle: "#33415e",
    panel: "#ffffff", panelBorder: "#dce3ed", panelHeader: "#eef2f8",
    panelTitle: BLUE, rowAlt: "#f6f9fd", ink: INK, muted: MUTED,
    footerMain: "#071a36", footerSub: "#687790",
  },
};

function instagramHandle(url: string): string {
  const clean = url.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "").trim();
  return `@${clean || "pickandgosantafe"}`;
}

function font(size: number, weight = 400, family: "display" | "body" = "display"): string {
  return `${weight} ${size}px ${family === "display" ? '"Oswald", "Arial Narrow", sans-serif' : '"Plus Jakarta Sans", Inter, Arial, sans-serif'}`;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRound(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string): void {
  ctx.fillStyle = color;
  roundedRect(ctx, x, y, w, h, r);
  ctx.fill();
}

function strokeRound(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string, width = 2): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  roundedRect(ctx, x, y, w, h, r);
  ctx.stroke();
}

function loadImage(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function drawContain(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
  const drawW = image.naturalWidth * scale;
  const drawH = image.naturalHeight * scale;
  ctx.drawImage(image, x + (w - drawW) / 2, y + (h - drawH) / 2, drawW, drawH);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, minSize = 26): string {
  let current = size;
  do {
    ctx.font = font(current, 600);
    if (ctx.measureText(text).width <= maxWidth) return font(current, 600);
    current -= 3;
  } while (current > minSize);
  return font(minSize, 600);
}

function fitDisplaySize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, minSize: number, weight = 700): number {
  let lo = minSize;
  let hi = startSize;
  ctx.font = font(startSize, weight);
  if (ctx.measureText(text).width <= maxWidth) return startSize;
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    ctx.font = font(mid, weight);
    if (ctx.measureText(text).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  ctx.font = font(lo, weight);
  return lo;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines = 4): number {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  for (let index = 0; index < Math.min(lines.length, maxLines); index += 1) {
    let output = lines[index];
    if (index === maxLines - 1 && lines.length > maxLines) output = `${output}…`;
    ctx.fillText(output, x, y + index * lineHeight);
  }
  return y + Math.min(lines.length, maxLines) * lineHeight;
}

function drawBackground(ctx: CanvasRenderingContext2D, p: Palette): void {
  const gradient = ctx.createLinearGradient(0, 0, STORY_WIDTH, STORY_HEIGHT);
  gradient.addColorStop(0, p.bgTop);
  gradient.addColorStop(0.58, p.bgMid);
  gradient.addColorStop(1, p.bgBottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

  ctx.save();
  ctx.strokeStyle = p.pattern;
  ctx.lineWidth = 3;
  for (let x = -900; x < STORY_WIDTH + 900; x += 150) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 620, STORY_HEIGHT);
    ctx.stroke();
  }
  ctx.strokeStyle = p.circle;
  ctx.lineWidth = 2;
  for (let y = 140; y < STORY_HEIGHT; y += 420) {
    ctx.beginPath();
    ctx.arc(930, y, 110, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 0, STORY_WIDTH, 12);
}

async function drawHeader(ctx: CanvasRenderingContext2D, state: AppState, title: string, subtitle: string, p: Palette): Promise<void> {
  const logo = await loadImage(state.settings.logo || DEFAULT_BRAND_LOGO);
  if (logo) {
    fillRound(ctx, 72, 76, 142, 142, 22, "rgba(255,255,255,0.98)");
    strokeRound(ctx, 72, 76, 142, 142, 22, "rgba(214,173,72,0.8)", 3);
    drawContain(ctx, logo, 86, 90, 114, 114);
  }
  const textX = logo ? 245 : 72;
  ctx.fillStyle = p.brand;
  ctx.font = font(62, 700);
  ctx.fillText("PICKANDGO", textX, 145);
  ctx.fillStyle = p.headerSub;
  ctx.font = font(21, 500, "body");
  ctx.fillText("RUGBY · TABLAS · CLUBES · COMUNIDAD", textX, 184);

  ctx.fillStyle = p.eyebrow;
  ctx.font = font(22, 600);
  ctx.fillText("JUVENILES + SUPERIOR", 72, 288);
  ctx.fillStyle = p.title;
  const maxTitleWidth = 936;
  fitDisplaySize(ctx, title, maxTitleWidth, 86, 30, 700);
  ctx.save();
  ctx.beginPath();
  ctx.rect(72, 300, maxTitleWidth, 90);
  ctx.clip();
  ctx.fillText(title, 72, 385);
  ctx.restore();
  ctx.fillStyle = p.subtitle;
  ctx.font = font(27, 400, "body");
  wrapText(ctx, subtitle, 72, 435, 930, 39, 2);
}

function drawFooter(ctx: CanvasRenderingContext2D, state: AppState, p: Palette): void {
  ctx.fillStyle = GOLD;
  ctx.fillRect(72, 1782, 936, 3);
  ctx.textAlign = "center";
  ctx.fillStyle = p.footerMain;
  ctx.font = font(26, 600, "body");
  ctx.fillText("PICKANDGO · Una comunidad que vive el deporte.", STORY_WIDTH / 2, 1834);
  ctx.fillStyle = p.footerSub;
  ctx.font = font(20, 600);
  ctx.fillText(`JUVENILES Y SUPERIOR  ·  ${instagramHandle(state.settings.instagramUrl).toUpperCase()}`, STORY_WIDTH / 2, 1875);
  ctx.textAlign = "left";
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, p: Palette): void {
  fillRound(ctx, x, y, w, h, r, p.panel);
  if (p.panelBorder) strokeRound(ctx, x, y, w, h, r, p.panelBorder, 2);
}

async function drawTableStory(ctx: CanvasRenderingContext2D, state: AppState, options: StoryOptions, p: Palette): Promise<void> {
  const competition = state.competitions.find((item) => item.id === options.competitionId) ?? state.competitions[0];
  if (!competition) return;
  const group = competition.groups.find((item) => item.id === options.groupId) ?? competition.groups[0];
  if (!group) return;
  const groupCat = group.categoryId ? competition.categories.find((cat) => cat.id === group.categoryId)?.name : undefined;
  const rows = group.standings
    .filter((row) => !options.category || options.category === "Todas" || row.category === options.category);
  const ordered = sortStandings(rows, state.clubs, competition.tiebreakers).slice(0, 12);

  panel(ctx, 70, 520, 940, 1210, 32, p);
  ctx.fillStyle = p.panelTitle;
  ctx.font = font(45, 700);
  ctx.fillText((groupCat ? `${group.name} · ${groupCat}` : group.name).toUpperCase(), 112, 600);
  ctx.fillStyle = p.muted;
  ctx.font = font(20, 500, "body");
  ctx.fillText(`${competition.season} · ${options.category && options.category !== "Todas" ? options.category : (groupCat || competition.category)}`, 112, 638);

  const columns = [
    { label: "POS", x: 132, align: "left" as const },
    { label: "CLUB", x: 230, align: "left" as const },
    { label: "PJ", x: 680, align: "center" as const },
    { label: "G", x: 760, align: "center" as const },
    { label: "E", x: 830, align: "center" as const },
    { label: "P", x: 900, align: "center" as const },
    { label: "PTOS", x: 985, align: "right" as const },
  ];
  fillRound(ctx, 100, 672, 880, 58, 12, p.panelHeader);
  ctx.fillStyle = p.muted;
  ctx.font = font(21, 600);
  for (const column of columns) {
    ctx.textAlign = column.align;
    ctx.fillText(column.label, column.x, 710);
  }
  ctx.textAlign = "left";

  if (!ordered.length) {
    ctx.fillStyle = p.muted;
    ctx.font = font(30, 400, "body");
    ctx.textAlign = "center";
    ctx.fillText("Pendiente de tabla oficial", 540, 850);
    ctx.textAlign = "left";
  }

  const crestImages = await Promise.all(
    ordered.map((row) => {
      const club = state.clubs.find((item) => item.id === row.clubId);
      return loadImage(club?.crest ?? null);
    }),
  );

  ordered.forEach((row, index) => {
    const y = 752 + index * 78;
    const color = positionColor(index + 1, competition);
    if (index % 2 === 1) fillRound(ctx, 100, y - 34, 880, 66, 10, p.rowAlt);
    if (color) fillRound(ctx, 100, y - 30, 7, 58, 4, color);
    const club = state.clubs.find((item) => item.id === row.clubId);
    const crest = crestImages[index];
    ctx.fillStyle = p.panelTitle;
    ctx.font = font(34, 700);
    ctx.fillText(String(index + 1).padStart(2, "0"), 132, y + 8);
    let nameX = 220;
    if (crest) {
      drawContain(ctx, crest, 214, y - 24, 46, 46);
      nameX = 272;
    }
    ctx.fillStyle = p.ink;
    ctx.font = fitText(ctx, club?.name ?? "Club pendiente", 635 - nameX, 30, 21);
    ctx.fillText(club?.name ?? "Club pendiente", nameX, y + 5);
    ctx.fillStyle = p.muted;
    ctx.font = font(16, 400, "body");
    ctx.fillText(row.category, nameX, y + 26);
    ctx.fillStyle = p.ink;
    ctx.font = font(30, 500);
    const values = [formatStat(row.played), formatStat(row.wins), formatStat(row.draws), formatStat(row.losses), formatStat(row.points)];
    [680, 760, 830, 900, 985].forEach((x, valueIndex) => {
      ctx.textAlign = valueIndex === 4 ? "right" : "center";
      ctx.fillText(values[valueIndex], x, y + 8);
    });
    ctx.textAlign = "left";
  });

  if (group.standings.length > 12) {
    ctx.fillStyle = p.muted;
    ctx.font = font(19, 400, "body");
    ctx.fillText(`Se muestran los primeros 12 de ${group.standings.length} clubes`, 112, 1690);
  }
  ctx.fillStyle = GOLD;
  ctx.fillRect(112, 1655, 42, 7);
  ctx.fillStyle = p.muted;
  ctx.font = font(19, 500, "body");
  ctx.fillText(`Clasificación: ${competition.ranges.map((range) => `${range.from}–${range.to} ${range.label}`).join(" · ") || "sin definir"}`, 166, 1664);
}

async function drawClubStory(ctx: CanvasRenderingContext2D, state: AppState, options: StoryOptions, p: Palette): Promise<void> {
  const club = state.clubs.find((item) => item.id === options.clubId) ?? state.clubs[0];
  if (!club) return;
  const crest = await loadImage(club.crest);
  panel(ctx, 70, 520, 940, 1210, 32, p);
  fillRound(ctx, 390, 570, 300, 300, 24, LIGHT);
  if (crest) {
    drawContain(ctx, crest, 420, 600, 240, 240);
  } else {
    ctx.fillStyle = "#c7d2e1";
    ctx.textAlign = "center";
    ctx.font = font(26, 500, "body");
    ctx.fillText("Escudo pendiente", 540, 730);
    ctx.textAlign = "left";
  }
  ctx.fillStyle = p.panelTitle;
  ctx.textAlign = "center";
  ctx.font = fitText(ctx, club.name, 820, 64, 34);
  ctx.fillText(club.name, 540, 960);
  ctx.textAlign = "left";
  ctx.fillStyle = p.muted;
  ctx.font = font(24, 400, "body");
  ctx.fillText(`Ciudad: ${club.city || "Pendiente"}`, 130, 1030);
  ctx.fillText(`Cancha: ${club.venue || "Pendiente"}`, 130, 1072);

  const parts = clubParticipations(club.id, state).slice(0, 6);
  ctx.fillStyle = p.panelTitle;
  ctx.font = font(30, 600);
  ctx.fillText("PARTICIPACIONES", 130, 1150);
  if (!parts.length) {
    ctx.fillStyle = p.muted;
    ctx.font = font(23, 400, "body");
    ctx.fillText("Pendiente de asignación oficial", 130, 1200);
  }
  parts.forEach((part, index) => {
    const y = 1195 + index * 68;
    fillRound(ctx, 125, y, 830, 56, 10, index % 2 ? p.rowAlt : LIGHT);
    ctx.fillStyle = GOLD;
    ctx.fillRect(125, y, 7, 56);
    ctx.fillStyle = p.ink;
    ctx.font = font(22, 500, "body");
    ctx.fillText(`${part.competition} · ${part.group}`, 150, y + 36);
    ctx.textAlign = "right";
    ctx.fillText(part.category, 930, y + 36);
    ctx.textAlign = "left";
  });
  ctx.fillStyle = p.muted;
  ctx.font = font(21, 400, "body");
  wrapText(ctx, club.info || "Información institucional pendiente de carga.", 130, 1610, 820, 32, 3);
}

async function drawSponsorStory(ctx: CanvasRenderingContext2D, state: AppState, p: Palette): Promise<void> {
  const sponsors = state.sponsors.filter((item) => item.active).slice(0, 8);
  panel(ctx, 70, 520, 940, 1210, 32, p);
  if (!sponsors.length) {
    ctx.fillStyle = p.muted;
    ctx.textAlign = "center";
    ctx.font = font(30, 400, "body");
    ctx.fillText("Marcas pendientes de carga", 540, 850);
    ctx.fillText("Sumá tu marca a PickandGo", 540, 900);
    ctx.textAlign = "left";
    return;
  }
  for (let index = 0; index < sponsors.length; index += 1) {
    const sponsor = sponsors[index];
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = 110 + column * 450;
    const y = 580 + row * 285;
    fillRound(ctx, x, y, 410, 245, 20, p.panelHeader);
    const logo = await loadImage(sponsor.logo);
    if (logo) drawContain(ctx, logo, x + 35, y + 25, 340, 115);
    ctx.fillStyle = p.panelTitle;
    ctx.font = fitText(ctx, sponsor.name, 350, 30, 20);
    ctx.fillText(sponsor.name, x + 30, y + 180);
    ctx.fillStyle = p.muted;
    ctx.font = font(18, 400, "body");
    ctx.fillText(sponsor.plan || "Información pendiente", x + 30, y + 215);
  }
  ctx.fillStyle = GOLD;
  ctx.font = font(28, 600);
  ctx.textAlign = "center";
  ctx.fillText("GRACIAS POR ACOMPAÑAR AL RUGBY REGIONAL", 540, 1680);
  ctx.textAlign = "left";
}

function drawAgendaStory(ctx: CanvasRenderingContext2D, state: AppState, p: Palette): void {
  const fixtures = [...state.agenda]
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
    .slice(0, 6);
  panel(ctx, 70, 520, 940, 1210, 32, p);
  ctx.fillStyle = p.panelTitle;
  ctx.font = font(44, 700);
  ctx.fillText("PRÓXIMA FECHA", 112, 598);
  ctx.fillStyle = p.muted;
  ctx.font = font(20, 500, "body");
  ctx.fillText("Horarios, canchas y partidos confirmados", 112, 636);

  if (!fixtures.length) {
    ctx.fillStyle = p.muted;
    ctx.font = font(30, 400, "body");
    ctx.textAlign = "center";
    ctx.fillText("Agenda pendiente de programación", 540, 860);
    ctx.textAlign = "left";
    return;
  }

  fixtures.forEach((fixture, index) => {
    const y = 678 + index * 168;
    fillRound(ctx, 108, y, 864, 148, 18, index % 2 ? p.rowAlt : p.panelHeader);
    fillRound(ctx, 108, y, 166, 148, 18, BLUE);
    const dateLabel = fixture.date
      ? new Date(`${fixture.date}T00:00:00`).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" })
      : "Por definir";
    ctx.fillStyle = GOLD;
    ctx.textAlign = "center";
    ctx.font = font(25, 700);
    ctx.fillText(dateLabel.toUpperCase(), 191, y + 66);
    ctx.fillStyle = "#ffffff";
    ctx.font = font(30, 700);
    ctx.fillText(fixture.time || "—", 191, y + 108);
    ctx.textAlign = "left";

    ctx.fillStyle = p.panelTitle;
    ctx.font = fitText(ctx, `${fixture.competition || "Fecha"}${fixture.round ? ` · ${fixture.round}` : ""}`, 640, 30, 22);
    ctx.fillText(`${fixture.competition || "Fecha"}${fixture.round ? ` · ${fixture.round}` : ""}`, 296, y + 48);
    ctx.fillStyle = p.ink;
    ctx.font = font(22, 500, "body");
    wrapText(ctx, fixture.description || "Partidos por confirmar", 296, y + 84, 650, 28, 2);
    if (fixture.venue) {
      ctx.fillStyle = p.muted;
      ctx.font = font(18, 600, "body");
      ctx.fillText(`Cancha: ${fixture.venue}`, 296, y + 134);
    }
  });
}

export async function renderStory(canvas: HTMLCanvasElement, state: AppState, options: StoryOptions, theme: StoryTheme = "dark"): Promise<void> {
  const p = PALETTES[theme];
  canvas.width = STORY_WIDTH;
  canvas.height = STORY_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("El navegador no permite generar historias en canvas.");
  if (typeof document !== "undefined" && "fonts" in document) {
    try { await document.fonts.ready; } catch { /* continuar con fuentes del sistema */ }
  }
  ctx.textBaseline = "alphabetic";
  drawBackground(ctx, p);

  const competition = state.competitions.find((item) => item.id === options.competitionId) ?? state.competitions[0];
  const club = state.clubs.find((item) => item.id === options.clubId) ?? state.clubs[0];
  const group = competition?.groups.find((item) => item.id === options.groupId) ?? competition?.groups[0];
  const groupCat = group?.categoryId ? competition?.categories.find((cat) => cat.id === group.categoryId)?.name : undefined;
  const title = options.kind === "table"
    ? (competition?.name ?? "Tablas de posiciones")
    : options.kind === "club"
      ? (club?.name ?? "Club")
      : options.kind === "agenda"
        ? "Agenda del finde"
        : "Nuestros auspiciantes";
  const subtitle = options.kind === "table"
    ? `${group?.name ?? "Tabla general"}${groupCat ? ` (${groupCat})` : ""} · Posiciones y comunidad del rugby regional.`
    : options.kind === "club"
      ? "Ficha institucional y participaciones de la comunidad PickandGo."
      : options.kind === "agenda"
        ? "Programación oficial de partidos, horarios y canchas de la región."
        : "Marcas que acompañan semana a semana al rugby de la región.";
  await drawHeader(ctx, state, title, subtitle, p);
  if (options.kind === "table") await drawTableStory(ctx, state, options, p);
  if (options.kind === "club") await drawClubStory(ctx, state, options, p);
  if (options.kind === "sponsors") await drawSponsorStory(ctx, state, p);
  if (options.kind === "agenda") drawAgendaStory(ctx, state, p);
  drawFooter(ctx, state, p);
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("No se pudo exportar la historia."));
    }, "image/png");
  });
}

export async function shareStory(canvas: HTMLCanvasElement): Promise<"shared" | "unavailable"> {
  const blob = await canvasToBlob(canvas);
  const file = new File([blob], STORY_FILENAME, { type: "image/png" });
  if (!navigator.share) return "unavailable";
  const shareData: ShareData = { files: [file], title: "Historia PickandGo", text: "PickandGo · rugby regional" };
  if (navigator.canShare && !navigator.canShare(shareData)) return "unavailable";
  await navigator.share(shareData);
  return "shared";
}
